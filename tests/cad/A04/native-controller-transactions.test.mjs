import test from 'node:test';
import assert from 'node:assert/strict';
import {Worker} from 'node:worker_threads';
import {CadDocumentSession} from '../../../js/ui/cad/cad-document-session.js';
import {CadDraftController} from '../../../js/renderer/cad-draft-controller.js';
import {CadTransformController} from '../../../js/renderer/cad-transform-controller.js';
import {CadAnnotateController} from '../../../js/renderer/cad-annotate-controller.js';
import {CadInsertController} from '../../../js/renderer/cad-insert-controller.js';
import {CadRoutingModifyController} from '../../../js/renderer/cad-routing-modify-controller.js';
import {CadBreakJoinController} from '../../../js/renderer/cad-break-join-controller.js';
import {CadModifyController} from '../../../js/renderer/cad-modify-controller.js';
import {CadUtilityToolsController} from '../../../js/renderer/cad-utility-tools-controller.js';
import {DxfDocumentWriter as W} from '../../../formats/dxf/writer/dxf-document-writer.js';
import {DxfDocumentParser as P} from '../../../formats/dxf/parser/dxf-document-parser.js';
import {DxfEntity} from '../../../formats/dxf/model/dxf-entity.js';
import {AddEntityCommand} from '../../../core/commands/cad/index.js';
import {GripEditCommand as PointerGrip} from '../../../core/grips/grip-edit-command.js';
import {GripEditCommand as IndexedGrip} from '../../../core/commands/cad/index.js';
import {encodeCommand,decodeCommand} from '../../../runtime/cad/session-command-codec.js';
import {captureRecoveryRecord,restoreRecoveryAuthority} from '../../../runtime/cad/native-recovery-journal.js';
const worker=()=>new Worker(new URL('./real-worker-entry.mjs',import.meta.url),{workerData:'document'});
const pt=(x,y,z=0)=>({x,y,z});
const open=(live,factory=worker)=>{const s=new CadDocumentSession({transactionWorkerFactory:factory});s.interactiveWorkerTransactions=live;s.createBlankDocument('native.dxf');return s;};
const addLine=(s,a,b)=>{const e=new DxfEntity({type:'LINE',layerId:'0',geometry:{start:a,end:b}});s.executeCommand(new AddEntityCommand(e));return e.id;};
const bytes=s=>W.writeBytes(s.document);
const committed=async(s,action)=>{const revision=s.document.revision;await action();assert.equal(s.document.revision,revision+1);};
const draft=async(s,tool,points,close=false)=>{const c=new CadDraftController({cadSession:s});c.activateTool(tool);for(const p of points)await c.handlePointClick(p);if(['polyline','spline'].includes(tool))await c.commitActiveChain(close);c.deactivateTool();};
async function pair(name,setup,actions,check){
 const a=open(true),b=open(false),receipts=[];a.subscribe(e=>{if(e.reason==='execute')receipts.push(e.execution);});
 try{const aa=setup(a),bb=setup(b),basis=a.document.revision;receipts.length=0;
  for(const action of actions){await committed(a,()=>action(a,aa));await committed(b,()=>action(b,bb));assert.deepEqual(bytes(a),bytes(b));assert.equal(receipts.at(-1),'worker-lease');assert.equal(a.document.revision,b.document.revision);}
  assert.equal(receipts.length,actions.length);check?.(a,aa);const edited=bytes(a),restored=restoreRecoveryAuthority(structuredClone(captureRecoveryRecord(a,'check')));assert.deepEqual(W.writeBytes(restored.document),edited);assert.equal(restored.commandHistory.undoCount,a.commandHistory.undoCount);
  for(let i=0;i<actions.length;i++){await a.submitUndo();b.undo();assert.deepEqual(bytes(a),bytes(b));}assert.equal(a.commandHistory.undoCount,basis);for(let i=0;i<actions.length;i++){await a.submitRedo();b.redo();assert.deepEqual(bytes(a),bytes(b));}assert.deepEqual(bytes(a),edited);const parsed=P.parse(edited);assert.deepEqual(W.writeBytes(parsed),edited);console.log('P3A_CONTROLLER '+JSON.stringify({name,operations:actions.length,undo:actions.length,redo:actions.length,exact:true}));
 }finally{a.clear();b.clear();}
}
const noSetup=()=>null;
test('burst Line and Hatch inputs follow acknowledged geometry and retire on source replacement', {timeout:30000}, async()=>{
 const s=open(true),line=new CadDraftController({cadSession:s}),hatch=new CadAnnotateController({cadSession:s});
 s.transactionLease.openStallMs=()=>0;
 try{
  line.activateTool('line');line.handlePointClick(pt(0,0));
  await Promise.all([line.handlePointClick(pt(10,0)),line.handlePointClick(pt(30,0))]);
  assert.deepEqual(s.document.entities.map(e=>e.geometry),[
   {start:pt(0,0),end:pt(10,0)},{start:pt(10,0),end:pt(30,0)},
  ]);
  const boundaries=[50,100].map(x=>{
   const e=new DxfEntity({type:'CIRCLE',layerId:'0',geometry:{center:pt(x,0),radius:10}});
   s.executeCommand(new AddEntityCommand(e));return e;
  });
  hatch.activateTool('HATCH');
  await Promise.all(boundaries.map(e=>hatch.processAction(e.geometry.center,e,{isSolid:true})));
  assert.equal(s.document.entities.filter(e=>e.type==='HATCH').length,2);
  const pending=[line.handlePointClick(pt(40,0)),line.handlePointClick(pt(50,0))];
  s.createBlankDocument('replacement.dxf');
  await Promise.all(pending);
  assert.equal(s.document.revision,0);
  assert.equal(s.document.entities.length,0);
 }finally{s.clear();}
});
test('CF1 ten drafted objects via actual worker with exact direct parity',()=>pair('draft',noSetup,[
 (s)=>draft(s,'line',[pt(0,0),pt(10,0)]),(s)=>draft(s,'line',[pt(10,0),pt(20,0)]),(s)=>draft(s,'rectangle',[pt(30,0),pt(40,10)]),(s)=>draft(s,'circle',[pt(60,0),pt(65,0)]),(s)=>draft(s,'arc',[pt(80,0),pt(85,0),pt(80,5)]),(s)=>draft(s,'polyline',[pt(100,0),pt(110,0),pt(110,10)],true),(s)=>draft(s,'polygon',[pt(130,0),pt(135,0)]),(s)=>draft(s,'ellipse',[pt(150,0),pt(160,0),pt(150,5)]),(s)=>draft(s,'spline',[pt(170,0),pt(175,5),pt(180,0)]),(s)=>draft(s,'line',[pt(200,0,3),pt(210,0,7)])],s=>{assert.equal(s.document.entities.length,10);assert.deepEqual(s.document.entities[0].geometry.end,pt(10,0));assert.equal(s.document.entities[3].geometry.radius,5);assert.equal(s.document.entities.at(-1).geometry.end.z,7);}));
