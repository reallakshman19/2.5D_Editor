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
  const root = buildThreeObjectsFromGraphicIR(THREE, ir, {sceneScale: SCENE_PER_MM});
  // Rotate the authoring basis only at the display boundary.
  const up = sceneDirection({x: 0, y: 0, z: 1});
  root.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(up.x, up.y, up.z));
  if (draft || lineDiagram) outlineMeshes(root);
  root.traverse(node => {
    const protocol = node.userData;
    setUserData(node, comp);
    Object.assign(node.userData, {graphicMapping: protocol, engineeringPresentationOnly: true});
  });
  // Same view tag as the roots built by draft2d-renderer and line-diagram-symbols.
  if (lineDiagram) root.userData.visualProfile = 'lineDiagram';
  else if (draft) Object.assign(root.userData, {visualProfile: 'draft2d', draft2d: true});
  root.userData.graphicMapping = {schema: 'GraphicMappingProtocol.v1', items: isSupport ? ir : [ir]};
  return root;
}

function outlineMeshes(root) {
  const meshes = [], materials = new Map();
  root.traverse(node => { if (node.isMesh) meshes.push(node); });
  for (const mesh of meshes) {
    const color = mesh.material.color.getHex();
    if (!materials.has(mesh.material)) materials.set(mesh.material, new THREE.LineBasicMaterial({color}));
    const outline = new THREE.LineSegments(new THREE.EdgesGeometry(mesh.geometry, 25), materials.get(mesh.material));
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
