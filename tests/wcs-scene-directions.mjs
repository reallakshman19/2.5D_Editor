// Scene direction of each positive model axis, written out by hand so the browser
// tests do not reuse the application's own mapping (core/engineering/scene-axes.js).
// Model: X east, Y north, Z up. Scene (three.js): x east, y up, z south.
export const WCS_SCENE_DIRECTION=Object.freeze({X:[1,0,0],Y:[0,0,-1],Z:[0,1,0]});