test('CF2 six native transforms incl distinct pointer grip / stretch',()=>pair('transform',s=>({id:addLine(s,pt(0,0,3),pt(10,0,3)),c:new CadTransformController({cadSession:s})}),[
 (s,{id,c})=>c._executeMove([id],5,0,0),(s,{id,c})=>c._executeCopy([id],0,10,0),(s,{id,c})=>c._executeRotate([id],pt(5,0,3),90),(s,{id,c})=>c._executeScale([id],pt(5,0,3),2),(s,{id,c})=>{c.crossingBox={minX:4,maxX:6,minY:19,maxY:21};return c._executeStretch([id],2,0,4);},(s,{id,c})=>c._executeMirror([id],pt(0,0),pt(0,10))],(s,{id})=>{const e=s.getEntity(id);assert.equal(e.geometry.end.z,7);assert.equal(s.document.entities.length,3);}));
test('CF3 five annotation transactions preserve native text, dimension and hatch',()=>pair('annotation',s=>{const c=new CadAnnotateController({cadSession:s});const e=new DxfEntity({type:'CIRCLE',layerId:'0',geometry:{center:pt(0,0),radius:10}});s.executeCommand(new AddEntityCommand(e));return {c,id:e.id};},[
 (s,{c})=>{c.activateTool('MTEXT');return c.processAction(pt(20,0),null,{text:'TEST NOTE',height:10});},async(s,{c})=>{c.activateTool('LEADER');await c.processAction(pt(20,20));return c.processAction(pt(30,20),null,{text:'LEADER',height:10});},async(s,{c})=>{c.activateTool('DIM_ALIGNED');await c.processAction(pt(0,0));await c.processAction(pt(3,4));const r=await c.processAction(pt(0,8));assert.equal(r.value,5);},async(s,{c,id})=>{c.activateTool('DIM_RADIUS');await c.processAction(pt(10,0),s.getEntity(id));const r=await c.processAction(pt(20,0));assert.equal(r.radius,10);},(s,{c,id})=>{c.activateTool('HATCH');return c.processAction(pt(0,0),s.getEntity(id),{isSolid:true});}],s=>{assert.equal(s.document.entities.filter(e=>e.type==='MTEXT').length,2);assert.equal(s.document.entities.filter(e=>e.type==='DIMENSION').length,2);assert.equal(s.document.entities.filter(e=>e.type==='HATCH').length,1);}));
