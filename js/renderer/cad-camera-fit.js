import {modelPoint} from '../../core/engineering/scene-axes.js';
import {cadPointerNdc} from './cad-entity-pick.js';
import {overlapInsets,insetFit,stageOverlayRects} from './fit-insets.js';
/**
 * js/renderer/cad-camera-fit.js
 *
 * Extracted bounding-box & ortho-frustum fit helpers for SceneRenderer.
 */

export function computeSceneBoundsBox(THREE, meshGroup, symbolGroup) {
  if (meshGroup.children.length === 0 && symbolGroup.children.length === 0) return null;
  const box = new THREE.Box3();
  if (meshGroup.children.length > 0) box.expandByObject(meshGroup);
  if (symbolGroup.children.length > 0) box.expandByObject(symbolGroup);
  return box.isEmpty() ? null : box;
}

export function computeSceneBoundsSphere(THREE, meshGroup, symbolGroup) {
  const box = computeSceneBoundsBox(THREE, meshGroup, symbolGroup);
  if (!box) return null;
  const sphere = new THREE.Sphere();
  box.getBoundingSphere(sphere);
  return sphere;
}

export function syncOrthoFrustum(renderer, radius) {
  const width = Math.max(renderer._container.clientWidth, 1);
  const height = Math.max(renderer._container.clientHeight, 1);
  const aspect = width / height;
  const r = Math.max(radius, 0.001);
  renderer._orthoRadius = r;
  renderer._orthoCamera.left = -r * aspect;
  renderer._orthoCamera.right = r * aspect;
  renderer._orthoCamera.top = r;
  renderer._orthoCamera.bottom = -r;
  renderer._orthoCamera.zoom = 1;
  renderer._orthoCamera.updateProjectionMatrix();
}

// OrbitControls retains private pan/rotation deltas during damping. Consume
// them on the OLD pose, before a programmatic camera repositioning.
export function drainOrbitMotion(renderer) {
  const controls=renderer?._controls;if(!controls)return;
  const damping=controls.enableDamping,rotate=controls.autoRotate;
  controls.enableDamping=false;controls.autoRotate=false;
  try { controls.update(); } finally {controls.enableDamping=damping;controls.autoRotate=rotate;}
}

export function settleOrbitControlsAndResetZoom(renderer) {
  const controls = renderer?._controls;
  if (controls) {
    const prevDamping = controls.enableDamping;
    controls.enableDamping = false;
    controls.update();
    if (renderer._orthoCamera) {
      renderer._orthoCamera.zoom = 1;
      renderer._orthoCamera.updateProjectionMatrix();
    }
    controls.update();
    controls.enableDamping = prevDamping;
  } else if (renderer?._orthoCamera) {
    renderer._orthoCamera.zoom = 1;
    renderer._orthoCamera.updateProjectionMatrix();
  }
}

export function perspectiveFitDistance(THREE, renderer, radius) {
  const r = Math.max(radius, 0.001);
  const aspect = Math.max(renderer._container.clientWidth, 1) / Math.max(renderer._container.clientHeight, 1);
  const vFov = THREE.MathUtils.degToRad(renderer._perspectiveCamera.fov);
  const hFov = 2 * Math.atan(Math.tan(vFov / 2) * aspect);
  return Math.max(r / Math.sin(vFov / 2), r / Math.sin(hFov / 2)) * 1.15;
}

