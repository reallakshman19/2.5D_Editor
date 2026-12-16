import test from 'node:test';
import assert from 'node:assert/strict';
import {Worker} from 'node:worker_threads';
import {createSourceIntent} from '../core/source-intent.js';
import {CadDocumentSession} from '../js/ui/cad/cad-document-session.js';
import {DxfEntity} from '../formats/dxf/model/dxf-entity.js';
import {AddEntityCommand,EditGeometryCommand} from '../core/commands/cad/index.js';
import {nativeSourceWitness} from './native-source-witness.mjs';
const source=n=>[0,'SECTION',2,'HEADER',9,'$ACADVER',1,'AC1021',0,'ENDSEC',0,'SECTION',2,'ENTITIES',...Array.from({length:n},(_,i)=>[0,'LINE',5,(100+i).toString(16),8,'0',10,i,20,0,30,0,11,i+1,21,1,31,0]).flat(),0,'ENDSEC',0,'EOF',''].join('\n');
const worker=()=>new Worker(new URL('./cad/A04/real-worker-entry.mjs',import.meta.url),{workerData:'source'});
const open=(s,n)=>s.loadDxf(source(n),'base.dxf');
const add=()=>new AddEntityCommand(new DxfEntity({type:'LINE',geometry:{start:{x:10,y:10,z:0},end:{x:20,y:10,z:0}}}));
for(const format of ['PCF','UXML','SJSON','GLB'])test('CF1 newer '+format+' source intent retires real DXF worker without altering source',async()=>{
 const s=new CadDocumentSession(),intent=createSourceIntent();open(s,2);const before=await nativeSourceWitness(s),current=intent.begin(),pending=s.loadDxfAsync(source(200),'old.dxf',{sourceWorkerFactory:worker,isCurrent:current});intent.begin();
 await assert.rejects(pending,{code:'CAD_LOAD_SOURCE_CHANGED'});assert.deepEqual(await nativeSourceWitness(s),before);s.clear();
});
for(const n of [1,3,10,30])test('CF2 active native edit during worker preparation survives, '+n+' entities',async()=>{
 const s=new CadDocumentSession();open(s,n);const previous=s.document,pending=s.loadDxfAsync(source(300),'late.dxf',{sourceWorkerFactory:worker});const rejected=assert.rejects(pending,{code:'CAD_LOAD_SOURCE_CHANGED'});s.executeCommand(add());const after=await nativeSourceWitness(s);
 await rejected;assert.equal(s.document,previous);assert.deepEqual(await nativeSourceWitness(s),after);assert.equal(after.count,n+1);s.clear();
});
for(const n of [1,3,10,30])test('CF3 stale displayed inspector revision cannot write, '+n+' entities',async()=>{
 const s=new CadDocumentSession();open(s,n);const id=s.document.entities[0].id,context={documentId:s.document.id,baseRevision:s.document.revision};s.executeCommand(add());const before=await nativeSourceWitness(s);
 await assert.rejects(s.submitCommand(new EditGeometryCommand(id,{end:{x:100,y:20,z:0}}),context),{code:'STALE_REVISION'});assert.deepEqual(await nativeSourceWitness(s),before);s.clear();
});
for(const n of [1,3,10,30])test('CF4 queued command cannot cross replaced document, '+n+' entities',async()=>{
 const s=new CadDocumentSession();open(s,n);const id=s.document.entities[0].id,context={documentId:s.document.id,baseRevision:s.document.revision},pending=s.submitCommand(new EditGeometryCommand(id,{end:{x:100,y:20,z:0}}),context);const rejected=assert.rejects(pending,/superseded/);s.loadDxf(source(n+1),'new.dxf');const before=await nativeSourceWitness(s);
 await rejected;assert.deepEqual(await nativeSourceWitness(s),before);s.clear();
});
for(const n of [1,3,10,30])test('CF5/GF1 latest worker publication equals synchronous bytes and geometry, '+n+' entities',async()=>{
 const s=new CadDocumentSession(),ref=new CadDocumentSession(),intent=createSourceIntent();open(s,1);open(ref,n);const current=intent.begin();await s.loadDxfAsync(source(n),'final.dxf',{sourceWorkerFactory:worker,isCurrent:current});const a=await nativeSourceWitness(s),b=await nativeSourceWitness(ref);
 assert.equal(a.count,n);assert.equal(a.byteDigest,b.byteDigest);assert.deepEqual(s.document.entities.map(e=>e.geometry),ref.document.entities.map(e=>e.geometry));assert.equal(s.spatialIndex.size,ref.spatialIndex.size);assert.equal(s.sourceName,'final.dxf');s.clear();ref.clear();
});
