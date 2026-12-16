import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {Worker} from 'node:worker_threads';
import {CadDocumentSession} from '../../js/ui/cad/cad-document-session.js';
import {EditGeometryCommand} from '../../core/commands/cad/index.js';
import {createRuntimeSettings} from '../../core/engineering/runtime-settings.js';
import {DxfDocumentWriter as W} from '../../formats/dxf/writer/dxf-document-writer.js';
import {mixedWorkload} from './native-mixed-workload.mjs';
const n=Number(process.argv[2]),pairs=Number(process.argv[3]);
assert.ok(Number.isSafeInteger(n)&&n>0&&Number.isSafeInteger(pairs)&&pairs>0,'Specify entity count and paired cycle count');
const raw=mixedWorkload(n),hash=b=>createHash('sha256').update(b).digest('hex'),source=hash(raw);
const worker=()=>new Worker(new URL('../cad/A04/real-worker-entry.mjs',import.meta.url),{workerData:'document'});
async function run(sparse,i){
 const settings=createRuntimeSettings();settings.update({nativeCadSparseAcknowledgements:sparse?1:0});
 const s=new CadDocumentSession({transactionWorkerFactory:worker,runtimeSettings:settings});let peak=process.memoryUsage.rss(),timer;
 try{
  timer=setInterval(()=>{peak=Math.max(peak,process.memoryUsage.rss());},10);
  const start=performance.now();s.loadDxf(raw,'industrial.dxf');const loadMs=performance.now()-start;
  const id=s.document.entities.find(e=>e.type==='LINE').id,original=structuredClone(s.getEntity(id).geometry);
  // Cold opening is reported independently, not counted as a warm edit.
  const timed=async(fn)=>{const start=performance.now(),r=await fn();peak=Math.max(peak,process.memoryUsage.rss());return {ms:performance.now()-start,publication:r.checkpointPublication??null,nodes:r.transferredNodes??null,phases:r.phaseMs??{}};};
  const opening=await timed(()=>s.submitSave('opening.dxf'));opening.profile=s.getTransactionStatus().coldOpenProfile;assert.ok(opening.profile?.milestones.some(x=>x.phase==='worker-response'));assert.equal(hash(W.writeBytes(s.document)),source);
  const cmd=new EditGeometryCommand(id,{end:{x:original.end.x+25+i,z:original.end.z+5}});
  const edit=await timed(()=>s.submitCommand(cmd));assert.equal(s.getEntity(id).geometry.end.x,original.end.x+25+i);const edited=hash(W.writeBytes(s.document));
  const undo=await timed(()=>s.submitUndo());assert.equal(hash(W.writeBytes(s.document)),source);
  const redo=await timed(()=>s.submitRedo());assert.equal(hash(W.writeBytes(s.document)),edited);
  const exact=await s.submitSave('edited.dxf');assert.equal(hash(exact.bytes),edited);
  if(sparse)assert.ok([edit,undo,redo].every(r=>r.publication==='sparse-line'),'Eligible transaction must use sparse receipt');
  return {n,i,sparse,loadMs,opening,edit,undo,redo,peakRssBytes:peak,source,edited,exact:true};
 }finally{clearInterval(timer);s.clear();global.gc?.();}
}
for(let i=0;i<pairs;i++){const order=i%2?[true,false]:[false,true];const a=await run(order[0],i),b=await run(order[1],i);assert.equal(a.edited,b.edited);for(const x of [a,b])console.log(JSON.stringify(x));}
