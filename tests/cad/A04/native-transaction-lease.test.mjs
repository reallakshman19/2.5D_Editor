import test from 'node:test';
import assert from 'node:assert/strict';
import {Worker} from 'node:worker_threads';
import {CadDocumentSession} from '../../../js/ui/cad/cad-document-session.js';
import {DxfDocumentParser as P} from '../../../formats/dxf/parser/dxf-document-parser.js';
import {DxfDocumentWriter as W} from '../../../formats/dxf/writer/dxf-document-writer.js';
import {MoveEntitiesCommand,EditGeometryCommand,ChangePropertiesCommand,EditTextCommand,EditInsertAttributesCommand,DeleteEntitiesCommand} from '../../../core/commands/cad/index.js';
import {captureNativeCheckpoint,restoreNativeCheckpoint} from '../../../runtime/cad/native-authority-checkpoint.js';
import {nativeSourceWitness} from '../../native-source-witness.mjs';
import {GripEditCommand} from '../../../core/grips/grip-edit-command.js';
import {captureRecoveryRecord,prepareDurableRecoveryRecord,restoreRecoveryAuthority} from '../../../runtime/cad/native-recovery-journal.js';
const worker=()=>new Worker(new URL('./real-worker-entry.mjs',import.meta.url),{workerData:'document'});
const make=(n=8)=>[0,'SECTION',2,'HEADER',9,'$ACADVER',1,'AC1015',9,'$HANDSEED',5,'FF',0,'ENDSEC',0,'SECTION',2,'BLOCKS',0,'BLOCK',5,'10',8,'0',2,'B',70,2,10,10,20,20,30,0,0,'ATTDEF',5,'11',8,'0',10,12,20,23,30,0,40,2,1,'DEFAULT',3,'Tag prompt',2,'TAG',70,0,0,'ENDBLK',5,'12',8,'0',0,'ENDSEC',0,'SECTION',2,'ENTITIES',...Array.from({length:n},(_,i)=>[0,'LINE',5,(32+i).toString(16),8,'0',10,i*10,20,0,30,0,11,i*10+5,21,0,31,0]).flat(),0,'TEXT',5,'80',8,'0',10,4,20,5,30,0,40,2,1,'ORIGINAL',0,'INSERT',5,'A1',8,'0',2,'B',10,100,20,200,30,0,41,2,42,3,43,1,50,90,0,'INSERT',5,'B1',8,'0',2,'B',10,400,20,500,30,0,0,'ENDSEC',0,'EOF',''].join('\r\n');
const session=factory=>new CadDocumentSession({transactionWorkerFactory:factory});
const entity=(s,h)=>s.document.entities.find(e=>e.handle===h);
const bytes=s=>W.writeBytes(s.document);
const geom=s=>s.document.entities.map(e=>({handle:e.handle,type:e.type,geometry:e.geometry,attrs:e.attributes?.attribs?.map(a=>[a.handle,a.ownerHandle,a.attributes.text]),text:e.attributes?.text,color:e.style.colorIndex}));
const move=(s,x)=>new MoveEntitiesCommand([entity(s,'20').id],x,0,0);
const close=(...ss)=>ss.forEach(s=>s.clear());
const grip=(s,x)=>{const e=entity(s,'20');return new GripEditCommand({entityId:e.id,grip:{entityId:e.id,role:'START',point:e.geometry.start},newPosition:{...e.geometry.start,x}});};

