import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readAsim1835Fixture} from './three-edit-asim-source.mjs';
import {readStagedSjson} from '../formats/sjson/staged-sjson-import.js';
import {createRouteEngine} from '../editor/route-engine.js';
test('B01 actual ASIM-1835 pinned bytes, inventory, editable authority and non-mutating projection',()=>{
 const {bytes,parsed,receipt}=readAsim1835Fixture(),raw=JSON.stringify(parsed),e=createRouteEngine();
 try{
 const out=readStagedSjson(parsed,'ASIM-1835');assert.ok(out.project?.model);
 e.replaceProject(out.project,{takeUxmlSourceOwnership:true});
 const m=e.getState().model,inventory=m.uxmlSource.graph.document.sjsonInventory;
 assert.equal(inventory.rows.length,4884);assert.equal(inventory.branches.length,276);
 assert.equal(new Set(inventory.rows.map(r=>r.id)).size,4884);
 const visible=e.getDerivedComponents();assert.ok(visible.length>0);
 assert.equal(e.getState().model,m);assert.equal(JSON.stringify(parsed),raw);
 assert.equal(createHash('sha256').update(bytes).digest('hex'),receipt.sha256);
 console.log('B01_AUTHORITY '+JSON.stringify({routes:m.routes.length,components:visible.length,diagnostics:inventory.diagnostics}));
 }finally{e.dispose();}
});

// Use real source occurrences, not manufactured fitting records. Each operation
// runs through the same capture/prepare/merge authority as the shared editor.
import {captureNetworkTransaction,prepareNetworkTransaction,mergeNetworkTransaction} from '../core/engineering/network-transaction.js';
const families=[['GASKET'],['ELBOW','BEND'],['OLET','WELDOLET','SOCKOLET','THREADOLET'],['INSTRUMENT'],['VALVE'],['FLANGE','FBLI'],['TEE','EQUAL-TEE','REDUCING-TEE']];
test('B01 seven actual inline fitting families: explicit open ends, source custody, exact history',()=>{
 const {parsed}=readAsim1835Fixture(),e=createRouteEngine();
 try{
  e.replaceProject(readStagedSjson(parsed,'ASIM-1835').project,{takeUxmlSourceOwnership:true});
  const initial=e.getState().model,source=initial.uxmlSource,raw=JSON.stringify(source.graph);
  const chosen=[];
  for(const family of families){
   const owner=initial.components.find(c=>family.includes(c.type)&&Object.values(c.metadata?.portRefs||{}).some(Boolean));
   assert.ok(owner,'Missing source-backed bound family '+family.join('/'));chosen.push(owner.id);
   const state=e.getState(),before=state.model,command={type:'deleteInlineOwner',ownerId:owner.id,disposition:'retain-open-ends'};
   const cap=captureNetworkTransaction(state,command),preview=prepareNetworkTransaction(cap);
   assert.equal(e.getState().model,before);assert.deepEqual(preview.removedComponentIds,[owner.id]);
   assert.throws(()=>prepareNetworkTransaction({...cap,command:{...command,disposition:'heal'}}));
   const removed=new Set(preview.removedRouteIds),changed=new Set(preview.routes.map(r=>r.id));
   for(const r of before.routes.filter(r=>removed.has(r.id)))assert.equal(r.segments.length,0);
   const result=e.executeNetworkSync(command),after=e.getState().model;
   assert.equal(after.components.length,before.components.length-1);assert.ok(!after.components.some(c=>c.id===owner.id));
   assert.deepEqual(after.components,before.components.filter(c=>c.id!==owner.id));
   const surviving=new Map(after.routes.map(r=>[r.id,r])),oldLinks=new Map(before.connections.map(l=>[l.id,l]));
   for(const r of before.routes)if(!removed.has(r.id)&&!changed.has(r.id))assert.equal(surviving.get(r.id),r);
   for(const r of after.routes)if(changed.has(r.id)){const old=before.routes.find(v=>v.id===r.id);for(const n of r.nodes)assert.deepEqual(n,old.nodes.find(v=>v.id===n.id));}
   assert.ok(after.connections.every(l=>oldLinks.get(l.id)===l),'No new link or moved link');
   for(const l of after.connections)for(const ref of [l.a,l.b])assert.ok(surviving.get(ref.routeId)?.nodes.some(n=>n.id===ref.nodeId),'Dangling connection '+l.id);
   assert.equal(after.uxmlSource.graph.document.sjsonInventory,source.graph.document.sjsonInventory);
   const receipt=after.uxmlSource.graph.document.sourceEditReceipts.at(-1);assert.equal(receipt.liveId,owner.id);assert.equal(receipt.disposition,'retain-open-ends');
   assert.throws(()=>mergeNetworkTransaction(e.getState(),cap,preview),'Stale deletion must fail');
   assert.equal(e.undo(),true);assert.deepEqual(e.getState().model,before);
   assert.equal(e.redo(),true);assert.deepEqual(e.getState().model,after);
   assert.equal(e.undo(),true);assert.deepEqual(e.getState().model,before);
   console.log('B01_INLINE_OWNER '+JSON.stringify({family:owner.type,id:owner.id,removedRoutes:result.removedRouteIds.length,exposedTerminals:result.exposedTerminals.length,connectionsRemoved:before.connections.length-after.connections.length}));
  }
  assert.equal(new Set(chosen).size,7);assert.equal(JSON.stringify(source.graph),raw);
 }finally{e.dispose();}
});