test('CF4 five owned block insertions with deterministic native symbol definitions',()=>pair('insertion',s=>new CadInsertController({cadSession:s}),['VALVE','FLANGE','TEE','SUPPORT'].map((type,i)=>(s,c)=>c.insertComponent(type,pt(i*1000,0),i*90)).concat([(s,c)=>c.insertBlock(s.document.entities[0].attributes.blockName,pt(5000,0),45,2)]),s=>{assert.equal(s.document.entities.length,5);assert.equal(s.document.entities.at(-1).geometry.scale.x,2);assert.equal(s.document.entities.at(-1).geometry.rotation,45);assert.equal(s.document.entities[0].attributes.blockName,s.document.entities.at(-1).attributes.blockName);}));
test('CF5 routing bend and tee preserve analytic incidence',()=>pair('routing',s=>({c:new CadRoutingModifyController({cadSession:s}),ids:[addLine(s,pt(0,0),pt(100,0)),addLine(s,pt(100,0),pt(100,100)),addLine(s,pt(200,0),pt(400,0)),addLine(s,pt(300,20),pt(300,100))]}),[
 async(s,{c,ids})=>{s.selectionManager.select(ids.slice(0,2));const r=await c.activateTool('AUTO_BEND',{radius:10});assert.equal(r.createdArc.geometry.radius,10);},async(s,{c,ids})=>{s.selectionManager.select(ids.slice(2));const r=await c.activateTool('AUTO_TEE',{splitHeader:true,insertSymbol:true});assert.deepEqual(r.junctionPoint,pt(300,0));}],(s,{ids})=>{assert.equal(s.getEntity(ids[3]).geometry.start.y,0);assert.equal(s.document.entities.filter(e=>e.type==='ARC').length,1);assert.equal(s.document.entities.filter(e=>e.type==='INSERT').length,1);}));
test('GF1 break and join actual committed entities',()=>pair('break/join',s=>({c:new CadBreakJoinController({cadSession:s}),id:addLine(s,pt(0,0),pt(100,0))}),[
 (s,{c,id})=>{c.activateTool('BREAK',{splitAtPoint:true});return c.processAction(s.getEntity(id),pt(50,0));},(s,{c})=>c.executeJoin(s.document.entities.map(e=>e.id))],s=>{assert.equal(s.document.entities.length,1);assert.equal(s.document.entities[0].type,'LWPOLYLINE');assert.equal(s.document.entities[0].geometry.vertices.length,3);}));
