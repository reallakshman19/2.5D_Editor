import * as THREE from 'three';
import {SCENE_PER_MM, sceneDirection} from '../../core/engineering/scene-axes.js';
import {setUserData} from '../../js/vendor/buildDraftingScene.js';
import {buildThreeObjectsFromGraphicIR} from '../../vendor/graphic-mapping/three-adapter.js';
import {outlineLine} from './draft-outline.js';
import {compileEditorFitting, compileEditorSupport} from './graphic-mapping.js';

export function buildGraphicPresentation(comp, {draft = false, lineDiagram = false} = {}) {
  const isSupport = comp.type === 'SUPPORT';
  const ir = isSupport ? compileEditorSupport(comp, {lineDiagram}) :
    compileEditorFitting(comp, draft ? 'schematic_2d' : 'engineering_3d');
  if (!ir || (isSupport && !ir.length)) return null;
  const root = present(comp, ir, {outline: draft || lineDiagram, sides: draft && !isSupport});
  // Same view tag as the roots built by draft2d-renderer and line-diagram-symbols.
  if (lineDiagram) root.userData.visualProfile = 'lineDiagram';
  else if (draft) Object.assign(root.userData, {visualProfile: 'draft2d', draft2d: true});
  root.userData.graphicMapping = {schema: 'GraphicMappingProtocol.v1', items: isSupport ? ir : [ir]};
  return root;
}

/** The marks that overlays (core/overlays) put on a part, each in its own colour. */
export function buildMarks(comp, marks, {outline = false} = {}) {
  const palette = Object.fromEntries(marks.map(m => [m.color, parseInt(m.color.slice(1), 16)]));
  const items = marks.map(m => ({kind: 'MARK', id: comp.id, primitives: m.primitives.map(p => ({...p, colorRole: m.color}))}));
  const root = present(comp, items, {outline, palette, nets: true});
  root.children.forEach((group, i) => group.traverse(node => { if (node.isLine) node.material.color.set(marks[i].color); }));
  return root;
}

function present(comp, ir, {outline, palette, nets, sides}) {
  const root = buildThreeObjectsFromGraphicIR(THREE, ir, {sceneScale: SCENE_PER_MM, palette});
  // Rotate the authoring basis only at the display boundary.
  const up = sceneDirection({x: 0, y: 0, z: 1});
  root.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(up.x, up.y, up.z));
  if (outline) outlineMeshes(root, nets, sides);
  root.traverse(node => {
    const protocol = node.userData;
    setUserData(node, comp);
    Object.assign(node.userData, {graphicMapping: protocol, engineeringPresentationOnly: true});
  });
  return root;
}

/** A round body has no edge along its length. From the side it still ends somewhere: two lines, one object for each group. */
function roundSides(meshes) {
  const groups = new Map();
  for (const mesh of meshes) {
    const p = mesh.geometry.type === 'CylinderGeometry' && !mesh.geometry.parameters.openEnded && mesh.geometry.parameters;
    if (!p || p.radialSegments < 8 || Math.max(p.radiusTop, p.radiusBottom) * mesh.scale.x < .01) continue;
    const at = (x, y) => new THREE.Vector3(x, y, 0).multiply(mesh.scale).applyQuaternion(mesh.quaternion).add(mesh.position);
    const ends = [-1, 1].map(s => at(0, s * p.height / 2)), radii = [p.radiusBottom, p.radiusTop].map(r => r * mesh.scale.x), along = ends[1].clone().sub(ends[0]).normalize();
    if (!groups.has(mesh.parent)) groups.set(mesh.parent, {points: [], axis: [], sides: [], color: mesh.material.color.getHex(), data: mesh.userData});
    const g = groups.get(mesh.parent);
    for (const sign of [1, -1]) for (const i of [0, 1]) { g.points.push(at(sign * [p.radiusBottom, p.radiusTop][i], (i ? 1 : -1) * p.height / 2)); g.axis.push(ends[i]); g.sides.push(along.clone().multiplyScalar(sign * (radii[i] || 1e-6))); }
  }
  return [...groups].map(([parent, g]) => { const sides = outlineLine(g.points, g.axis, g.sides, g.color, true); sides.userData = g.data; return {parent, sides}; });
}

/** `nets` keeps shapes without a sharp edge visible: a ball shows the net of its surface. */
function outlineMeshes(root, nets, sides) {
  const meshes = [], materials = new Map();
  root.traverse(node => { if (node.isMesh) meshes.push(node); });
  if (sides) for (const line of roundSides(meshes)) line.parent.add(line.sides);
  for (const mesh of meshes) {
    const color = mesh.material.color.getHex();
    if (!materials.has(mesh.material)) materials.set(mesh.material, new THREE.LineBasicMaterial({color}));
    let edges = new THREE.EdgesGeometry(mesh.geometry, 25);
    if (nets && !edges.attributes.position.count) edges = new THREE.EdgesGeometry(mesh.geometry, 1);
    const outline = new THREE.LineSegments(edges, materials.get(mesh.material));
    outline.position.copy(mesh.position);
    outline.quaternion.copy(mesh.quaternion);
    outline.scale.copy(mesh.scale);
    outline.userData = mesh.userData;
    mesh.parent.add(outline);
    mesh.removeFromParent();
    mesh.geometry.dispose();
  }
  for (const material of materials.keys()) material.dispose();
}