// Construct the perspective direction in camera-local space before applying
// world rotation. Unprojecting a world point then subtracting the camera
// position loses significant digits at distant WCS origins.
export function setPreciseCadRay(THREE,raycaster,camera,ndcX,ndcY){
 camera.updateMatrixWorld(true);
 if(camera.isPerspectiveCamera){raycaster.ray.origin.setFromMatrixPosition(camera.matrixWorld);raycaster.ray.direction.set(ndcX,ndcY,.5).applyMatrix4(camera.projectionMatrixInverse).transformDirection(camera.matrixWorld);raycaster.camera=camera;}
 else raycaster.setFromCamera({x:ndcX,y:ndcY},camera);
 return raycaster;
}
export function projectPreciseCadPoint(THREE,camera,point){camera.updateMatrixWorld(true);const origin=new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld),rotation=new THREE.Matrix3().setFromMatrix4(camera.matrixWorldInverse);return point.clone().sub(origin).applyMatrix3(rotation).applyMatrix4(camera.projectionMatrix);}
// The CAD document owns WCS coordinates, not an arbitrary global extent limit.
export function pickNativeCadPlane(THREE,camera,ndcX,ndcY,planeCoord=0){
  if(!camera||![ndcX,ndcY,planeCoord].every(Number.isFinite))return null;
  camera.updateMatrixWorld(true);
  const raycaster=setPreciseCadRay(THREE,new THREE.Raycaster(),camera,ndcX,ndcY);
  const plane=new THREE.Plane(new THREE.Vector3(0,0,1),-planeCoord),hit=new THREE.Vector3();
  if(Math.abs(raycaster.ray.direction.dot(plane.normal))<1e-4||!raycaster.ray.intersectPlane(plane,hit)||![hit.x,hit.y,hit.z].every(Number.isFinite))return null;
  return {x:hit.x,y:hit.y,z:hit.z};
}
export function pickViewPlanePoint(THREE, renderer, ndcX, ndcY, anchorPoint = null, options={}) {
  const cam = renderer?._camera;
  if (!cam || !THREE?.Raycaster || !THREE?.Plane || !THREE?.Vector3) return null;
  const camDir = new THREE.Vector3();
  cam.getWorldDirection?.(camDir);
  if (!options.exactViewPlane && Math.abs(camDir.z) >= 0.7 && typeof renderer.pickPlane === 'function') {
    return renderer.pickPlane(ndcX, ndcY, anchorPoint?.z ?? 0);
  }
  const raycaster = new THREE.Raycaster();
  if(renderer._isCadMode)setPreciseCadRay(THREE,raycaster,cam,ndcX,ndcY);else raycaster.setFromCamera({ x: ndcX, y: ndcY }, cam);
  const t = renderer._controls?.target;
  const anchor = (anchorPoint && Number.isFinite(anchorPoint.x))
    ? new THREE.Vector3(anchorPoint.x, anchorPoint.y || 0, anchorPoint.z || 0)
    : new THREE.Vector3(t?.x || 0, t?.y || 0, t?.z || 0);
  const normal = camDir.lengthSq() > 1e-8 ? camDir.clone().normalize() : new THREE.Vector3(0, 0, -1);
  const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(normal, anchor);
  const hit = new THREE.Vector3();
  if (!raycaster.ray.intersectPlane(plane, hit)) return null;
  if (!Number.isFinite(hit.x) || !Number.isFinite(hit.y) || !Number.isFinite(hit.z)) return null;
  if (!renderer._isCadMode && (Math.abs(hit.x) > 1e7 || Math.abs(hit.y) > 1e7 || Math.abs(hit.z) > 1e7)) return null;
  return { x: hit.x, y: hit.y, z: hit.z };
}