test('LINE grip checkpoints preserve native aliases, exact history, and subsequent full publication',async()=>{
  const a=session(worker),b=session(()=>null);
  a.loadDxf(make());b.loadDxf(make());
  try{
    a.executeCommand(move(a,1));b.executeCommand(move(b,1));
    const document=a.document,line=entity(a,'20'),sourceToken=line.source.rawTags[0];
    const priorCommand=a.commandHistory.undoStack.at(-1);
    for(const x of [2,3]){
      const edit=await a.submitCommand(grip(a,x));b.executeCommand(grip(b,x));
      assert.equal(edit.checkpointPublication,'line-grip');
      assert.equal(edit.publication,'patch');
      assert.ok(edit.transferredNodes<edit.checkpointNodes);
      assert.equal(a.document,document);
      assert.equal(a.getEntity(line.id),line);
      assert.equal(a.document.modelSpace[0],line);
      assert.equal(line.source.rawTags[0],sourceToken);
      assert.equal(a.commandHistory._states.get(priorCommand).plan.images[0][0],line);
      assert.deepEqual(edit.renderModel.primitivesByEntityId.get(line.id)[0].start,line.geometry.start);
      assert.equal(a.spatialIndex.itemMap.get(line.id).entity,line);
      assert.deepEqual(bytes(a),bytes(b));
      assert.equal(a.authority.query('RENDER_PATCH',{fromRevision:0}).full,true);
    }
    const recovery=await prepareDurableRecoveryRecord(captureRecoveryRecord(a,'line-grip'));
    assert.equal(recovery.gripCheckpoints.length,2);
    const restored=restoreRecoveryAuthority(structuredClone(recovery));
    try{
      assert.deepEqual(W.writeBytes(restored.document),bytes(a));
      restored.undo(restored.sourceRevision);
      assert.equal(restored.document.getEntity(line.id).geometry.start.x,2);
      restored.redo(restored.sourceRevision);
      assert.deepEqual(W.writeBytes(restored.document),bytes(a));
      const damaged=structuredClone(recovery);
      damaged.gripCheckpoints[1].base.revision++;
      assert.throws(()=>restoreRecoveryAuthority(damaged),/Stale LINE grip checkpoint/);
    }finally{restored.close();}

    const full=await a.submitCommand(new EditTextCommand(entity(a,'80').id,{text:'FULL'}));
    b.executeCommand(new EditTextCommand(entity(b,'80').id,{text:'FULL'}));
    assert.notEqual(full.checkpointPublication,'line-grip');
    assert.deepEqual(bytes(a),bytes(b));
    await a.submitUndo();b.undo();
    a.undo();b.undo();
    assert.deepEqual(bytes(a),bytes(b));
    a.redo();b.redo();
    assert.deepEqual(bytes(a),bytes(b));
    await a.submitCommand(grip(a,7));b.executeCommand(grip(b,7));
    assert.deepEqual(bytes(a),bytes(b));
  }finally{close(a,b);}
});

test('Replacing the document while a LINE grip checkpoint arrives leaves the original revision intact',async()=>{
  let replace=false;
  const a=session(()=>{
    const w=worker();
    w.on('message',message=>{if(replace&&message.data?.kind==='line-grip/v1'){replace=false;a.loadDxf(make(3));}});
    return w;
  });
  a.loadDxf(make());
  try{
    await a.submitCommand(move(a,1));
    const previous=a.document,line=entity(a,'20');
    replace=true;
    await assert.rejects(a.submitCommand(grip(a,8)),{code:'CAD_TRANSACTION_SUPERSEDED'});
    assert.equal(line.geometry.start.x,1);
    assert.equal(previous.revision,1);
    assert.equal(a.document.revision,0);
    assert.equal(a.document.entities.length,6);
  }finally{a.clear();}
});

