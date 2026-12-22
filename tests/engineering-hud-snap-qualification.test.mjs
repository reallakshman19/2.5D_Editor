import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {CadSnapController} from '../js/renderer/cad-snap-controller.js';
import {CadSnapOverlay} from '../js/renderer/cad-snap-overlay.js';
import {sceneXYZ,modelPoint} from '../core/engineering/scene-axes.js';
import {pickCursorModelPoint} from '../js/renderer/cad-camera-fit.js';
globalThis.document??={readyState:'loading',addEventListener(){}};
const {SceneRenderer}=await import('../js/renderer/scene-renderer.js');
const p=(x,y,z)=>({x,y,z});
const pipe=(id,a,b)=>({id,type:'PIPE',geometry:{ep1:a,ep2:b,bore:100}});
const same=(a,b)=>assert.ok(a&&Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)<1e-6,JSON.stringify({a,b}));
const size={width:1000,height:800};
const viewDirs={plan:[0,1,0],front:[0,0,1],right:[1,0,0],'iso-ne':[1,1,-1]};
function viewport(view,zoom,perspective=false){
  const camera=perspective?new THREE.PerspectiveCamera(45,1.25,.01,1000):new THREE.OrthographicCamera(-12.5,12.5,10,-10,-100,1000);
  if(view==='plan')camera.up.set(0,0,-1);
  camera.position.set(...viewDirs[view]).normalize().multiplyScalar(80);
  camera.lookAt(0,0,0);camera.zoom=zoom;camera.updateProjectionMatrix();camera.updateMatrixWorld(true);
  const r={_camera:camera,_isCadMode:false,_container:{clientHeight:size.height},_controls:{target:new THREE.Vector3()},
    projectWorldToNdc:SceneRenderer.prototype.projectWorldToNdc,pickPlane:SceneRenderer.prototype.pickPlane,pickViewPlane:SceneRenderer.prototype.pickViewPlane};
  return r;
}
function controller(r,parts){return new CadSnapController({renderer:r,shellApi:{getRouteEngine:()=>({getDerivedComponents:()=>parts})}});}
function probe(r,c,target,dx=7,options={}){
  const projection=r.projectWorldToNdc(...sceneXYZ(target.x,target.y,target.z),true);
  const ndc={x:projection.x+2*dx/size.width,y:projection.y,rect:size};
  const raw=r.pickPlane(ndc.x,ndc.y,0);
  assert.ok(raw,'Pointer ray intersects working plane');
  return c.resolveSnap(raw,null,{ndc,...options});
}
test('T0.2-D1: 36 orthographic pixel-aperture endpoint/midpoint probes',()=>{
  const a=p(0,0,0),b=p(6000,8000,10000);
  for(const view of ['plan','front','iso-ne'])for(const zoom of [.1,.25,.5,1,2,8]) {
    const r=viewport(view,zoom),c=controller(r,[pipe('riser',a,b)]);
    for(const [mode,target] of [['END',a],['MID',p(3000,4000,5000)]]){
      // Center the target, keeping the correct camera direction and scale.
      const center=new THREE.Vector3(...sceneXYZ(target.x,target.y,target.z));
      const direction=new THREE.Vector3(...viewDirs[view]).normalize();
      r._camera.position.copy(center).addScaledVector(direction,80);r._camera.lookAt(center);r._camera.updateMatrixWorld(true);
      const hit=probe(r,c,target,7,{activeModes:[mode]});
      assert.equal(hit.mode,mode,`${view}/${zoom}/${mode}`);same(hit.point,target);
      assert.equal(probe(r,c,target,20,{activeModes:[mode]}).mode,'OFF','reject outside screen aperture');
    }
    assert.ok(Math.abs(c.calculateWorldTolerance(r._camera,800)-350/zoom)<1e-8);
  }
});
test('T0.2-D1: perspective distance and zoom use actual projected pixel aperture',()=>{
  for(const zoom of [.5,1,3]){
    const r=viewport('iso-ne',zoom,true),a=p(1000,2000,3000),c=controller(r,[pipe('a',a,p(-18000,12000,3000))]);
    assert.equal(probe(r,c,a,7,{activeModes:['END']}).mode,'END');
    assert.equal(probe(r,c,a,20,{activeModes:['END']}).mode,'OFF');
    same(probe(r,c,a,7,{activeModes:['END']}).point,a);
  }
});
test('T0.2-D3/D4: valves, flanges, tees, nozzles and true riser features; bore warning and plane restriction',()=>{
  const r=viewport('iso-ne',1),parts=[
    {id:'valve',type:'VALVE',geometry:{ep1:p(-4000,2000,1000),ep2:p(-3000,2000,1000),bore:100}},
    {id:'flange',type:'FLANGE',geometry:{ep1:p(3000,-4000,1000),ep2:p(3000,-4000,1200),bore:150}},
    {id:'tee',type:'TEE',geometry:{ep1:p(3000,4000,2000),ep2:p(4000,4000,2000),bp:p(3500,5000,2000),branchBore:50}},
    {id:'nozzle',type:'NOZZLE',geometry:{ep1:p(-4000,-4000,3000),ep2:p(-4000,-4000,4000),bore:80}},
    pipe('vertical',p(0,0,1000),p(0,0,6000))
  ];
  for(const [id,role] of [['valve','ep1'],['flange','ep1'],['tee','bp'],['nozzle','ep2']]){
    const part=parts.find(c=>c.id===id),target=part.geometry[role],c=controller(r,[part]);
    const hit=probe(r,c,target,0,{activeModes:['END'],bore:200});
    assert.equal(hit.entityId,id);same(hit.point,target);assert.match(hit.warning,/Bore mismatch/);
    assert.equal(probe(r,c,target,0,{activeModes:['END'],acceptPoint:q=>q.z===0}).mode,'OFF');
  }
  const riser=controller(r,[parts[4]]);
  same(probe(r,riser,p(0,0,3500),7,{activeModes:['MID']}).point,p(0,0,3500));
});
test('T0.2: actual spatial intersections only; no false snaps between stacked pipes',()=>{
 const r=viewport('plan',1),a=pipe('a',p(-3000,0,0),p(3000,0,0)),b=pipe('b',p(0,-3000,0),p(0,3000,0));
 const c=controller(r,[a,b]),hit=probe(r,c,p(0,0,0),2,{activeModes:['INT']});assert.equal(hit.mode,'INT');same(hit.point,p(0,0,0));
 b.geometry.ep1.z=b.geometry.ep2.z=2000;
 assert.equal(probe(r,c,p(0,0,0),2,{activeModes:['INT']}).mode,'OFF');
});
test('T0.2-D2: snap glyph is placed at model point in shared scene axes, not swapped axes',()=>{
 const r=viewport('iso-ne',1,true),g=new CadSnapOverlay(THREE),target=p(1234,-2345,3456);
 g.setSnapGlyph({mode:'END',point:target},r._camera,800,false);
 same(modelPoint(g._markerMesh.position),target);
 assert.ok(g._markerMesh.quaternion.angleTo(r._camera.quaternion)<1e-6);g.destroy();
});
test('T0.1-D1: solid telemetry converts scene metres to source millimetres exactly once',()=>{
 const target=p(1234,-2345,3456);
 for(const view of ['plan','front','right','iso-ne']){
   const r=viewport(view,1,true);r._controls.target.set(...sceneXYZ(target.x,target.y,target.z));
   r._camera.lookAt(r._controls.target);r._camera.updateMatrixWorld(true);
   same(pickCursorModelPoint(r,0,0,true),target);
 }
 const native={_isCadMode:true,pickViewPlane:()=>target};same(pickCursorModelPoint(native,0,0,true),target);
});
test('T0.1-D2: plan, elevation and side presets survive profile transitions including nonempty models',()=>{
 for(const preset of ['plan','front','right','iso-ne'])for(const hasComponents of [true,false]){
   const calls=[],r={_isCadMode:false,_activeViewPreset:preset,_visualProfile:'draft2d',
     _lastComponents:hasComponents?[{}]:null,_lastDomain:hasComponents?{name:'piping'}:null,_pipeBatches:{size:1},
     _applyCameraForProfile(){},_applyControlsForProfile(){},loadComponents(...args){calls.push(args[2]);},
     setView(v){this._activeViewPreset=v;},fitAll(){throw Error('Preset must not be reset');}};
   for(const mode of ['stick','3d','draft2d']){
     SceneRenderer.prototype.applyVisualProfile.call(r,mode);assert.equal(r._activeViewPreset,preset);
     assert.equal(SceneRenderer.prototype.constructionPlaneForView.call(r),preset==='front'?'XZ':preset==='right'?'YZ':'XY');
   }
   assert.deepEqual(calls,hasComponents?[false,false,false]:[]);
 }
});

test('T0.2: perspective NEA uses projected segment parameter and nominal NPS/DN compatibility',()=>{
 const r=viewport('iso-ne',2,true),a=p(-6000,-3000,1000),b=p(10000,7000,9000),c=controller(r,[pipe('span',a,b)]);
 const target=p(1200,1500,4600);
 const hit=probe(r,c,target,0,{activeModes:['NEA']});assert.equal(hit.mode,'NEA');same(hit.point,target);
 const endpoint=probe(r,c,a,0,{activeModes:['END'],bore:'NPS4'});same(endpoint.point,a);assert.equal(endpoint.warning,undefined);
 assert.match(probe(r,c,a,0,{activeModes:['END'],bore:'NPS6'}).warning,/150.*100/);
});
