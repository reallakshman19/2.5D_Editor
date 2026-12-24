import * as THREE from 'three';
import {SCENE_PER_MM, sceneDirection} from '../../core/engineering/scene-axes.js';
import {setUserData} from '../../js/vendor/buildDraftingScene.js';
import {buildThreeObjectsFromGraphicIR} from '../../vendor/graphic-mapping/three-adapter.js';
import {compileEditorFitting, compileEditorSupport} from './graphic-mapping.js';

export function buildGraphicPresentation(comp, {draft = false, lineDiagram = false} = {}) {
  const isSupport = comp.type === 'SUPPORT';
  const ir = isSupport ? compileEditorSupport(comp, {lineDiagram}) :
    compileEditorFitting(comp, draft ? 'schematic_2d' : 'engineering_3d');
  if (!ir || (isSupport && !ir.length)) return null;
  const root = present(comp, ir, {outline: draft || lineDiagram});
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

function present(comp, ir, {outline, palette, nets}) {
  const root = buildThreeObjectsFromGraphicIR(THREE, ir, {sceneScale: SCENE_PER_MM, palette});
  // Rotate the authoring basis only at the display boundary.
  const up = sceneDirection({x: 0, y: 0, z: 1});
  root.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(up.x, up.y, up.z));
  if (outline) outlineMeshes(root, nets);
  root.traverse(node => {
    const protocol = node.userData;
    setUserData(node, comp);
    Object.assign(node.userData, {graphicMapping: protocol, engineeringPresentationOnly: true});
  });
  return root;
}

/** `nets` keeps shapes without a sharp edge visible: a ball shows the net of its surface. */
function outlineMeshes(root, nets) {
  const meshes = [], materials = new Map();
  root.traverse(node => { if (node.isMesh) meshes.push(node); });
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