import {engineeringModifyIntent} from '../js/ui/shared-palette-intents.js';
test('R03 actual ASIM-1835 palette routes seven physical owners to scope delete, not guide transform',()=>{
 const {parsed}=readAsim1835Fixture(),e=createRouteEngine();try{
 e.replaceProject(readStagedSjson(parsed,'ASIM-1835').project,{takeUxmlSourceOwnership:true});const m=e.getState().model,visible=new Map(e.getDerivedComponents().map(c=>[c.id,c]));
 for(const family of families){const owner=m.components.find(c=>family.includes(c.type)&&Object.values(c.metadata?.portRefs||{}).some(Boolean));assert.ok(owner);const c=visible.get(owner.id);assert.ok(c);assert.deepEqual(engineeringModifyIntent('DELETE',m,c),{kind:'shared',operation:'delete'});assert.notEqual(engineeringModifyIntent('SCALE',m,c).kind,'shared');}
 const pipe=[...visible.values()].find(c=>c.type==='PIPE'&&c.attributes?.ROUTE_ID&&c.attributes?.SEGMENT_ID);assert.ok(pipe);for(const [t,op] of [['MOVE','move'],['ROTATE','rotate'],['STRETCH','endpoint'],['COPY','copy'],['DELETE','delete']])assert.deepEqual(engineeringModifyIntent(t,m,pipe),{kind:'shared',operation:op});
 assert.equal(engineeringModifyIntent('BREAK',m,pipe).kind,'break');assert.equal(e.getState().model,m);
 }finally{e.dispose();}
});

