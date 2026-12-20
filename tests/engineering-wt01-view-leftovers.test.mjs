// WT-01 leftovers: Fit keeps the view before a model loads, side-view picks stay on the
// reference point's plane, and the catalogue can list tees only (E-44).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {createDiscoveryIndex,preferredRecordComponent} from '../data/catalogue/discovery.js';
// The renderer module registers capabilities on load and expects a page.
globalThis.document??={readyState:'loading',addEventListener(){}};
const {SceneRenderer}=await import('../js/renderer/scene-renderer.js');

const VIEWS={plan:[0,1,0],front:[0,0,1],back:[0,0,-1],right:[1,0,0],left:[-1,0,0],'iso-ne':[1,1,-1]};
function pickIn(view,ref,ndc=[0.3,0.2],cad=false){
 const camera=new THREE.OrthographicCamera(-5,5,5,-5,-1000,1000),dir=new THREE.Vector3(...VIEWS[view]);
 if(view==='plan')camera.up.set(0,0,-1);
 camera.position.copy(dir.multiplyScalar(50));camera.lookAt(0,0,0);camera.updateMatrixWorld(true);
 return SceneRenderer.prototype.pickPlane.call({_camera:camera,_isCadMode:cad},...ndc,ref);
}
const near=(a,b,m)=>assert.ok(Math.abs(a-b)<1e-6,m+': '+a+' vs '+b);

test('a side-view pick keeps the North or East of the reference point',()=>{
 const ref={x:3000,y:-2500,z:4000};
 near(pickIn('plan',ref).z,4000,'plan elevation');
 near(pickIn('iso-ne',ref).z,4000,'ISO elevation');
 for(const v of ['front','back'])near(pickIn(v,ref).y,-2500,v+' North');
 for(const v of ['right','left'])near(pickIn(v,ref).x,3000,v+' East');
});

test('an elevation alone never becomes a North or East coordinate',()=>{
 near(pickIn('plan',1500).z,1500,'plan elevation');
 near(pickIn('front',1500).y,0,'front North');
 near(pickIn('right',1500).x,0,'right East');
 near(pickIn('front',1500).z,1000,'front elevation comes from the cursor');
});

function fitRenderer({domain=null,cad=false,box=null}={}){
 const calls=[],camera={};
 return {calls,_camera:camera,_orthoCamera:camera,_perspectiveCamera:{},_activeViewPreset:'right',_isCadMode:cad,_lastDomain:domain,
  _pipeBatches:{flushBounds(){}},_sceneBoundsBox:()=>box,_sceneBoundsSphere:()=>box?{}:null,
  fitBox:(b,m,o)=>calls.push(['box',o.preserveOrientation]),_fitSceneSphere:p=>calls.push(['sphere',p]),updateGrid(){}};
}
const fit=o=>{const r=fitRenderer(o);SceneRenderer.prototype.fitAll.call(r);return r.calls;};

test('Fit keeps the current view before a piping model loads',()=>{
 assert.deepEqual(fit(),[['sphere','right']]);
 assert.deepEqual(fit({box:{}}),[['box',true]],'route or reference geometry without a loaded domain');
 assert.deepEqual(fit({domain:{name:'piping'},box:{}}),[['box',true]]);
});

test('Fit on a native CAD drawing still returns to its own default view',()=>{
 assert.deepEqual(fit({cad:true}),[['sphere',undefined]]);
 assert.deepEqual(fit({cad:true,box:{}}),[['box',false]]);
});

test('the fitting family can be narrowed to tees, preselected from a tee',()=>{
 const rows=[{id:'a',component:'ELBOW',size:'200'},{id:'b',component:'TEE',size:'200'},{id:'c',component:'TEE',size:'150'},{id:'d',component:'FITTING',size:'200'}];
 assert.equal(preferredRecordComponent('TEE',rows),'TEE');
 assert.equal(preferredRecordComponent('BEND',rows),'ELBOW');
 assert.equal(preferredRecordComponent('CAP',rows),'FITTING');
 assert.equal(preferredRecordComponent('PIPE',rows),'');
 assert.equal(preferredRecordComponent(null,rows),'');
 assert.equal(preferredRecordComponent('VALVE',[{component:'VALVE'}]),'','one kind needs no choice');
 assert.deepEqual(createDiscoveryIndex(rows)({facets:{component:'TEE'}}).map(x=>x.row.id),['b','c']);
});