test('GF2 distinct wire classes and exact recovery history prototypes',async()=>{const s=open(true);try{const id=addLine(s,pt(0,0),pt(10,0)),a=new PointerGrip({entityId:id,grip:{entityId:id,role:'END',point:pt(10,0)},newPosition:pt(20,0),basePosition:pt(10,0)}),b=new IndexedGrip(id,'end',pt(30,0));assert.notEqual(encodeCommand(a).type,encodeCommand(b).type);assert.ok(decodeCommand(encodeCommand(a)) instanceof PointerGrip);assert.ok(decodeCommand(encodeCommand(b)) instanceof IndexedGrip);assert.equal((await s.submitCommand(a)).execution,'worker-lease');assert.equal((await s.submitCommand(b)).execution,'worker-lease');const restored=restoreRecoveryAuthority(structuredClone(captureRecoveryRecord(s,'grip')));assert.ok(restored.commandHistory.undoStack.at(-2) instanceof PointerGrip);assert.ok(restored.commandHistory.undoStack.at(-1) instanceof IndexedGrip);await s.submitUndo();assert.equal(s.getEntity(id).geometry.end.x,20);await s.submitUndo();assert.equal(s.getEntity(id).geometry.end.x,10);}finally{s.clear();}});
const lifecycle={
 draft(s){const c=new CadDraftController({cadSession:s});c.activateTool('line');c.handlePointClick(pt(0,0));return {c,submit:()=>c.handlePointClick(pt(10,0)),retire:()=>{c.deactivateTool();c.activateTool('circle');c.handlePointClick(pt(50,50));},assertRetired:()=>{assert.equal(c.activeTool,'circle');assert.deepEqual(c.anchorPoint,pt(50,50));},check:()=>assert.deepEqual(s.document.entities.at(-1).geometry.end,pt(10,0))};},
 transform(s){const id=addLine(s,pt(0,0),pt(10,0)),c=new CadTransformController({cadSession:s});s.selectionManager.select([id]);c.activateTool('MOVE');c.processAction(null,pt(0,0));return {c,submit:()=>c.processAction(null,pt(5,0)),retire:()=>{c.cancelTool();c.activateTool('COPY');},assertRetired:()=>{assert.equal(c.activeTool,'COPY');assert.equal(c.step,1);},check:()=>assert.deepEqual(s.getEntity(id).geometry.start,pt(5,0))};},
 insertion(s){const c=new CadInsertController({cadSession:s});c.activateTool('VALVE');return {c,submit:()=>c.insertComponent('VALVE',pt(100,0),90),retire:()=>{c.deactivateTool();c.activateTool('TEE');},assertRetired:()=>{assert.equal(c.activeComponent,'TEE');assert.equal(s.selectionManager.count,0);},check:()=>{assert.equal(s.document.entities.at(-1).type,'INSERT');assert.equal(s.document.entities.at(-1).geometry.rotation,90);}};}
};
for(const [family,setup] of Object.entries(lifecycle))for(const mode of ['tool-switch','source-replace','duplicate','worker-exit'])test('lifecycle '+family+' '+mode,async()=>{
 let killed=false;const factory=mode==='worker-exit'?()=>{const w=worker();w.on('message',message=>{if(!killed&&message.type==='OPEN_RESPONSE'){killed=true;void w.terminate();}});return w;}:worker;
 const s=open(true,factory),notices=[];s.subscribe(e=>{if(e.reason==='worker-warning')notices.push(e.warning);});
 try{const {submit,retire,assertRetired,check}=setup(s),basis=s.document.revision,old=s.document;const pending=submit();assert.equal(typeof pending.then,'function');
  if(mode==='tool-switch'){retire();await pending;assertRetired();assert.equal(s.document.revision,basis+1);check();}
  else if(mode==='source-replace'){s.createBlankDocument('replacement.dxf');await pending;assert.notEqual(s.document,old);assert.equal(s.sourceName,'replacement.dxf');assert.equal(s.document.revision,0);assert.equal(s.document.entities.length,0);}
  else if(mode==='duplicate'){assert.equal(submit(),null);await pending;assert.equal(s.document.revision,basis+1);check();}
  else {await pending;assert.ok(killed);assert.ok(notices.length);assert.equal(s.document.revision,basis+1);check();}
 }finally{s.clear();}
});
test('modify and utility controllers use acknowledged commands, not retired entity objects',()=>pair('modify/utility',s=>{const id=addLine(s,pt(0,0),pt(10,0));const styled=new DxfEntity({type:'LINE',layerId:'0',geometry:{start:pt(0,50),end:pt(10,50)},style:{colorMode:'INDEX',colorIndex:1}});s.executeCommand(new AddEntityCommand(styled));return {id,styledId:styled.id,m:new CadModifyController({cadSession:s}),u:new CadUtilityToolsController({cadSession:s})};},[
 async(s,{id,m})=>{m.activateTool('OFFSET',{distance:5});await m.processAction(s.getEntity(id),pt(5,0));await m.processAction(null,pt(5,10));},
 (s,{u,id})=>{s.selectionManager.select([id]);u.activateTool('ARRAY');return u.executeArray({mode:'RECT',rows:2,cols:2,rowSpacing:20,colSpacing:20});},
 async(s,{u,id,styledId})=>{u.activateTool('MATCHPROP');await u.processAction(s.getEntity(styledId),pt(0,50));return u.processAction(s.getEntity(id),pt(0,0));},
 (s,{m})=>{s.selectionManager.select([s.document.entities.at(-1).id]);return m.deleteSelection();}],s=>assert.ok(s.document.entities.length>=3)));