import {SelectionManager} from '../core/selection/selection-manager.js';
import {captureGeometrySource,engineeringDraftRevision} from '../editor/catalogue-source-custody.js';
import {createEditTransfer} from '../editor/shared-edit-transfer.js';
import {createCommand,CommandTypes} from '../editor/command-types.js';
import {resolveEngineeringEditOwner} from '../editor/engineering-edit-owner.js';
test('R03 actual ASIM-1835 five revision/owner falsifiers, queued cancellation and history',async()=>{
 const {parsed}=readAsim1835Fixture(),e=createRouteEngine(),s=new SelectionManager();try{
  e.replaceProject(readStagedSjson(parsed,'ASIM-1835').project,{takeUxmlSourceOwnership:true});
  const initial=e.getState().model,visible=e.getDerivedComponents(),pipe=visible.find(c=>c.type==='PIPE'&&c.attributes.ROUTE_ID&&c.attributes.SEGMENT_ID),other=visible.find(c=>c.type==='PIPE'&&c.id!==pipe.id);assert.ok(pipe&&other);
  const ctx=()=>({active:true,engine:e,model:e.getState().model,revision:engineeringDraftRevision(e,s.revision),componentId:s.primaryId,selectionIds:s.getIds()});
  s.set([pipe.id,other.id]);const reorder=captureGeometrySource(ctx);s.set([other.id,pipe.id]);assert.equal(reorder.isCurrent(),false);assert.equal(s.primaryId,pipe.id);
  s.set([pipe.id]);const aba=captureGeometrySource(ctx);s.set([other.id]);s.set([pipe.id]);assert.equal(aba.isCurrent(),false,'A-B-A must invalidate source intent');
  const conflicting={...pipe,metadata:{...pipe.metadata,source:{...pipe.metadata.source,routeId:other.attributes.ROUTE_ID===pipe.attributes.ROUTE_ID?'conflicting-route':other.attributes.ROUTE_ID}}};assert.equal(resolveEngineeringEditOwner(initial,conflicting),null);assert.equal(engineeringModifyIntent('DELETE',initial,conflicting).kind,'unsupported-source');
  const before=captureGeometrySource(ctx),rev=e.getModelRevision(),cmd=createCommand(CommandTypes.GUIDE_CREATE,{id:'revision-witness',guideType:'LINE',points:[{x:731000,y:30000,z:0},{x:732000,y:30000,z:0}]});
  await e.executeAsync(cmd);assert.ok(e.getModelRevision()>rev);await e.undoAsync();assert.deepEqual(e.getState().model,initial);assert.equal(before.isCurrent(),false,'edit-undo cannot resurrect old draft');
  const transfer=createEditTransfer(),live=captureGeometrySource(ctx),d=live.draft({operation:'delete'});transfer.capture('2D',d,ctx());const accepted=transfer.take('3D',e,ctx().model,ctx().componentId,ctx().revision,ctx().selectionIds);assert.equal(accepted.kind,'resume');assert.equal(transfer.take('2D',e,ctx().model,ctx().componentId,ctx().revision,ctx().selectionIds).kind,'empty');
  const stale=captureGeometrySource(ctx);transfer.capture('2D',stale.draft({operation:'delete'}),ctx());s.set([other.id]);s.set([pipe.id]);assert.equal(transfer.take('3D',e,ctx().model,ctx().componentId,ctx().revision,ctx().selectionIds).kind,'stale');
  const owner=initial.components.find(c=>c.type==='GASKET'&&Object.values(c.metadata?.portRefs||{}).some(Boolean));assert.ok(owner);s.set([owner.id]);const custody=captureGeometrySource(ctx),deleteCmd={type:'deleteInlineOwner',ownerId:owner.id,disposition:'retain-open-ends'},preview=await e.previewNetwork(deleteCmd);assert.deepEqual(preview.removedComponentIds,[owner.id]);assert.deepEqual(e.getState().model,initial);
  const pending=e.executeNetwork(deleteCmd,{isCurrent:custody.isCurrent});s.set([pipe.id]);await pending;assert.deepEqual(e.getState().model,initial,'cancelled queued commit cannot mutate source');
  s.set([owner.id]);const final=captureGeometrySource(ctx),result=await e.executeNetwork(deleteCmd,{isCurrent:final.isCurrent});assert.ok(result);assert.equal(e.getState().model.components.length,initial.components.length-1);assert.equal(final.isCurrent(),false);assert.ok(await e.undoAsync());assert.deepEqual(e.getState().model,initial);
  console.log('R03_SOURCE_CUSTODY '+JSON.stringify({orderedSelection:true,selectionABA:true,conflictingSource:true,editUndoABA:true,oneShotTransfer:true,queuedCancel:true,actualGasketApply:true,undo:true}));
 }finally{e.dispose();}
});

