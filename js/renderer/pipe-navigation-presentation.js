import * as THREE from 'three';
import {sceneXYZ} from '../../core/engineering/scene-axes.js';
import {draftPipePalette} from '../../domains/piping/draft2d-renderer.js';
import {RUNTIME_SETTINGS} from '../../core/engineering/runtime-settings.js';

const cellSize = 100;
const settlingMs = 180;
export const minimumNavigationPipes = 4000;
const detailLines = 160000;
const detailDraws = 240;
const bytesPerPipe = 72;
const pageOrigin = page => page.origin || page.mesh.position;
const pageBounds = page => page.sceneBounds || page.mesh?.boundingBox;
const layers = page => page.layers || [{mesh:page.mesh}];
const version = page => page.navigationVersion || 0;
const tileOf = page => pageOrigin(page).toArray().map(x => Math.floor(x / cellSize)).join(',');

function samePageVersions(a, b) {
  return a?.size === b.size && [...b].every(([page, revision]) => a.get(page) === revision);
}

function writePositions(positions, offset, point, origin) {
  const [x, y, z] = sceneXYZ(point.x, point.y, point.z);
  positions.set([x - origin.x, y - origin.y, z - origin.z], offset);
}

// Render-only centerlines. An authored pipe has one representation in the
// overview even when its detailed pages are outside the frustum. Exact
// picking continues to use the existing full-resolution page index.
export class PipeNavigationPresentation {
  constructor(group) {
    this.root = new THREE.Group();
    this.root.userData.engineeringPipeOverview = true;
    this.root.visible = false;
    group.add(this.root);
    this.frustum = new THREE.Frustum();
    this.matrix = new THREE.Matrix4();
    this.box = new THREE.Box3();
    this.scratchColor = new THREE.Color();
    this.lineMaterial = new THREE.LineBasicMaterial({vertexColors:true, depthWrite:false});
    this.markMaterial = new THREE.PointsMaterial({vertexColors:true, size:2, sizeAttenuation:false});
    this.selectedMaterial = new THREE.LineBasicMaterial({color:0xf59e0b, depthTest:false, depthWrite:false});
    this.selectedPointMaterial = new THREE.PointsMaterial({color:0xf59e0b, size:5, sizeAttenuation:false, depthTest:false, depthWrite:false});
    this.tiles = new Map();
    this.active = false;
    this.lastMotion = -Infinity;
    this.selection = '';
    this.sourceVersion = -1;
    this.stats = {mode:'detail', bytes:0, tiles:0, builtTiles:0, visibleDetailLines:0, visibleDetailDraws:0};
  }

