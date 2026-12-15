import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {Worker} from 'node:worker_threads';
import {CadDocumentSession} from '../../js/ui/cad/cad-document-session.js';
import {MoveEntitiesCommand} from '../../core/commands/cad/index.js';
import {DxfDocumentWriter as W} from '../../formats/dxf/writer/dxf-document-writer.js';
import {mixedWorkload} from './native-mixed-workload.mjs';
const mode=process.argv[2],arg=process.argv[3],count=Number(process.argv[4]||10);
if(!['--generated','--original-pefs'].includes(mode)||!arg||!Number.isSafeInteger(count)||count<0)throw Error('Usage: --generated <entities> or --original-pefs <path> [edit count, 0 for acquisition only]');
const raw=mode==='--generated'?mixedWorkload(Number(arg)):readFileSync(arg),hash=b=>createHash('sha256').update(b).digest('hex'),sourceHash=hash(raw);
if(mode==='--original-pefs')assert.equal(sourceHash,'2cd6224c7c988f40d05975847f02a8560e9d6c3ecbcca89088b20c3bfa0916b7');
const s=new CadDocumentSession({transactionWorkerFactory:()=>new Worker(new URL('../cad/A04/real-worker-entry.mjs',import.meta.url),{workerData:'document'})});
const rows=[],types={},gaps=[];let prev=performance.now(),peakRssBytes=process.memoryUsage.rss();const timer=setInterval(()=>{const now=performance.now();gaps.push(now-prev);prev=now;peakRssBytes=Math.max(peakRssBytes,process.memoryUsage.rss());},5);
async function observe(action){await new Promise(r=>setTimeout(r,5));gaps.length=0;const start=performance.now();prev=start;const result=await action();const end=performance.now();await new Promise(r=>setTimeout(r,5));return {elapsedMs:end-start,maxGapMs:Math.max(0,...gaps),heartbeats:gaps.length,result};}
try{
 console.log('P4_SCALE_START '+JSON.stringify({mode,sourceHash,entities:mode==='--generated'?Number(arg):33037,edits:count}));
 const load=await observe(()=>s.loadDxfAsync(raw,'profile.dxf',{sourceWorkerFactory:()=>new Worker(new URL('../cad/A04/real-worker-entry.mjs',import.meta.url),{workerData:'source'})}));
 for(const e of s.document.entities)types[e.type]=(types[e.type]||0)+1;
 if(mode==='--original-pefs')assert.deepEqual(types,{LINE:15294,SPLINE:14158,HATCH:2196,TEXT:1389});else assert.equal(s.document.entities.length,Number(arg));
 const save=await observe(()=>hash(W.writeBytes(s.document)));assert.equal(save.result,sourceHash);assert.equal(s.spatialIndex.size,s.document.entities.length);peakRssBytes=Math.max(peakRssBytes,process.memoryUsage.rss());console.log('P4_SCALE_LOAD '+JSON.stringify({types,elapsedMs:load.elapsedMs,maxGapMs:load.maxGapMs,rssBytes:process.memoryUsage.rss()}));const id=s.document.entities.find(e=>e.type==='LINE').id,initial=structuredClone(s.getEntity(id).geometry);
 for(let i=0;i<count;i++){const a=await observe(()=>s.submitCommand(new MoveEntitiesCommand([id],1,0,0)));assert.equal(a.result.execution,'worker-lease');assert.equal(s.getEntity(id).geometry.start.x,initial.start.x+i+1);assert.equal(s.getEntity(id).geometry.end.x,initial.end.x+i+1);rows.push({elapsedMs:a.elapsedMs,maxGapMs:a.maxGapMs,heartbeats:a.heartbeats,phaseMs:a.result.phaseMs,transferredNodes:a.result.transferredNodes});}
 const editedHash=count?hash(W.writeBytes(s.document)):save.result;for(let i=0;i<count;i++)await s.submitUndo();if(count)assert.equal(hash(W.writeBytes(s.document)),sourceHash);
 console.log('P4A_PROFILE '+JSON.stringify({mode,sourceHash,types,load:{elapsedMs:load.elapsedMs,maxGapMs:load.maxGapMs,heartbeats:load.heartbeats},nativeSave:{elapsedMs:save.elapsedMs,maxGapMs:save.maxGapMs},edits:rows,editedHash,undoExact:true,peakSampledRssBytes:peakRssBytes,heapBytes:process.memoryUsage().heapUsed}));
}finally{clearInterval(timer);s.clear();}
