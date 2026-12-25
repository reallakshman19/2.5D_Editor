// Draft 2D: a pipe has its true width from wherever you look, and a click meets its lines where they are drawn.
// The graphics card does the same turn; tests/site/plant-export-browser.mjs reads that from the canvas.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {buildDraft2dBend,buildDraft2dPipe} from '../domains/piping/draft2d-renderer.js';
import {buildMesh} from '../domains/piping/geometry-builder.js';
import {EngineeringLineBatches} from '../js/renderer/engineering-line-batches.js';
import {isShownCurve,ShownCorners} from '../core/engineering/shown-corners.js';

const P=(x,y,z)=>({x,y,z}),v=p=>new THREE.Vector3(p.x/1000,p.z/1000,-p.y/1000),OD=219.1,R=OD/2000;
const pipe=(id,a,b)=>({id,type:'PIPE',attributes:{SOURCE:'route-engine'},geometry:{origin:a,ep1:a,ep2:b,bore:200,odMm:OD}});
const RUNS={east:[P(0,0,0),P(3000,0,0)],north:[P(0,0,0),P(0,3000,0)],up:[P(0,0,0),P(0,0,3000)],slanted:[P(500,0,0),P(2000,2500,900)]};
const VIEWS={above:[0,-1,0],front:[0,0,-1],right:[-1,0,0],'corner of the room':[-1,-.8,-1.3]};
/** Draws a part alone and in a batch, and gives the objects to click on. */
function both(part,shown,run){
 const batch=new EngineeringLineBatches(new THREE.Group(),'draft2d'),alone=(shown.type==='PIPE'?buildDraft2dPipe:buildDraft2dBend)(shown,'NavisDark');assert.equal(batch.add(part,shown),true);batch.flushBounds();
 try{for(const root of [alone,batch.group]){root.updateMatrixWorld(true);run(root,root===alone?'alone':'in a batch');}}finally{batch.clear();}
}
const outlines=root=>root.children.filter(o=>o.geometry.getAttribute('axisPoint'));
/** Whether a click at `at`, looking along `look`, meets an outline. */
function meets(root,at,look){const ray=new THREE.Raycaster(at.clone().addScaledVector(look,-20),look);ray.params.Line.threshold=.002;return ray.intersectObjects(outlines(root),false).length>0;}

test('a straight pipe is as wide as its outside diameter from every direction',()=>{
 for(const [name,[a,b]] of Object.entries(RUNS))for(const [view,d] of Object.entries(VIEWS)){
  const part=pipe('p',a,b),look=new THREE.Vector3(...d).normalize(),along=v(b).sub(v(a)).normalize(),side=along.clone().cross(look),middle=v(a).lerp(v(b),.4),what=`${name} pipe from ${view}`;
  both(part,part,(root,how)=>{
   if(side.length()<1e-9){for(const o of outlines(root))assert.ok(o.geometry.boundingSphere.radius>0);assert.equal(meets(root,v(a).add(new THREE.Vector3(R/2,0,0)),look)||meets(root,v(a).add(new THREE.Vector3(0,0,R/2)),look),true,what+' keeps its end line');return;}
   side.normalize();for(const s of [1,-1]){const at=middle.clone().addScaledVector(side,s*R);
    assert.equal(meets(root,at,look),true,`${what}, ${how}: no line at its edge`);assert.equal(meets(root,middle.clone().addScaledVector(side,s*R*.9),look),false,`${what}, ${how}: a line inside`);assert.equal(meets(root,middle.clone().addScaledVector(side,s*R*1.1),look),false,`${what}, ${how}: a line outside`);
    assert.ok(outlines(root).some(o=>o.geometry.boundingBox.clone().translate(o.position).expandByScalar(1e-6).containsPoint(at)),what+' is outside its box, so it could vanish at the edge of the canvas');}
  });
 }
});
test('a bend is as wide as its pipe from every direction',()=>{
 // Two pipes that turn upwards, so that no view shows the bend flat on the floor.
 const corner={id:'c',type:'ELBOW',attributes:{'ENGINEERING-BEND-BASIS':'VISUAL_CORNER_ONLY'},metadata:{source:{}},geometry:{origin:P(2500,0,0),cp:P(2500,0,0),bore:200}},parts=[pipe('a',P(0,0,0),P(2500,0,0)),pipe('b',P(2500,0,0),P(2500,1500,1500)),corner];
 const shown=new ShownCorners().load(parts).shown(corner);assert.ok(isShownCurve(shown));const r=shown.geometry.bendRadiusMm/1000,p1=v(shown.geometry.ep1),p2=v(shown.geometry.ep2),cp=v(shown.geometry.cp);
 // The middle of the arc lies on the line from the corner to its centre; there it runs like the straight line between its ends.
 const inward=p1.clone().add(p2).multiplyScalar(.5).sub(cp).normalize(),middle=cp.clone().addScaledVector(inward,Math.hypot(r,p1.distanceTo(cp))-r),along=p2.clone().sub(p1).normalize();
 for(const [view,d] of Object.entries(VIEWS)){
  const look=new THREE.Vector3(...d).normalize(),side=along.clone().cross(look).normalize();
  both(corner,shown,(root,how)=>{for(const s of [1,-1]){assert.equal(meets(root,middle.clone().addScaledVector(side,s*R),look),true,`bend from ${view}, ${how}: no line at its edge`);assert.equal(meets(root,middle.clone().addScaledVector(side,s*R*.9),look),false,`bend from ${view}, ${how}: a line inside`);}});
 }
});
test('an outline that stands turned and moved in the scene is met where it is seen',()=>{
 const [a,b]=RUNS.slanted,part=pipe('p',a,b),look=new THREE.Vector3(...VIEWS['corner of the room']).normalize(),frame=new THREE.Group();frame.rotation.set(.4,1.1,-.7);frame.position.set(3,-1,2);
 both(part,part,root=>{
  frame.add(root);frame.updateMatrixWorld(true);const [p,q]=[a,b].map(x=>frame.localToWorld(v(x))),side=q.clone().sub(p).cross(look).normalize(),middle=p.lerp(q,.4);
  for(const s of [1,-1]){assert.equal(meets(root,middle.clone().addScaledVector(side,s*R),look),true,'a line at its edge');assert.equal(meets(root,middle.clone().addScaledVector(side,s*R*.9),look),false,'no line inside');}
  frame.remove(root);
 });
});
test('a corner that stays sharp is drawn by its two pipes alone',()=>{
 const corner={id:'c',type:'ELBOW',attributes:{'ENGINEERING-BEND-BASIS':'VISUAL_CORNER_ONLY'},metadata:{source:{}},geometry:{origin:P(0,0,0),cp:P(0,0,0),ep1:P(-250,0,0),ep2:P(0,250,0),bore:200,odMm:OD}},branch=[pipe('a',P(-2000,0,0),P(0,0,0)),pipe('b',P(0,0,0),P(0,2000,0)),pipe('d',P(0,0,0),P(2000,0,0)),corner];
 const shown=new ShownCorners().load(branch).shown(corner);assert.equal(shown,corner);
 for(const how of [{visualProfile:'3d'},{visualProfile:'draft2d'},{visualProfile:'draft2d',lineDiagram:true}])assert.equal(buildMesh(shown,'NavisDark',{...how,presentation:true}),null,JSON.stringify(how));
});