  estimate(batches, camera) {
    this.frustum.setFromProjectionMatrix(this.matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    let lines = 0, draws = 0;
    for (const page of batches.pages) {
      const bounds = pageBounds(page);
      if (!bounds) continue;
      const box = page.sceneBounds || this.box.copy(bounds).translate(pageOrigin(page));
      if (!this.frustum.intersectsBox(box)) continue;
      if (page.layers) {
        for (const layer of page.layers) lines += page.items.length * layer.vertices / 2;
        draws += page.layers.length;
      } else {
        // Scale the budget down for surface instances, which submit many
        // triangles for one pipe even though the draw count is low.
        lines += page.items.length * 24;
        draws++;
      }
    }
    this.stats.visibleDetailLines = lines;
    this.stats.visibleDetailDraws = draws;
    return Math.max(lines / detailLines, draws / detailDraws);
  }

  update(batches, camera, now, policy, moving, protectedIds) {
    const supported = policy?.pipeNavigationOverview !== 0 && batches.size >= minimumNavigationPipes;
    const budget = (policy?.pipeNavigationCacheMiB ?? RUNTIME_SETTINGS.pipeNavigationCacheMiB.initial) * 1048576;
    if (moving) this.lastMotion = now;
    let coarse = false;
    this.transient = false;
    if (supported && batches.size * bytesPerPipe + protectedIds.size * 36 <= budget) {
      const visibleWork = this.estimate(batches,camera);
      const broad = visibleWork > (this.active ? .8 : 1);
      this.transient = !broad && visibleWork > .25 && now - this.lastMotion < settlingMs;
      coarse = broad || this.transient;
    } else if (this.tiles.size) this.release();
    const changed = coarse !== this.active;
    if (coarse) {
      const modified = this.sourceVersion !== batches.navigationVersion;
      if (modified) this.synchronize(batches);
      this.showSelected(batches, protectedIds, modified);
      if (changed || modified) {
        for (const page of batches.pages) for (const layer of layers(page)) layer.mesh.visible = false;
        for (const chunk of batches.overview?.chunks || []) chunk.line.visible = false;
        if (batches.insulationRoot) batches.insulationRoot.visible = false;
      }
    } else if (changed) {
      for (const page of batches.pages) for (const layer of layers(page)) layer.mesh.visible = true;
      for (const chunk of batches.overview?.chunks || []) chunk.line.visible = true;
      if (batches.insulationRoot) batches.insulationRoot.visible = true;
    }
    this.active = coarse;
    this.root.visible = coarse;
    this.stats.mode = coarse ? 'overview' : 'detail';
    return {coarse, refine: changed && !coarse};
  }

  needsIdleFrame(now) { return this.transient && now - this.lastMotion >= settlingMs; }

  synchronize(batches) {
    const next = new Map();
    for (const page of batches.pages) {
      const id = tileOf(page);
      if (!next.has(id)) next.set(id,new Map());
      next.get(id).set(page,version(page));
    }
    for (const [id, previous] of this.tiles) {
      if (!samePageVersions(previous.sources, next.get(id) || new Map()) || previous.theme !== batches.theme) this.removeTile(id);
    }
    for (const [id, sources] of next) {
      if (!this.tiles.has(id)) this.makeTile(id,sources,batches);
    }
    this.sourceVersion = batches.navigationVersion;
    this.stats.tiles = this.tiles.size;
  }

  makeTile(id, sources, batches) {
    let pipes = 0, vertical = 0;
    for (const page of sources.keys()) for (const {comp} of page.items) {
      if (comp.type !== 'PIPE') continue;
      pipes++;
      if (this.isEndOn(comp, batches)) vertical++;
    }
    const origin = new THREE.Vector3(...id.split(',').map(x => Number(x) * cellSize));
    const positions = new Float32Array(pipes * 6), colors = new Float32Array(pipes * 6);
    const markers = new Float32Array(vertical * 3), markerColors = new Float32Array(vertical * 3);
    const palette = draftPipePalette(batches.theme);
    let lineOffset = 0, pointOffset = 0;
    for (const page of sources.keys()) for (const {comp} of page.items) {
      if (comp.type !== 'PIPE') continue;
      const color = this.scratchColor.setHex(batches.baseColor ? batches.baseColor(comp) : palette.pipeEdge);
      if (this.isEndOn(comp, batches)) {
        writePositions(markers, pointOffset, comp.geometry.ep1, origin);
        color.toArray(markerColors, pointOffset);
        pointOffset += 3;
      }
      writePositions(positions, lineOffset, comp.geometry.ep1, origin);
      writePositions(positions, lineOffset + 3, comp.geometry.ep2, origin);
      color.toArray(colors, lineOffset);
      color.toArray(colors, lineOffset + 3);
      lineOffset += 6;
    }
    const objects = [];
    if (pipes) objects.push(this.mesh(positions, colors, origin, false, this.lineMaterial));
    if (vertical) objects.push(this.mesh(markers, markerColors, origin, true, this.markMaterial));
    const bytes = positions.byteLength + colors.byteLength + markers.byteLength + markerColors.byteLength;
    this.tiles.set(id,{sources, objects, bytes, theme:batches.theme});
    this.stats.bytes += bytes;
    this.stats.builtTiles++;
  }

  isEndOn(comp, batches) {
    const {ep1, ep2} = comp.geometry;
    return batches.profile === 'draft2d' && ep1.x === ep2.x && ep1.y === ep2.y;
  }

  mesh(positions, colors, origin, point, material) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position',new THREE.BufferAttribute(positions,3));
    if (colors) geometry.setAttribute('color',new THREE.BufferAttribute(colors,3));
    geometry.computeBoundingSphere();
    const object = point ? new THREE.Points(geometry,material) : new THREE.LineSegments(geometry,material);
    object.position.copy(origin);
    object.matrixAutoUpdate = false;
    object.updateMatrix();
    object.raycast = () => {};
    this.root.add(object);
    return object;
  }

  showSelected(batches, ids, force) {
    const key = JSON.stringify([...ids].sort());
    if (!force && key === this.selection) return;
    this.selection = key;
    for (const object of this.selected || []) this.removeObject(object);
    this.selected = [];
    const tiles = new Map();
    for (const id of ids) {
      const entry = batches.entries.get(id);
      if (entry?.comp.type !== 'PIPE') continue;
      const tile = tileOf(entry.page);
      if (!tiles.has(tile)) tiles.set(tile,[]);
      tiles.get(tile).push(entry.comp);
    }
    this.stats.selectionBytes = 0;
    for (const [id, parts] of tiles) {
      const origin = new THREE.Vector3(...id.split(',').map(x => Number(x)*cellSize));
      const positions = new Float32Array(parts.length*6);
      const dots = new Float32Array(parts.filter(part=>this.isEndOn(part,batches)).length*3);
      let i = 0, j = 0;
      for (const part of parts) {
        const {ep1,ep2}=part.geometry;
        writePositions(positions,i,ep1,origin);
        writePositions(positions,i+3,ep2,origin);
        i+=6;
        if (this.isEndOn(part,batches)) { writePositions(dots,j,ep1,origin); j+=3; }
      }
      this.selected.push(this.mesh(positions,null,origin,false,this.selectedMaterial));
      if (dots.length) this.selected.push(this.mesh(dots,null,origin,true,this.selectedPointMaterial));
      this.stats.selectionBytes += positions.byteLength + dots.byteLength;
    }
  }

  removeObject(object) {
    this.root.remove(object);
    object.geometry.dispose();
  }
  removeTile(id) {
    const tile = this.tiles.get(id);
    for (const object of tile.objects) this.removeObject(object);
    this.stats.bytes -= tile.bytes;
    this.tiles.delete(id);
  }
  release() {
    for (const id of this.tiles.keys()) this.removeTile(id);
    for (const object of this.selected || []) this.removeObject(object);
    this.selected = [];
    this.selection = '';
    this.stats.selectionBytes = 0;
    this.sourceVersion = -1;
    this.stats.tiles = 0;
  }
  dispose() {
    this.release();
    this.root.removeFromParent();
    for (const material of [this.lineMaterial,this.markMaterial,this.selectedMaterial,this.selectedPointMaterial]) material.dispose();
  }
}
