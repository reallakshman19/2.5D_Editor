// WT-01 E-05: model (X East, Y North, Z Up) maps to scene (X East, Y Up, Z South).
// Plan shows East right and North up; every camera preset sits at its compass label.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {sceneXYZ,scenePoint,sceneDirection,modelPoint,modelDirection,MODEL_AXES_IN_SCENE} from '../core/engineering/scene-axes.js';
import {constructionPlaneForView} from '../geometry/construction-plane.js';

const cross=(a,b)=>({x:a.y*b.z-a.z*b.y,y:a.z*b.x-a.x*b.z,z:a.x*b.y-a.y*b.x});
const v=a=>({x:a[0],y:a[1],z:a[2]});
const round=p=>Object.fromEntries(Object.entries(p).map(([k,x])=>[k,Math.round(x*1e9)/1e9+0]));

test('E-05 mapping is a rotation and round-trips points and directions',()=>{
 const p={x:1234.5,y:-678.25,z:4000};
 assert.deepEqual(sceneXYZ(p.x,p.y,p.z),[1.2345,4,0.67825]);
 assert.deepEqual(round(modelPoint(scenePoint(p))),p);
 assert.deepEqual(round(modelDirection(sceneDirection({x:0.6,y:0.8,z:0}))),{x:0.6,y:0.8,z:0});
 // Right-handed: East x North = Up in both frames (no mirror).
 const e=sceneDirection({x:1,y:0,z:0}),n=sceneDirection({x:0,y:1,z:0});
 assert.deepEqual(round(cross(e,n)),round(sceneDirection({x:0,y:0,z:1})));
 assert.deepEqual(MODEL_AXES_IN_SCENE.Y,sceneDirection({x:0,y:1,z:0}));
});

test('E-05 every model-to-scene path uses the shared mapping',()=>{
 const pipe=fs.readFileSync('geometry/pipe-geometry.js','utf8');
 assert.match(pipe,/sceneXYZ\(pos\.x, pos\.y, pos\.z, SCALE\)/);
 for(const f of ['geometry/annular-wall-kernel.js','geometry/fitting-insulation-kernel.js','geometry/support-assembly-kernel.js','geometry/support-polygon-prism.js','geometry/derived-solid-mesh.js','js/renderer/hud-preview-builder.js','js/renderer/compact-pipe-overview.js','runtime/engineering/solid-geometry-packet.js']){
  const s=fs.readFileSync(f,'utf8');
  assert.ok(s.includes('scene-axes.js'),f+' imports scene-axes');
  assert.doesNotMatch(s,/\.y\s*\*\s*\.001\s*,\s*[\w.]*\.z\s*\*\s*\.001\s*,\s*[\w.]*\.x\s*\*\s*\.001/,f+' has no Y,Z,X swizzle');
 }
});

test('E-05 camera presets: Plan is East right, North up; others at their compass point',()=>{
 const src=fs.readFileSync('js/renderer/scene-renderer.js','utf8');
 const table=src.match(/: \{ 'iso-ne'[^}]+\}; \/\/ scene X=E, Z=S/)[0];
 const dir=k=>v(JSON.parse(table.match(new RegExp("(?:'"+k+"'|\\b"+k+"): (\\[[^\\]]+\\])"))[1]));
 // Plan: camera above, up = North.
 const up=v([0,0,-1]),forward={x:-dir('plan').x,y:-dir('plan').y,z:-dir('plan').z},right=cross(forward,up);
 assert.deepEqual(round(modelDirection(right)),{x:1,y:0,z:0},'East points right');
 assert.deepEqual(round(modelDirection(up)),{x:0,y:1,z:0},'North points up');
 assert.match(src,/\['plan','bottom'\]\.includes\(activeKey\)\) \? \[0, 0, -1\]/);
 const compass={front:{x:0,y:-1},back:{x:0,y:1},right:{x:1,y:0},left:{x:-1,y:0},'iso-ne':{x:1,y:1},'iso-nw':{x:-1,y:1},'iso-se':{x:1,y:-1},'iso-sw':{x:-1,y:-1}};
 for(const [k,c] of Object.entries(compass)){const m=modelDirection(dir(k));assert.deepEqual([Math.sign(m.x)+0,Math.sign(m.y)+0],[c.x,c.y],k+' camera sits at its compass point');}
 assert.equal(constructionPlaneForView('front'),'XZ');
 assert.equal(constructionPlaneForView('right'),'YZ');
 assert.equal(constructionPlaneForView('plan'),'XY');
});