// Depth offsets are signed toward the camera. Preserve the existing navigation
// allowance, but never let the projected XY envelope discard actual depth.
export function fitDepthEnvelope(distance,minDepth,maxDepth,transverseSpan,perspective){
 const span=Math.max(1,transverseSpan,maxDepth-minDepth);
 const pad=Math.max(0.01,span*0.04);
 const nearDepth=distance-maxDepth,farDepth=distance-minDepth;
 return perspective
  ?{near:Math.max(0.01,Math.min(distance-span*6,nearDepth-pad)),far:Math.max(1000,distance+span*10,farDepth+pad)}
  :{near:Math.min(-10000,nearDepth-pad),far:Math.max(100000,farDepth+pad)};
}
function applyDepthEnvelope(camera,distance,minDepth,maxDepth,span,perspective){
 Object.assign(camera,fitDepthEnvelope(distance,minDepth,maxDepth,span,perspective));
 camera.updateProjectionMatrix();
}
export function fitCameraToBox(THREE, renderer, box, marginRatio = 0.04, options = {}) {
  if (!box || box.isEmpty?.()) return;
  const center = new THREE.Vector3();
  box.getCenter(center);
  const size = new THREE.Vector3();
  box.getSize(size);

  const width = Math.max(renderer._container.clientWidth, 1);
  const height = Math.max(renderer._container.clientHeight, 1);
  const aspect = width / height;

  const preserve = Boolean(options?.preserveOrientation && renderer._camera && renderer._controls?.target);
  const curDir = preserve ? renderer._camera.position.clone().sub(renderer._controls.target) : null;
  if (preserve && curDir && curDir.lengthSq() > 1e-8) {
    const viewDir = curDir.clone().normalize();
    let up = (renderer._camera.up?.clone?.() || new THREE.Vector3(0, 1, 0)).normalize();
    const right = new THREE.Vector3().crossVectors(up, viewDir);
    if (right.lengthSq() < 1e-8) {
      up = Math.abs(viewDir.z) < 0.9 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(0, 1, 0);
      right.crossVectors(up, viewDir);
    }
    right.normalize();
    const camUp = new THREE.Vector3().crossVectors(viewDir, right).normalize();
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    let perspectiveDistance=0,minDepth=Infinity,maxDepth=-Infinity;
    const perspective=renderer._camera===renderer._perspectiveCamera;
    const tanV=perspective?Math.tan(THREE.MathUtils.degToRad(renderer._perspectiveCamera.fov)/2):null,tanH=perspective?tanV*aspect:null;
    for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) {
      const rel = new THREE.Vector3(x - center.x, y - center.y, z - center.z);
      const px = rel.dot(right), py = rel.dot(camUp),depth=rel.dot(viewDir);
      minDepth=Math.min(minDepth,depth);maxDepth=Math.max(maxDepth,depth);
      // Depth toward the camera reduces the available projected half-width.
      // Fit every actual box corner, including the nearer face, at the current FOV.
      if(perspective)perspectiveDistance=Math.max(perspectiveDistance,depth+(1+marginRatio)*Math.max(Math.abs(px)/tanH,Math.abs(py)/tanV));
      if (px < minX) minX = px; if (px > maxX) maxX = px;
      if (py < minY) minY = py; if (py > maxY) maxY = py;
    }
    const rawW = maxX - minX;
    const rawH = maxY - minY;
    const degenerateFloor = Math.max(rawW, rawH) < 1e-3 ? Math.max(1,size.x,size.y,size.z) : 0.001;
    const boxW = Math.max(rawW, degenerateFloor);
    const boxH = Math.max(rawH, degenerateFloor);
    // WT-01 E-19: fit into the band the stage's bottom dock leaves visible (ortho only).
    const insets=!perspective&&renderer._container?.getBoundingClientRect?overlapInsets(renderer._container.getBoundingClientRect(),stageOverlayRects(renderer._container)):{top:0,bottom:0};
    const inset=insetFit(height,insets),visibleAspect=width/(height/inset.scale);
    const orthoRadius = (visibleAspect >= (boxW / boxH) ? (boxH / 2) * (1 + marginRatio) : ((boxW / visibleAspect) / 2) * (1 + marginRatio))*inset.scale;
    syncOrthoFrustum(renderer, orthoRadius);
    if(inset.shiftPx)center.addScaledVector(camUp,-inset.shiftPx*2*orthoRadius/height);
    const clearance=Math.max(1,(maxDepth-minDepth)*0.04);
    const dist = perspective
      ? Math.max(perspectiveDistance,perspectiveFitDistance(THREE,renderer,Math.max(boxW,boxH)/2),maxDepth+clearance)
      : Math.max(orthoRadius * 2, curDir.length(), 500,maxDepth+clearance);
    applyDepthEnvelope(renderer._camera,dist,minDepth,maxDepth,Math.max(boxW,boxH),perspective);
    drainOrbitMotion(renderer);
    renderer._camera.position.copy(center).add(viewDir.multiplyScalar(dist));
    renderer._camera.lookAt(center);
    renderer._controls.target.copy(center);
    settleOrbitControlsAndResetZoom(renderer);
    renderer.updateGrid();
    renderer.renderNow?.();
    return;
  }

  const rawW = size.x;
  const rawH = size.y;
  const degenerateFloor = Math.max(rawW, rawH) < 1e-3 ? Math.max(1,size.x,size.y,size.z) : 0.001;
  const boxW = Math.max(rawW, degenerateFloor);
  const boxH = Math.max(rawH, degenerateFloor);
  const orthoRadius = aspect >= (boxW / boxH) ? (boxH / 2) * (1 + marginRatio) : ((boxW / aspect) / 2) * (1 + marginRatio);
  syncOrthoFrustum(renderer, orthoRadius);

  const perspective=renderer._camera===renderer._perspectiveCamera,halfDepth=size.z/2;
  const dist = perspective
    ? halfDepth+perspectiveFitDistance(THREE,renderer,Math.max(boxW,boxH)/2)
    : Math.max(orthoRadius * 2,500,halfDepth+Math.max(1,size.z*0.04));
  applyDepthEnvelope(renderer._camera,dist,-halfDepth,halfDepth,Math.max(boxW,boxH),perspective);
  if (renderer._isCadMode) { renderer._camera.up.set(0, 1, 0); renderer._activeViewPreset = 'plan'; }
  else { renderer._camera.up.set(0, 1, 0); renderer._activeViewPreset = 'front'; }
  drainOrbitMotion(renderer);
  renderer._camera.position.set(center.x, center.y, center.z + dist);
  renderer._camera.lookAt(center);
  renderer._controls.target.copy(center);
  settleOrbitControlsAndResetZoom(renderer);
  renderer.updateGrid();
  renderer.renderNow?.();
}

// Resolve the painted canvas once. View-plane mode is explicit; planar entities keep elevation.
export function pickEventWorldPoint(renderer,container,ev,anchor,mode='plane') {
 const ndc=cadPointerNdc(ev,renderer,container);if(!ndc)return null;
 const point=typeof anchor==='object'&&anchor?anchor:{x:0,y:0,z:Number(anchor)};
 if(![point.x,point.y,point.z].every(Number.isFinite))return null;
 return mode==='view'&&renderer?.pickViewPlane?renderer.pickViewPlane(ndc.x,ndc.y,point,{exactViewPlane:true}):renderer?.pickPlane?.(ndc.x,ndc.y,point.z)??null;
}


// Pointer telemetry always reports source coordinates: native DXF WCS or PCF mm.
export function pickCursorModelPoint(renderer,ndcX,ndcY,solid){
  if(!solid)return renderer?.pickPlane?.(ndcX,ndcY,0)??null;
  const p=renderer?.pickViewPlane?.(ndcX,ndcY,null,{exactViewPlane:true});
  return p&&!renderer._isCadMode?modelPoint(p):p??null;
}