test('CF1 30 actual worker edits, 10 writer/reopen comparisons, one worker and sparse publication',async()=>{
 let spawned=0;const a=session(()=>{spawned++;return worker();}),b=session(()=>null);a.loadDxf(make());b.loadDxf(make());let edits=0,reopens=0,patches=0;
 try{for(let i=0;i<5;i++){
  const commands=s=>[()=>move(s,1),()=>new EditGeometryCommand(entity(s,'21').id,{end:{x:20+i,y:10+i,z:2+i}}),()=>new ChangePropertiesCommand([entity(s,'20').id],{colorMode:'INDEX',colorIndex:i+1}),()=>new EditTextCommand(entity(s,'80').id,{text:'NOTE-'+i}),()=>new EditInsertAttributesCommand(entity(s,'A1').id,{TAG:'VALVE-'+i}),()=>new DeleteEntitiesCommand([entity(s,(34+i).toString(16).toUpperCase()).id])];
  const aa=commands(a),bb=commands(b);for(let j=0;j<aa.length;j++){
   const prior=a.document.revision,r=await a.submitCommand(aa[j]());b.executeCommand(bb[j]());edits++;assert.equal(r.execution,'worker-lease');assert.equal(a.document.revision,prior+1);assert.equal(a.commandHistory.undoCount,edits);assert.equal(a.authority.document,a.document);assert.equal(a.authority.commandHistory,a.commandHistory);assert.deepEqual(bytes(a),bytes(b));assert.deepEqual(geom(a),geom(b));assert.equal(a.renderModel.sourceDocument.revision,a.document.revision);assert.equal(a.spatialIndex.document,a.document);if(r.publication==='patch'){patches++;assert.ok(r.changedCount<r.renderModel.primitives.length);}
   if(edits%3===0){const saved=a.saveDxf().bytes,q=P.parse(saved);assert.deepEqual(W.writeBytes(q),saved);assert.deepEqual(q.entities.map(e=>[e.handle,e.type,e.geometry]),a.document.entities.map(e=>[e.handle,e.type,e.geometry]));reopens++;}
  }
 }
 assert.equal(edits,30);assert.equal(reopens,10);assert.equal(spawned,1);assert.ok(patches>0);assert.equal(entity(a,'20').geometry.start.x,5);assert.equal(entity(a,'A1').attributes.attribs[0].attributes.text,'VALVE-4');assert.equal(entity(a,'B1').attributes.attribs.length,0);assert.equal(a.document.getBlock('B').entities[0].attributes.text,'DEFAULT');
 console.log('P2_LEASE_EDITS '+JSON.stringify({edits,reopens,patches,spawned,revision:a.document.revision}));
 }finally{close(a,b);}
});
test('CF2 exact checkpoint retains aliases, original raw bytes, history and worker/local undo/redo handoff',{timeout:30000},async()=>{
 const a=session(worker);a.transactionLease.openStallMs=()=>0;a.loadDxf(make());try{const initial=bytes(a);a.executeCommand(move(a,3));const direct=bytes(a);const first=await a.submitCommand(new EditInsertAttributesCommand(entity(a,'A1').id,{TAG:'EDITED'}));assert.equal(first.execution,'worker-lease');const final=bytes(a),attr=entity(a,'A1').attributes.attribs[0],handle=attr.handle;
  const cp=captureNativeCheckpoint(a.authority),restored=restoreNativeCheckpoint(structuredClone(cp));assert.equal(restored.document.entityIndex,restored.document.entitiesById);assert.equal(restored.document.modelSpace[0],restored.document.entities[0]);assert.equal(restored.document.entityIndex.get(restored.document.entities[0].id),restored.document.entities[0]);assert.deepEqual(W.writeBytes(restored.document),final);assert.deepEqual(restored.document.originalBytes,new TextEncoder().encode(make()));
  assert.equal((await a.submitUndo()).execution,'worker-lease');assert.deepEqual(bytes(a),direct);a.undo();assert.equal(a.transactionLease.ownsSource,false);assert.deepEqual(bytes(a),initial);a.redo();assert.deepEqual(bytes(a),direct);assert.equal((await a.submitRedo()).execution,'worker-lease');assert.deepEqual(bytes(a),final);assert.equal(entity(a,'A1').attributes.attribs[0].handle,handle);assert.equal(a.commandHistory.undoCount,2);
 }finally{a.clear();}
});
for(const phase of ['OPEN_RESPONSE','COMMAND_RESPONSE'])for(let i=1;i<=3;i++)test('CF3 actual worker termination before complete acknowledgement '+phase+' '+i,async()=>{
 let killed=false;const a=session(()=>{const w=worker();w.on('message',message=>{if(!killed&&message.type===phase){killed=true;void w.terminate();}});return w;});a.loadDxf(make());const warnings=[];a.subscribe(e=>{if(e.reason==='worker-warning')warnings.push(e.warning);});try{const r=await a.submitCommand(move(a,i));assert.ok(killed);assert.equal(a.document.revision,1);assert.equal(entity(a,'20').geometry.start.x,i);assert.equal(a.commandHistory.undoCount,1);assert.notEqual(r.execution,'worker-lease');assert.ok(warnings.length);assert.equal(a.transactionLease.ownsSource,false);}finally{a.clear();}
});
for(let i=1;i<=3;i++)test('CF4 acknowledged history survives actual worker exit '+i,async()=>{
 let spawned=0;const a=session(()=>{spawned++;return worker();});a.loadDxf(make());try{await a.submitCommand(move(a,i));const saved=bytes(a);await a.transactionLease.owner.client.transport.worker.terminate();assert.equal(a.transactionLease.ownsSource,false);assert.deepEqual(bytes(a),saved);const r=await a.submitCommand(move(a,2));assert.equal(r.execution,'worker-lease');assert.equal(spawned,2);assert.equal(entity(a,'20').geometry.start.x,i+2);assert.equal(a.commandHistory.undoCount,2);assert.equal(a.document.revision,2);await a.submitUndo();assert.deepEqual(bytes(a),saved);}finally{a.clear();}
});
for(const mode of ['replace','legacy','clear'])test('CF5 superseding '+mode+' retires actual worker, cannot publish old state',async()=>{
 let fired=false;let a;a=session(()=>{const w=worker();w.on('message',message=>{if(!fired&&message.type==='OPEN_RESPONSE'){fired=true;if(mode==='replace')a.loadDxf(make(3),'replacement.dxf');else if(mode==='legacy')a.executeCommand(move(a,8));else a.clear();}});return w;});a.loadDxf(make());try{await assert.rejects(a.submitCommand(move(a,2)),{code:'CAD_TRANSACTION_SUPERSEDED'});assert.ok(fired);assert.equal(a.transactionLease.ownsSource,false);if(mode==='replace'){assert.equal(a.sourceName,'replacement.dxf');assert.equal(a.document.revision,0);assert.equal(a.document.entities.length,6);}else if(mode==='legacy'){assert.equal(entity(a,'20').geometry.start.x,8);assert.equal(a.commandHistory.undoCount,1);}else assert.equal(a.document,null);}finally{a.clear();}
});
test('GF1 stale and repeated transaction IDs cannot alter acknowledged state',async()=>{
 const a=session(worker);a.loadDxf(make());try{const context={documentId:a.document.id,baseRevision:0},first=move(a,2);first.transactionId='TX-1';await a.submitCommand(first,context);const second=move(a,3);second.transactionId='TX-2';await a.submitCommand(second);const before=await nativeSourceWitness(a);await assert.rejects(a.submitCommand(move(a,4),context),{code:'STALE_REVISION'});const replay=move(a,2);replay.transactionId='TX-1';assert.equal((await a.submitCommand(replay)).publication,'unchanged');assert.deepEqual(await nativeSourceWitness(a),before);const conflicting=move(a,9);conflicting.transactionId='TX-1';await assert.rejects(a.submitCommand(conflicting),{code:'TRANSACTION_CONFLICT'});assert.deepEqual(await nativeSourceWitness(a),before);assert.equal(a.transactionLease.ownsSource,false);}finally{a.clear();}
});
test('GF2 binary source and no-edit checkpoint bytes survive actual worker undo',async()=>{
 const raw=W.writeAsFormat(P.parse(make()),'binary'),a=session(worker);a.loadDxf(raw);try{await a.submitCommand(move(a,7));await a.submitUndo();assert.deepEqual(bytes(a),raw);assert.deepEqual(a.document.originalBytes,raw);assert.equal(a.document.source.format,'binary');}finally{a.clear();}
});
