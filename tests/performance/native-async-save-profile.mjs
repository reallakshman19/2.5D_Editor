import assert from 'node:assert/strict';
import {Worker} from 'node:worker_threads';
import {createHash} from 'node:crypto';
import {CadDocumentSession} from '../../js/ui/cad/cad-document-session.js';
import {MoveEntitiesCommand} from '../../core/commands/cad/index.js';
import {DxfDocumentWriter as W} from '../../formats/dxf/writer/dxf-document-writer.js';
import {mixedWorkload} from './native-mixed-workload.mjs';
const count=Number(process.argv[2]);if(!Number.isSafeInteger(count)||count<4)throw Error('Supply entity count');
const raw=mixedWorkload(count),hash=b=>createHash('sha256').update(b).digest('hex'),sourceHash=hash(raw);
const worker=kind=>new Worker(new URL('../cad/A04/real-worker-entry.mjs',import.meta.url),{workerData:kind});
const s=new CadDocumentSession({transactionWorkerFactory:()=>worker('document')});
let gaps=[],prev=performance.now(),peakRss=process.memoryUsage.rss();const timer=setInterval(()=>{const n=performance.now();gaps.push(n-prev);prev=n;peakRss=Math.max(peakRss,process.memoryUsage.rss());},5);
const observe=async fn=>{await new Promise(r=>setTimeout(r,5));gaps=[];const start=performance.now();prev=start;const result=await fn(),elapsedMs=performance.now()-start;await new Promise(r=>setTimeout(r,5));return {result,elapsedMs,maxGapMs:Math.max(0,...gaps),heartbeats:gaps.length};};
const time=({elapsedMs,maxGapMs,heartbeats})=>({elapsedMs,maxGapMs,heartbeats});
try{
 const load=await observe(()=>s.loadDxfAsync(raw,'profile.dxf',{sourceWorkerFactory:()=>worker('source')}));assert.equal(s.document.entities.length,count);const id=s.document.entities.find(e=>e.type==='LINE').id,initial=s.getEntity(id).geometry.start.x;
 const edit=await observe(()=>s.submitCommand(new MoveEntitiesCommand([id],7,0,0)));assert.equal(s.getEntity(id).geometry.start.x,initial+7);assert.equal(edit.result.execution,'worker-lease');
 const save=await observe(()=>s.submitSave('profile.dxf'));assert.equal(s.isDirty(),false);const editedHash=hash(save.result.bytes);assert.equal(editedHash,hash(W.writeBytes(s.document)));
 await s.submitUndo();assert.equal(hash(W.writeBytes(s.document)),sourceHash);assert.equal(s.isDirty(),true);await s.submitRedo();assert.equal(s.isDirty(),false);assert.equal(hash(W.writeBytes(s.document)),editedHash);
 console.log('P5A_PROFILE '+JSON.stringify({count,sourceHash,editedHash,load:time(load),edit:{...time(edit),phaseMs:edit.result.phaseMs,publication:edit.result.publication},save:{...time(save),execution:save.result.execution||'local'},undoExact:true,redoExact:true,peakSampledRssBytes:peakRss}));
}finally{clearInterval(timer);s.clear();}
