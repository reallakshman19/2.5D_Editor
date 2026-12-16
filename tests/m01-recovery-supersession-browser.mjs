import assert from 'node:assert/strict';
import {writeFile,mkdir} from 'node:fs/promises';
// Actual Chromium IndexedDB + native workers; no fake storage or command engine.
export async function runRecoverySupersessionBrowser(context,address){
 const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
 try{
  await page.goto(address,{waitUntil:'domcontentloaded'});
  const receipt=await page.evaluate(async()=>{
   const {CadDocumentSession}=await import('/js/ui/cad/cad-document-session.js'),{createRuntimeSettings}=await import('/core/engineering/runtime-settings.js'),{MoveEntitiesCommand}=await import('/core/commands/cad/index.js'),{mixedWorkload}=await import('/tests/performance/native-mixed-workload.mjs'),{openNativeRecoveryDb,readRecoveryRecord,deleteRecoveryRecord}=await import('/runtime/cad/native-recovery-journal.js'),{DxfDocumentWriter:W}=await import('/formats/dxf/writer/dxf-document-writer.js');
   const s=new CadDocumentSession({runtimeSettings:createRuntimeSettings()}),raw=mixedWorkload(1000),digest=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).map(x=>x.toString(16).padStart(2,'0')).join(''),ops=[];let db,t,key,restoredKey;
   try{s.loadDxf(raw,'actual-recovery-supersession.dxf');const id=s.document.entities[0].id;for(let i=0;i<3;i++){const r=await s.submitCommand(new MoveEntitiesCommand([id],i+1,0,0));ops.push({kind:'move',revision:s.document.revision,publication:r.checkpointPublication});}await s.submitUndo();await s.submitRedo();await s.recoveryJournal.whenIdle();const status=s.recoveryJournal.getStatus();key=s.recoveryRecordKey;db=await openNativeRecoveryDb();const row=await readRecoveryRecord(db,key);t=new CadDocumentSession({runtimeSettings:createRuntimeSettings()});await t.restoreRecovery(row);const recovered=await digest(W.writeBytes(t.document)),edited=await digest(W.writeBytes(s.document));for(let i=0;i<3;i++)await t.submitUndo();const undone=await digest(W.writeBytes(t.document)),source=await digest(raw);for(let i=0;i<3;i++)await t.submitRedo();const redone=await digest(W.writeBytes(t.document));await t.recoveryJournal.whenIdle();restoredKey=t.recoveryRecordKey;return {ops,status,revision:row.revision,expectedRevision:s.document.revision,mode:row.mode,recovered,edited,undone,redone,source,exact:recovered===edited&&undone===source&&redone===edited&&row.revision===s.document.revision,legacy:row.checkpoint.nodes.every(n=>!['record','null-record','token-list'].includes(n.kind)&&n.compact!==true)};
   }finally{t?.clear();s.clear();if(db){try{if(key)await deleteRecoveryRecord(db,key);if(restoredKey&&restoredKey!==key)await deleteRecoveryRecord(db,restoredKey);}finally{db.close();}}}
  });
  assert.ok(receipt.exact&&receipt.legacy);assert.equal(receipt.mode,'checkpoint');assert.equal(receipt.status.warning,0);assert.ok(receipt.status.stored>=1);assert.equal(receipt.status.active,null);assert.deepEqual(receipt.status.pending,[]);assert.ok(receipt.ops.every(o=>o.publication==='sparse-line'));assert.deepEqual(errors,[]);
  await mkdir('artifacts/three-edit',{recursive:true});await writeFile('artifacts/three-edit/M01-recovery-supersession.json',JSON.stringify(receipt,null,2));console.log('M01_BROWSER_RECOVERY_SUPERSESSION '+JSON.stringify(receipt));return receipt;
 }finally{await page.close();}
}
