// Overlays on the canvas: the support symbols switch off and on without touching the supports themselves,
// and another overlay needs one entry in core/overlays, also on pipes that are drawn in batches.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import * as THREE from 'three';
import {OVERLAYS,overlayShown,shownMarks,showOverlay,watchOverlays} from '../core/overlays/index.js';
import {supportRestraints} from '../core/engineering/support-restraints.js';
import {routeModelToComponents} from '../editor/route-engine-utils.js';
import {ComponentRootIndex,attachBatchLabel,attachComponentRoots,detachBatchLabel,followOverlays} from '../js/renderer/component-root-index.js';
globalThis.window??={addEventListener(){}};globalThis.document??={readyState:'loading',addEventListener(){}};const {domain:piping}=await import('../domains/piping/index.js');
const P=(x,y,z)=>({x,y,z}),VIEWS=['3d','draft2d','stick'],domain={...piping,buildLabel:()=>null};
const line={id:'L-7',spec:{pipeline:'L-7',size:150,odMm:168.3},nodes:[{id:'A',...P(0,0,3000)},{id:'B',...P(6000,0,3000)}],segments:[{id:'S',from:'A',to:'B',kind:'PIPE'}],
 engineering:['REST','SPRING'].map((k,i)=>({id:'S-'+k,type:'SUPPORT',anchor:{segmentId:'S',fraction:.25+i/2},payload:{id:'S-'+k,component:'SUPPORT',supportType:k},restraints:supportRestraints(k)}))};
const parts=routeModelToComponents([line]),pipe=parts.find(c=>c.type==='PIPE'),[rest]=parts.filter(c=>c.type==='SUPPORT');
const drawn=(c,visualProfile)=>{const mesh=piping.buildMesh(c,'NavisDark',{visualProfile,lineDiagram:visualProfile==='stick'});return {mesh,symbol:piping.buildSymbol(c,{visualProfile,mesh})};};
const scene=visualProfile=>{const g=()=>new THREE.Group();return {_meshGroup:g(),_symbolGroup:g(),_labelGroup:g(),_meshIndex:new Map(),_compIndex:new Map(),_componentRoots:new ComponentRootIndex(),_visualProfile:visualProfile,_selectedEntityIds:[],_disposeObjectTree(){}};};
const colours=root=>{const out=new Set();root.traverse(o=>{if(o.material)out.add(o.material.color.getHex());});return [...out];};
/** An overlay as a later one would be added: its own module, loaded on first use. */
const pins={id:'test-pins',title:'Pins',on:false,appliesTo:c=>c.type==='PIPE'||c.type==='SUPPORT',load:async()=>c=>{const p=c.geometry.ep2||c.geometry.origin,at=[p.x,p.y,p.z];return [{kind:'Pin',color:'#cc0000',attributes:{},primitives:[{kind:'sphere',centerMm:at,radiusMm:50}]},{kind:'Ring',color:'#00cc00',attributes:{},primitives:[{kind:'torus_ring',centerMm:at,majorRadiusMm:200,tubeRadiusMm:10,normalDir:[1,0,0]}]}];}};

