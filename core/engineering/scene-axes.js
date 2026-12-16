// WT-01 E-05: the one model-to-scene axis mapping.
// Model (PCF/CAESAR): X = East, Y = North, Z = Up, millimetres.
// Scene (three.js, Y-up): X = East, Y = Up, Z = South, metres.
// Plan then shows East right and North up; the mapping is a rotation (no mirror).
// '+ 0' turns -0 into 0 so buffers compare equal across builders.
export const SCENE_PER_MM = 0.001;
export const sceneXYZ = (x, y, z, s = SCENE_PER_MM) => [x * s, z * s, -y * s + 0];
export const scenePoint = (p, s = SCENE_PER_MM) => ({ x: p.x * s, y: p.z * s, z: -p.y * s + 0 });
export const sceneDirection = d => ({ x: d.x, y: d.z, z: -d.y + 0 });
export const modelPoint = (v, s = SCENE_PER_MM) => ({ x: v.x / s, y: -v.z / s + 0, z: v.y / s });
export const modelDirection = v => ({ x: v.x, y: -v.z + 0, z: v.y });
// Default radial reference for a scene-space axis: model North, or Up when the axis runs North.
export const sceneRadialReference = dir => Math.abs(dir.z) < .9 ? { x: 0, y: 0, z: -1 } : { x: 0, y: 1, z: 0 };
// Model axis unit vectors in scene terms (gizmo handles).
export const MODEL_AXES_IN_SCENE = Object.freeze({
  X: Object.freeze({ x: 1, y: 0, z: 0 }),
  Y: Object.freeze({ x: 0, y: 0, z: -1 }),
  Z: Object.freeze({ x: 0, y: 1, z: 0 })
});
