import * as THREE from 'three';
import { buildComponentObject } from './buildComponentObject.js';
import { sceneXYZ } from '../../core/engineering/scene-axes.js';

// Component builders work in model space (mm, Z up). glTF is metres, Y up, so each mesh is
// baked through the same mapping the live renderer uses.
const MODEL_TO_SCENE = new THREE.Matrix4().makeBasis(
  new THREE.Vector3(...sceneXYZ(1, 0, 0)),
  new THREE.Vector3(...sceneXYZ(0, 1, 0)),
  new THREE.Vector3(...sceneXYZ(0, 0, 1))
);

function toSceneSpace(mesh) {
  mesh.updateMatrix();
  mesh.geometry.applyMatrix4(new THREE.Matrix4().multiplyMatrices(MODEL_TO_SCENE, mesh.matrix));
  // Keep the node at the component centre, so exported translations stay meaningful.
  mesh.geometry.computeBoundingBox();
  const centre = mesh.geometry.boundingBox.getCenter(new THREE.Vector3());
  mesh.geometry.translate(-centre.x, -centre.y, -centre.z);
  mesh.position.copy(centre);
  mesh.quaternion.identity();
  mesh.scale.set(1, 1, 1);
  mesh.updateMatrix();
  return mesh;
}

export function buildExportScene(model, log) {
  const scene = new THREE.Scene();
  const root = new THREE.Group();
  root.name = 'PCF_EXPORT_ROOT';
  scene.add(root);

  const ambientLight = new THREE.AmbientLight(0xffffff, 0.6);
  const dirLight = new THREE.DirectionalLight(0xffffff, 0.8);
  dirLight.position.set(100, 1000, 100);
  scene.add(ambientLight);
  scene.add(dirLight);

  for (const comp of model.components) {
    try {
      const mesh = buildComponentObject(comp, log);
      if (mesh) root.add(toSceneSpace(mesh));
    } catch (err) {
      log.error('COMPONENT_BUILD_FAILED', {
        id: comp.id,
        message: String(err?.message || err),
      });
    }
  }

  log.info('SCENE_BUILT', { nodes: root.children.length });
  return scene;
}