test('support symbols: gone from every view when switched off, back when switched on',async()=>{
 assert.equal(overlayShown('support-symbols'),true);
 for(const view of VIEWS){
  const before=drawn(rest,view);assert.ok(before.mesh||before.symbol,view);
  try{await showOverlay('support-symbols',false);const off=drawn(rest,view);assert.equal(off.mesh,null,view);assert.equal(off.symbol,null,view);assert.ok(drawn(pipe,view).mesh,'a pipe is not a symbol');}finally{await showOverlay('support-symbols',true);}
  const after=drawn(rest,view);assert.equal(Boolean(after.mesh),Boolean(before.mesh));assert.equal(Boolean(after.symbol),Boolean(before.symbol));
 }
 await assert.rejects(showOverlay('nothing',true),/Unknown overlay/);
});
test('the body of a support is a part: it stays in the solid view',async()=>{
 const model=JSON.parse(gunzipSync(readFileSync(new URL('fixtures/pr41-benchmark/R22-final.solidplan.gz',import.meta.url)))).model,shoe=routeModelToComponents(model.routes).find(c=>c.type==='SUPPORT'&&piping.buildMesh(c,'NavisDark',{visualProfile:'3d'}));assert.ok(shoe);
 try{await showOverlay('support-symbols',false);const {mesh,symbol}=drawn(shoe,'3d');assert.ok(mesh);assert.equal(symbol,null);}finally{await showOverlay('support-symbols',true);}
});
test('another overlay: one entry draws its marks in their own colours, at their place, in every view',async()=>{
 OVERLAYS.push(pins);
 try{
  assert.deepEqual(shownMarks(pipe),[]);await showOverlay('test-pins',true);
  for(const view of VIEWS){
   // Pipes are drawn in batches and have no object of their own; their marks do, and they are picked as the pipe.
   const s=scene(view);attachBatchLabel(s,pipe,domain);const [root]=s._symbolGroup.children;assert.equal(s._symbolGroup.children.length,1);assert.equal(s._meshIndex.get(root.uuid),pipe);assert.deepEqual(colours(root),[0xcc0000,0x00cc00]);
   root.updateMatrixWorld(true);const box=new THREE.Box3().setFromObject(root.children[0]),middle=box.getCenter(new THREE.Vector3());assert.ok(middle.distanceTo(new THREE.Vector3(6,3,0))<.002,view+' '+middle.toArray());assert.ok(Math.abs(box.max.y-box.min.y-.1)<.002);assert.equal(root.children[0].children[0].isMesh===true,view==='3d');
   detachBatchLabel(s,pipe.id);assert.equal(s._symbolGroup.children.length,0);assert.equal(s._meshIndex.size,0);
  }
  // On a support both show: its own symbol where it was, and the marks.
  const own=drawn(rest,'3d').symbol,s=scene('3d');attachComponentRoots(s,rest,domain,null);const [both]=s._symbolGroup.children;assert.equal(both.children.length,3);own.updateMatrixWorld(true);both.updateMatrixWorld(true);
  await showOverlay('test-pins',false);const alone=drawn(rest,'3d').symbol,a=new THREE.Box3().setFromObject(alone),b=new THREE.Box3().setFromObject(both.children[2]);assert.ok(a.min.distanceTo(b.min)<1e-6&&a.max.distanceTo(b.max)<1e-6);assert.equal(piping.buildSymbol(pipe,{visualProfile:'3d'}),null);
 }finally{await showOverlay('test-pins',false);OVERLAYS.pop();}
});
test('a view draws only the parts that the switched overlay marks again, and nothing while it shows a drawing',async()=>{
 const calls=[],view={_isCadMode:false,_lastDomain:domain,_lastComponents:parts,reconcileComponents:({updated},d)=>calls.push([updated.map(c=>c.id),d===domain]),invalidatePresentation(){}},leave=followOverlays(view);
 try{
  await showOverlay('support-symbols',false);assert.deepEqual(calls.splice(0),[[['S-REST','S-SPRING'],true]]);view._isCadMode=true;await showOverlay('support-symbols',true);assert.deepEqual(calls,[]);
  view._isCadMode=false;view._lastComponents=null;view._lastDomain=null;await showOverlay('support-symbols',false);assert.deepEqual(calls,[]);
 }finally{leave();await showOverlay('support-symbols',true);}
 view._lastComponents=parts;view._lastDomain=domain;await showOverlay('support-symbols',true);assert.deepEqual(calls,[],'a closed view is not told');
 const told=[],stop=watchOverlays(o=>told.push(o.id));await showOverlay('support-symbols',true);stop();await showOverlay('support-symbols',true);assert.deepEqual(told,['support-symbols']);
});
