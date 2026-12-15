import test from 'node:test';
import assert from 'node:assert/strict';
import {Worker} from 'node:worker_threads';
import {CadDocumentSession} from '../../../js/ui/cad/cad-document-session.js';
import {DxfDocumentWriter as W} from '../../../formats/dxf/writer/dxf-document-writer.js';
import {DxfDocumentParser as P} from '../../../formats/dxf/parser/dxf-document-parser.js';
import {MoveEntitiesCommand,DeleteEntitiesCommand,CopyEntitiesCommand} from '../../../core/commands/cad/index.js';
import {captureRecoveryRecord,restoreRecoveryAuthority} from '../../../runtime/cad/native-recovery-journal.js';
import {executeMacroAsync,executeMacro} from '../../../macro/macro-engine.js';
const fixture=(n=3)=>[0,'SECTION',2,'HEADER',9,'$ACADVER',1,'AC1015',0,'ENDSEC',0,'SECTION',2,'ENTITIES',...Array.from({length:n},(_,i)=>[0,'LINE',5,(32+i).toString(16),8,'0',10,i*10,20,0,30,0,11,i*10+5,21,0,31,0]).flat(),0,'ENDSEC',0,'EOF',''].join('\n');
const worker=()=>new Worker(new URL('./real-worker-entry.mjs',import.meta.url),{workerData:'document'});
const make=()=>new CadDocumentSession({transactionWorkerFactory:worker});
const bytes=s=>W.writeBytes(s.document);
const move=s=>new MoveEntitiesCommand([s.document.entities[0].id],7,3,2);
for(const format of ['ascii','binary'])for(const mode of ['dirty','saved','undone'])test('CF1 exact recovery '+format+' '+mode,async()=>{
 const a=make(),b=make();try{const raw=format==='binary'?W.writeAsFormat(P.parse(fixture()),'binary'):new TextEncoder().encode(fixture());a.loadDxf(raw,'recovery.dxf');const original=bytes(a);
  await a.submitCommand(move(a));const edited=bytes(a);if(mode==='saved')a.saveDxf();if(mode==='undone')await a.submitUndo();
  a.selectionManager.select([a.document.entities[0].id]);const record=structuredClone(captureRecoveryRecord(a,'lineage'));assert.equal(record.mode,'checkpoint');await b.restoreRecovery(record);assert.deepEqual(bytes(a),bytes(b));assert.equal(a.document.revision,b.document.revision);assert.equal(a.document.id,b.document.id);assert.equal(a.isDirty(),b.isDirty());assert.equal(b.commandHistory.undoCount,a.commandHistory.undoCount);assert.deepEqual(b.selectionManager.getIds(),a.selectionManager.getIds());
  if(mode==='undone'){await b.submitRedo();assert.deepEqual(bytes(b),edited);}else{await b.submitUndo();assert.deepEqual(bytes(b),original);}
 }finally{a.clear();b.clear();}
});
test('CF2 stale recovery cannot replace current document',async()=>{const a=make(),b=make();try{a.loadDxf(fixture());b.loadDxf(fixture(7));await a.submitCommand(move(a));const record=captureRecoveryRecord(a,'a'),old=b.document;await assert.rejects(b.restoreRecovery(record,{isCurrent:()=>false}));assert.equal(b.document,old);assert.equal(b.document.entities.length,7);}finally{a.clear();b.clear();}});
test('CF3 corrupt checkpoint identity refused without touching active source',async()=>{const a=make();try{a.loadDxf(fixture());await a.submitCommand(move(a));const row=captureRecoveryRecord(a,'a'),old=a.document;row.revision++;assert.throws(()=>restoreRecoveryAuthority(row),/identity/);await assert.rejects(a.restoreRecovery(row),/identity/);assert.equal(a.document,old);}finally{a.clear();}});
test('CF4 committed recovery is independent of later edits',async()=>{const a=make(),b=make();try{a.loadDxf(fixture());await a.submitCommand(move(a));const row=structuredClone(captureRecoveryRecord(a,'a')),before=bytes(a);await a.submitCommand(new CopyEntitiesCommand([a.document.entities[0].id],20,0,0));await b.restoreRecovery(row);assert.deepEqual(bytes(b),before);assert.equal(b.document.entities.length,3);assert.equal(b.document.revision,1);}finally{a.clear();b.clear();}});
test('CF5 live macro creation and move/delete use acknowledged worker records and ordered history',async()=>{const a=make();try{a.loadDxf(fixture());const ctx={cadSession:a,lastPoint:{x:0,y:0,z:0},lastEntities:[]},events=[];a.subscribe(e=>{if(e.reason==='execute')events.push(e.execution);});const made=await executeMacroAsync('LINE 100,100,0 120,100,0',ctx);assert.equal(made.cadEntities.length,1);const id=made.cadEntities[0].id;assert.equal(a.getEntity(id).geometry.end.x,120);await executeMacroAsync('MOVE '+id+' 7,3,2',ctx);assert.equal(a.getEntity(id).geometry.start.x,107);await executeMacroAsync('DELETE '+id,ctx);assert.equal(a.getEntity(id)?.state?.deleted??true,true);await executeMacroAsync('UNDO',ctx);assert.equal(a.getEntity(id).geometry.start.x,107);assert.deepEqual(events,['worker-lease','worker-lease','worker-lease']);}finally{a.clear();}});
test('GF1 legacy synchronous macro entry point remains synchronous',()=>{const a=make();try{a.loadDxf(fixture());const out=executeMacro('LINE 100,100,0 120,100,0',{cadSession:a,lastPoint:{x:0,y:0,z:0},lastEntities:[]});assert.equal(out.cadEntities.length,1);assert.equal(typeof out.then,'undefined');assert.equal(a.document.entities.length,4);}finally{a.clear();}});
test('GF2 recovery branch history and original bytes are not shared',async()=>{const a=make(),b=make();try{a.loadDxf(fixture());await a.submitCommand(move(a));const row=captureRecoveryRecord(a,'a');await b.restoreRecovery(structuredClone(row));await b.submitCommand(new DeleteEntitiesCommand([b.document.entities[1].id]));assert.equal(a.commandHistory.undoCount,1);assert.equal(b.commandHistory.undoCount,2);assert.notDeepEqual(bytes(a),bytes(b));}finally{a.clear();b.clear();}});
