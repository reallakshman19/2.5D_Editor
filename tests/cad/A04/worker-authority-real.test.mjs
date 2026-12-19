import test from 'node:test';
import assert from 'node:assert/strict';
import {Worker} from 'node:worker_threads';
import {createHash} from 'node:crypto';
import {CadDocumentSession} from '../../../js/ui/cad/cad-document-session.js';
import {DxfDocumentParser} from '../../../formats/dxf/parser/dxf-document-parser.js';
import {DxfDocumentWriter} from '../../../formats/dxf/writer/dxf-document-writer.js';
import {prepareSourceInWorker} from '../../../runtime/cad/source-preparation-client.js';
import {DocumentSessionClient,WorkerSessionTransport,createRequestEnvelope,EnvelopeType} from '../../../runtime/cad/index.js';
import {MoveEntitiesCommand} from '../../../core/commands/cad/index.js';
const worker=kind=>new Worker(new URL('./real-worker-entry.mjs',import.meta.url),{workerData:kind});
const make=(n=5)=>[0,'SECTION',2,'HEADER',9,'$ACADVER',1,'AC1021',0,'ENDSEC',0,'SECTION',2,'ENTITIES',...Array.from({length:n},(_,i)=>[0,'LINE',5,(100+i).toString(16),8,'0',10,i*10,20,0,30,0,11,i*10+5,21,0,31,0]).flat(),0,'ENDSEC',0,'EOF',''].join('\r\n');
const hash=b=>createHash('sha256').update(b).digest('hex');
const options={workerFactory:()=>worker('source')};
const client=()=>new DocumentSessionClient({transport:new WorkerSessionTransport(worker('document'))});
test('CF1 real acquisition worker preserves source bytes, source spans, selection and exact geometry',async()=>{
 const source=new TextEncoder().encode(make(20)),a=new CadDocumentSession(),b=new CadDocumentSession();a.loadDxf(source);await b.loadDxfAsync(source,'worker.dxf',{sourceWorkerFactory:options.workerFactory});try{assert.deepEqual(a.document.entities.map(e=>[e.handle,e.geometry,e.source.span]),b.document.entities.map(e=>[e.handle,e.geometry,e.source.span]));assert.equal(b.spatialIndex.size,20);assert.equal(hash(b.saveDxf().bytes),hash(source));assert.equal(b.document,b.authority.document);assert.equal(b.commandHistory,b.authority.commandHistory);}finally{a.clear();b.clear();}
});
test('CF2 prepared bytes cannot be bound to another original; binary roundtrip preserves tags',async()=>{
 const source=make(),d=DxfDocumentParser.parse(source),binary=DxfDocumentWriter.writeAsFormat(d,'binary');for(const input of [source,binary]){const packet=await prepareSourceInWorker(input,options);const prepared=DxfDocumentParser.parse(input,{preparedSource:packet});assert.equal(hash(DxfDocumentWriter.writeBytes(prepared)),hash(typeof input==='string'?new TextEncoder().encode(input):input));assert.equal(prepared.entities.length,5);const changed=packet.bytes.slice();changed[changed.length-1]^=1;assert.throws(()=>DxfDocumentParser.parse(changed,{preparedSource:packet}),/bytes differ/);}
});
test('CF3 actual acquisition cancellation preserves active document, no late publication',async()=>{
 const s=new CadDocumentSession();s.loadDxf(make(1));const old=s.document;const pending=s.loadDxfAsync(make(2000),'cancel.dxf',{sourceWorkerFactory:options.workerFactory});s.cancelPendingLoad();await assert.rejects(pending,{code:'CAD_LOAD_SUPERSEDED'});assert.equal(s.document,old);s.clear();
});
test('CF4 real worker authority executes 50 transactions, 100 undo/redo and 20 stale writes',async()=>{
 const c=client();try{const source=make(),summary=await c.openDocument({source}),id=(await c.query('ENTITIES')).entities[0].id;for(let i=0;i<50;i++){const r=await c.submitCommand(new MoveEntitiesCommand([id],0,1,2),{transactionId:'move-'+i});assert.equal(r.sourceRevision,i+1);}let e=(await c.query('ENTITIES',{ids:[id]})).entities[0];assert.deepEqual(e.geometry.start,{x:0,y:50,z:100});for(let i=0;i<20;i++){const request=createRequestEnvelope({type:EnvelopeType.COMMAND_REQUEST,documentId:summary.documentId,baseRevision:i,payload:{command:new MoveEntitiesCommand([id],1,0,0),transactionId:'stale-'+i}});await assert.rejects(c._sendRequest(request),{code:'STALE_REVISION'});}for(let i=0;i<50;i++)await c.submitUndo();assert.equal(hash((await c.submitSave()).bytes),hash(new TextEncoder().encode(source)));for(let i=0;i<50;i++)await c.submitRedo();assert.equal(c.currentRevision,150);e=(await c.query('ENTITIES',{ids:[id]})).entities[0];assert.deepEqual(e.geometry.start,{x:0,y:50,z:100});const out=DxfDocumentParser.parse((await c.submitSave()).bytes);assert.deepEqual(out.entities[0].geometry.start,e.geometry.start);}finally{c.dispose();}
});
test('CF5 worker failure invalidates client and never silently creates another writable model',async()=>{const c=client();try{await c.openDocument({source:make()});await c.transport.worker.terminate();assert.equal(c.isReady,false);await assert.rejects(c.query('SUMMARY'),{code:'EXECUTION_FAILED'});assert.equal(c.pendingRequests.size,0);}finally{c.dispose();}});
test('GF1 malformed source diagnostics match direct preparation',async()=>{const source=make()+'0\n';const packet=await prepareSourceInWorker(source,options);const a=DxfDocumentParser.parse(source),b=DxfDocumentParser.parse(source,{preparedSource:packet});assert.deepEqual(a.diagnostics,b.diagnostics);assert.equal(a.readOnly,b.readOnly);});
test('GF2 worker startup failure explicitly falls back to same cooperative source',async()=>{const s=new CadDocumentSession(),phases=[];await s.loadDxfAsync(make(),'fallback.dxf',{sourceWorkerFactory:()=>{throw Error('unavailable');},onProgress:p=>phases.push(p)});assert.ok(phases.some(p=>p.warning==='unavailable'));assert.equal(s.document.entities.length,5);assert.equal(hash(s.saveDxf().bytes),hash(new TextEncoder().encode(make())));s.clear();});
test('stable DWG projection copies once for worker transfer and survives worker fallback', async () => {
  const projection = new TextEncoder().encode(make()).buffer;
  const expected = hash(new Uint8Array(projection));
  let copies = 0;
  projection.slice = function (start) {
    copies++;
    return ArrayBuffer.prototype.slice.call(this, start);
  };
  const session = new CadDocumentSession();
  try {
    await session.loadDxfAsync(projection, 'drawing.dwg', { stableSource: true, sourceWorkerFactory: options.workerFactory });
    assert.equal(copies, 1);
    assert.equal(hash(session.saveDxf().bytes), expected);
    await session.loadDxfAsync(projection, 'fallback.dwg', {
      stableSource: true, sourceWorkerFactory: () => { throw Error('unavailable'); },
    });
    assert.equal(copies, 1);
    assert.equal(hash(session.saveDxf().bytes), expected);
    assert.equal(hash(new Uint8Array(projection)), expected);
  } finally {
    session.clear();
  }
});
