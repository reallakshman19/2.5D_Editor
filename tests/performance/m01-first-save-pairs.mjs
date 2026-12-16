import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {Worker} from 'node:worker_threads';
import {spawnSync} from 'node:child_process';
import {resolve} from 'node:path';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {mixedWorkload} from './native-mixed-workload.mjs';
const [ns,ps,baselineRoot,mode,kind='worker']=process.argv.slice(2),n=Number(ns),pairs=Number(ps),candidateRoot=fileURLToPath(new URL('../../',import.meta.url));
assert.ok(Number.isSafeInteger(n)&&n>=4&&Number.isSafeInteger(pairs)&&pairs>=1&&baselineRoot&&['worker','writer'].includes(kind));
const hash=b=>createHash('sha256').update(b).digest('hex');
if(mode){
 const root=mode==='baseline'?resolve(baselineRoot):candidateRoot,load=path=>import(pathToFileURL(resolve(root,path)).href),raw=mixedWorkload(n),digest=hash(raw);
 const {DxfDocumentParser:P}=await load('formats/dxf/parser/dxf-document-parser.js'),{DxfDocumentWriter:W}=await load('formats/dxf/writer/dxf-document-writer.js');
 let editedHash,firstMs,saveMs,editSaveMs,peak=process.memoryUsage.rss();
 if(kind==='worker'){
  const {CadDocumentSession}=await load('js/ui/cad/cad-document-session.js'),{createRuntimeSettings}=await load('core/engineering/runtime-settings.js'),{MoveEntitiesCommand}=await load('core/commands/cad/index.js');
  const settings=createRuntimeSettings();settings.update({nativeCadSparseAcknowledgements:1,nativeCadCheckpointBatchFrames:1});
  const s=new CadDocumentSession({transactionWorkerFactory:()=>new Worker(pathToFileURL(resolve(root,'tests/cad/A04/real-worker-entry.mjs')),{workerData:'document'}),runtimeSettings:settings}),timer=setInterval(()=>peak=Math.max(peak,process.memoryUsage.rss()),10);
  try{s.loadDxf(raw,'first-save.dxf');global.gc?.();const at=performance.now(),result=await s.submitSave();firstMs=performance.now()-at;saveMs=s.getTransactionStatus().coldOpenProfile?.firstSaveMs;assert.equal(result.execution,'worker-lease');assert.equal(hash(result.bytes),digest);await s.submitCommand(new MoveEntitiesCommand([s.document.entities[0].id],7,0,0));const editAt=performance.now(),edited=await s.submitSave();editSaveMs=performance.now()-editAt;editedHash=hash(edited.bytes);assert.notEqual(editedHash,digest);await s.submitUndo();assert.equal(hash((await s.submitSave()).bytes),digest);await s.submitRedo();assert.equal(hash((await s.submitSave()).bytes),editedHash);}finally{peak=Math.max(peak,process.memoryUsage.rss());clearInterval(timer);s.clear();}
 }else{const doc=P.parse(raw);global.gc?.();const at=performance.now(),bytes=W.writeBytes(doc);firstMs=saveMs=performance.now()-at;assert.equal(hash(bytes),digest);doc.entities[0].geometry.start.x+=7;const t=performance.now(),edited=W.writeBytes(doc);editSaveMs=performance.now()-t;editedHash=hash(edited);assert.notEqual(editedHash,digest);doc.entities[0].geometry.start.x-=7;assert.equal(hash(W.writeBytes(doc)),digest);}
 console.log(JSON.stringify({n,kind,mode,firstMs,saveMs,editSaveMs,peakRssBytes:Math.max(peak,process.resourceUsage().maxRSS*1024),sourceHash:digest,editedHash,exact:true}));
}else for(let i=0;i<pairs;i++){
 const modes=i%2?['candidate','baseline']:['baseline','candidate'],rows=modes.map(m=>{const p=spawnSync(process.execPath,['--expose-gc',fileURLToPath(import.meta.url),ns,ps,baselineRoot,m,kind],{encoding:'utf8',timeout:180000});if(p.status!==0)throw Error(p.stderr||String(p.error||p.status));return JSON.parse(p.stdout);});
 assert.equal(rows[0].sourceHash,rows[1].sourceHash);assert.equal(rows[0].editedHash,rows[1].editedHash);for(const row of rows)console.log(JSON.stringify({...row,pair:i}));
}
