import {sparseRecoveryChain,materializeSparseRecoverySteps} from './native-recovery-chain.js';
import {persistSparseRecoveryInWorker} from './native-recovery-worker-client.js';
import {captureNativeCheckpoint,restoreNativeCheckpoint} from './native-authority-checkpoint.js';
import {DocumentAuthority} from './document-authority.js';
import {legacyRecoveryCheckpointSteps} from './recovery-checkpoint-encoding.js';
import {RecoveryPublicationQueue,recoverySuperseded} from './recovery-publication-queue.js';
import {runCadSteps} from '../../core/cad-work-slices.js';
const DB='native-dxf-recovery-v1',STORE='checkpoints',META='metadata',PREFERENCE='native-dxf-recovery-enabled';
const schema='native-dxf-recovery/v1';
const request=r=>new Promise((resolve,reject)=>{r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
const completion=t=>new Promise((resolve,reject)=>{t.oncomplete=resolve;t.onabort=t.onerror=()=>reject(t.error||Error('Native recovery transaction failed'));});
export function recoveryEnabled(){try{return globalThis.localStorage?.getItem(PREFERENCE)!=='off';}catch{return true;}}
export function setRecoveryEnabled(enabled){globalThis.localStorage?.setItem(PREFERENCE,enabled?'on':'off');}
export const recoveryKey=()=>globalThis.crypto.randomUUID();
function recoveryMetadata(session,key){
 const a=session.authority,d=a.document;
 return {schema,key,documentId:d.id,revision:d.revision,contentStateId:d.contentStateId,sourceName:session.sourceName,dirty:session.isDirty(),savedContentStateId:session._savedContentStateId,activeLayer:session.activeLayer,selection:session.selectionManager?.getIds()||[],updatedAt:Date.now()};
}
export function captureQueuedRecoveryRecord(session,key){
 const chain=sparseRecoveryChain(session);return chain?{...recoveryMetadata(session,key),mode:'pending-sparse',chain}:captureRecoveryRecord(session,key);
}
export function captureRecoveryRecord(session,key){
 const a=session.authority,d=a.document,record=recoveryMetadata(session,key);
 try{const checkpoint=session.transactionLease?.owner?.checkpoint;record.checkpoint=checkpoint&&checkpoint.documentId===d.id&&checkpoint.revision===d.revision&&checkpoint.contentStateId===d.contentStateId?{...checkpoint,source:d.tokenStream.preparedPacket()}:captureNativeCheckpoint(a);record.mode='checkpoint';}
 catch(error){record.bytes=a.save().bytes;record.mode='bytes';record.warning='Drawing bytes retained; native undo history could not be persisted: '+error.message;}
 return record;
}
export function restoreRecoveryAuthority(record){
 if(record?.schema!==schema||!record.key||!Number.isSafeInteger(record.revision)||record.revision<0)throw Error('Invalid native recovery record');
 const a=new DocumentAuthority();
 if(record.mode==='checkpoint'){const state=restoreNativeCheckpoint(record.checkpoint);if(state.document.id!==record.documentId||state.document.revision!==record.revision||state.document.contentStateId!==record.contentStateId)throw Error('Recovery checkpoint identity differs');a.adoptCheckpoint(state);}
 else if(record.mode==='bytes'&&record.bytes instanceof Uint8Array&&record.warning)a.open({source:record.bytes,options:{fileName:record.sourceName}});
 else throw Error('Unsupported native recovery record');
 return a;
}
export async function openNativeRecoveryDb(factory=globalThis.indexedDB){
 if(!factory)throw Error('Browser native recovery storage unavailable');
 const r=factory.open(DB,1);r.onupgradeneeded=()=>{r.result.createObjectStore(STORE,{keyPath:'key'});r.result.createObjectStore(META,{keyPath:'key'});};
 return new Promise((resolve,reject)=>{let retired=false;r.onblocked=()=>{retired=true;reject(Error('Native recovery storage upgrade is blocked'));};r.onerror=()=>reject(r.error);r.onsuccess=()=>{const db=r.result;if(retired){db.close();return;}db.onversionchange=()=>db.close();resolve(db);};});
}
// Do not open the IndexedDB transaction until the cooperatively encoded
// durable record is complete; a transaction must not span scheduler yields.
export async function prepareDurableRecoveryRecord(record,options={}){
 const materialized=record.mode==='pending-sparse';
 if(materialized){const queued=record;record=await runCadSteps(materializeSparseRecoverySteps(queued),options);
  if(options.consumeWorkerInput)delete queued.chain; // only transferred worker-private input
 }
 if(record.mode!=='checkpoint')return record;
 const checkpoint=await runCadSteps(legacyRecoveryCheckpointSteps(record.checkpoint,{consume:materialized}),options);
 return checkpoint===record.checkpoint?record:{...record,checkpoint};
}
export async function persistRecoveryRecord(db,record,options={}){
 record=await prepareDurableRecoveryRecord(record,options);
 if(options.isCurrent&&!options.isCurrent())throw recoverySuperseded();
 options.onCommit?.(); // existing atomic IDB revision check owns publication
 const t=db.transaction([STORE,META],'readwrite'),done=completion(t),s=t.objectStore(STORE),meta=t.objectStore(META);done.catch(()=>{});
 try{const old=await request(meta.get(record.key));
  if(old&&(old.documentId!==record.documentId||old.revision>record.revision||old.revision===record.revision&&old.contentStateId!==record.contentStateId))throw Error('Native recovery revision conflict');
  const {checkpoint,bytes,selection,...metadata}=record;s.put(record);meta.put(metadata);await done;return {key:record.key,revision:record.revision,mode:record.mode,warning:record.warning};
 }catch(e){try{t.abort();}catch{}await done.catch(()=>{});throw e;}
}
export async function readRecoveryRecord(db,key){
 const t=db.transaction(STORE,'readonly'),done=completion(t);done.catch(()=>{});const row=await request(t.objectStore(STORE).get(key));await done;if(!row)throw Error('Native recovery snapshot no longer exists');return row;
}
export async function listRecoveryRecords(db){
 const t=db.transaction(META,'readonly'),done=completion(t);done.catch(()=>{});const rows=await request(t.objectStore(META).getAll());await done;
 return rows.map(({key,sourceName,revision,dirty,mode,warning,updatedAt})=>({key,sourceName,revision,dirty,mode,warning,updatedAt})).sort((a,b)=>b.updatedAt-a.updatedAt);
}
export async function deleteRecoveryRecord(db,key){
 const t=db.transaction([STORE,META],'readwrite'),done=completion(t);t.objectStore(STORE).delete(key);t.objectStore(META).delete(key);await done;
}
/** Serial durable publications; only a completed IDB transaction is reported stored.
 * Coalesce superseded pending revisions within each independent drawing lineage.
 * Storage failure never cancels an acknowledged engineering transaction. */
export class NativeRecoveryJournal{
 constructor({factory=globalThis.indexedDB,onStatus=()=>{}}={}){this.factory=factory;this.onStatus=onStatus;this.queue=new RecoveryPublicationQueue();this.tail=null;}
 getStatus(){return this.queue.status();}
 enqueue(record){if(!this.factory)return;this.queue.enqueue(record);if(!this.tail)this.tail=Promise.resolve().then(()=>this.drain());}
 async drain(){
  try{while(this.queue.pending.size){const job=this.queue.next();if(!job)break;const row=job.record,signal=job.controller.signal;let db;
   try{let receipt;
    if(row.mode==='pending-sparse'&&this.factory===globalThis.indexedDB&&typeof Worker!=='undefined'){
     try{receipt=await persistSparseRecoveryInWorker(row,{signal,onCommit:()=>this.queue.committing(job)});}
     catch(error){if(signal.aborted)throw recoverySuperseded(); /* immutable queued source remains available for local persistence */}
    }
    if(signal.aborted)throw recoverySuperseded();
    if(!receipt){db=await openNativeRecoveryDb(this.factory);receipt=await persistRecoveryRecord(db,row,{isCurrent:()=>!signal.aborted,onCommit:()=>this.queue.committing(job)});}
    this.queue.finish(job,'stored');this.onStatus({...receipt,status:'stored'});
   }catch(e){if(signal.aborted){this.queue.finish(job,'superseded');}
    else{this.queue.finish(job,'warning');this.onStatus({key:row.key,revision:row.revision,status:'warning',warning:'Native recovery not stored: '+e.message});}
   }finally{db?.close();}
  }}finally{this.tail=null;}
 }
 whenIdle(){return this.tail||Promise.resolve();}
}