test('A42 B01 actual imported advisory supports: exact source station, native roundtrip and delete/undo',async()=>{
 const {resolveAdvisoryHost}=await import('../core/engineering/advisory-support-association.js');
 const {createProject,serializeProject,parseProject}=await import('../core/engineering/project-format.js');
 const {buildEngineeringExportGraph}=await import('../formats/engineering/export-graph.js');
 const {parsed}=readAsim1835Fixture(),e=createRouteEngine();
 try{
  e.replaceProject(readStagedSjson(parsed,'ASIM-1835').project,{takeFreshUxmlModelOwnership:true});
  const initial=e.getState(),model=initial.model,byRoute=new Map(model.routes.map(r=>[r.id,r])),advisory=model.components.filter(c=>c.type==='SUPPORT'&&c.metadata?.advisoryHostRouteId);
  assert.ok(advisory.length>0,'Real source must contain uniquely hosted support');
  for(const c of advisory){
   const r=byRoute.get(c.metadata.advisoryHostRouteId),host=resolveAdvisoryHost(c,r?[r]:[]);
   assert.ok(host,'Unresolved original station '+c.id);
   assert.equal(c.attributes?.ROUTE_ID,undefined);assert.equal(c.metadata?.source?.routeId,undefined);
   assert.equal(host.segment.uxmlSourceId,c.metadata.advisoryHostSourceId);
   assert.ok(Math.abs(host.fraction-c.metadata.advisoryHostFraction)<1e-8);
  }
  const native=parseProject(serializeProject(createProject(initial),{compact:true})).project.model,byId=new Map(native.components.map(c=>[c.id,c]));
  for(const c of advisory)assert.deepEqual(byId.get(c.id),c);
  const graph=buildEngineeringExportGraph({model});for(const c of advisory){const g=graph.components[c.id];assert.ok(g,'Missing source support '+c.id);assert.equal(g.attributes?.ROUTE_ID,undefined);assert.equal(g.attributes?.['ENGINEERING-ATTACHMENT'],undefined);assert.ok(g.anchorIds.some(id=>{const p=graph.anchors[id].point,o=c.geometry.origin;return Math.hypot(p.x-o.x,p.y-o.y,p.z-o.z)<1e-6;}));}
  const c=advisory.find(c=>byRoute.get(c.metadata.advisoryHostRouteId)?.segments.some(s=>s.id===c.metadata.advisoryHostSegmentId));assert.ok(c);
  const command={type:'deletePipeScope',routeId:c.metadata.advisoryHostRouteId,segmentId:c.metadata.advisoryHostSegmentId},preview=await e.previewNetwork(command);
  assert.equal(preview.components.find(v=>v.id===c.id).metadata.advisoryHostStatus,'UNRESOLVED');assert.equal(e.getState().model,model);
  await e.executeNetwork(command);const next=e.getState().model.components.find(v=>v.id===c.id);assert.deepEqual(next.geometry.origin,c.geometry.origin);assert.equal(next.metadata.advisoryHostRouteId,undefined);
  assert.equal(await e.undoAsync(),true);assert.deepEqual(e.getState().model,model);
  console.log('A42_ASIM1835_SUPPORT '+JSON.stringify({checked:advisory.length,nativeReopened:advisory.length,exchangeGraphChecked:advisory.length,deletedHost:c.metadata.advisoryHostSourceId}));
 }finally{e.dispose();}
});

import {engineeringEditCapabilities} from '../editor/engineering-edit-capabilities.js';
test('W02 F9 six distinct real source members per seven fitting families, owner capability and non-mutation',()=>{
 const {parsed}=readAsim1835Fixture(),e=createRouteEngine();try{
  e.replaceProject(readStagedSjson(parsed,'ASIM-1835').project,{takeUxmlSourceOwnership:true});const m=e.getState().model,byId=new Map(e.getDerivedComponents().map(c=>[c.id,c])),rows=[];
  for(const family of families){const selected=m.components.filter(c=>family.includes(c.type)&&Object.values(c.metadata?.portRefs||{}).some(Boolean)).slice(0,6);assert.equal(selected.length,6,'Source family coverage '+family.join('/'));
   for(const owner of selected){const c=byId.get(owner.id);assert.ok(c,'Live source projection '+owner.id);const cap=engineeringEditCapabilities(m,c);assert.equal(cap.owner.kind,'inline');assert.equal(cap.owner.inline,owner);assert.equal(cap.placement,false);assert.equal(cap.profileFields.length,0);assert.equal(cap.equipment,false);assert.equal(engineeringModifyIntent('SCALE',m,c).kind,'unsupported-source');assert.equal(engineeringModifyIntent('DELETE',m,c).operation,'delete');rows.push({id:owner.id,type:owner.type,owner:cap.owner.kind,standalone:cap.placement});}
  }assert.equal(rows.length,42);assert.equal(new Set(rows.map(r=>r.id)).size,42);assert.equal(e.getState().model,m);console.log('W02_F9_SOURCE_OWNERS '+JSON.stringify(rows));
 }finally{e.dispose();}
});
