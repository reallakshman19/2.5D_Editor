import {captureNativeCheckpoint,restoreNativeCheckpoint} from './native-authority-checkpoint.js';
import {DocumentAuthority} from './document-authority.js';
import {legacyRecoveryCheckpointSteps} from './recovery-checkpoint-encoding.js';
import {sha256,requireDwg} from '../../formats/dwg/probe.js';
import {bindProjection} from '../../formats/dwg/identity.js';
import {runCadSteps} from '../../core/cad-work-slices.js';
import {applyLineGripCheckpoint,readLineGripCheckpoint} from './line-grip-checkpoint.js';
import {applyDimensionGripCheckpoint,readDimensionGripCheckpoint} from './dimension-grip-checkpoint.js';
const DB='native-dxf-recovery-v1',STORE='checkpoints',META='metadata',PREFERENCE='native-dxf-recovery-enabled';
const schema='native-dxf-recovery/v1';
const request=r=>new Promise((resolve,reject)=>{r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
const completion=t=>new Promise((resolve,reject)=>{t.oncomplete=resolve;t.onabort=t.onerror=event=>reject(event?.target?.error||t.error||Error('Native recovery transaction failed'));});
export function recoveryEnabled(){try{return globalThis.localStorage?.getItem(PREFERENCE)!=='off';}catch{return true;}}
export function setRecoveryEnabled(enabled){globalThis.localStorage?.setItem(PREFERENCE,enabled?'on':'off');}
export const recoveryKey=()=>globalThis.crypto.randomUUID();
export function captureRecoveryRecord(session,key){
 const a=session.authority,d=a.document;
 const record={schema,key,documentId:d.id,revision:d.revision,contentStateId:d.contentStateId,sourceName:session.sourceName,dirty:session.isDirty(),savedContentStateId:session._savedContentStateId,activeLayer:session.activeLayer,selection:session.selectionManager?.getIds()||[],updatedAt:Date.now()};
 if(session.dwgBinding){
   const {file,sourceSha256,version,projection,inventory,issues,readerOnly,originalContentStateId}=session.dwgBinding;
   record.dwgSource={file,sourceSha256,version,projection,inventory,issues,readerOnly,originalContentStateId};
 }
 try{
   const lease=session.transactionLease?.owner,checkpoint=lease?.checkpoint;
   if(checkpoint&&lease.gripCheckpoints?.length&&lease.documentId===d.id&&lease.revision===d.revision&&lease.contentStateId===d.contentStateId&&lease.recoverySource){
     record.checkpoint={...checkpoint,source:lease.recoverySource};
     record.gripCheckpoints=lease.gripCheckpoints;
   }else if(checkpoint&&checkpoint.documentId===d.id&&checkpoint.revision===d.revision&&checkpoint.contentStateId===d.contentStateId){
     record.checkpoint={...checkpoint,source:d.tokenStream.preparedPacket()};
   }else record.checkpoint=captureNativeCheckpoint(a);
   record.mode='checkpoint';
 }
 catch(error){record.bytes=a.save().bytes;record.mode='bytes';record.warning='Drawing bytes retained; native undo history could not be persisted: '+error.message;}
 return record;
}
export async function restoreDwgBinding(record,doc){
 const source=record.dwgSource;
 if(!source)return {binding:null,warning:null};
 try{
   const bytes=await source.file.arrayBuffer();
   if(requireDwg(bytes)!==source.version||await sha256(bytes)!==source.sourceSha256)throw Error('Original DWG identity differs');
   const mapping=bindProjection(doc,source.inventory,source.sourceSha256);
   return {binding:{...source,byEditorId:mapping.byEditorId,issues:[...source.issues,...mapping.issues]},warning:null};
 }catch(error){return {binding:null,warning:'Original DWG not verified; recovered editable DXF projection only: '+error.message};}
}
export function restoreRecoveryAuthority(record){
 if(record?.schema!==schema||!record.key||!Number.isSafeInteger(record.revision)||record.revision<0)throw Error('Invalid native recovery record');
 const a=new DocumentAuthority();
 if(record.mode==='checkpoint'){
   a.adoptCheckpoint(restoreNativeCheckpoint(record.checkpoint));
   for(const packet of record.gripCheckpoints||[]){
     if(packet.kind==='dimension-grip/v1')applyDimensionGripCheckpoint(a,readDimensionGripCheckpoint(a,packet));
     else applyLineGripCheckpoint(a,readLineGripCheckpoint(a,packet));
   }
   const d=a.document;
   if(d.id!==record.documentId||d.revision!==record.revision||d.contentStateId!==record.contentStateId)throw Error('Recovery checkpoint identity differs');
   if(record.gripCheckpoints?.length&&d.knownContentStates.has(record.savedContentStateId))d.savedContentStateId=record.savedContentStateId;
 }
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
 // Grip recovery already uses a base plus small native graphs. Preserve the shared base without re-encoding it every time.
 if(record.mode!=='checkpoint'||record.gripCheckpoints?.length)return record;
 const checkpoint=await runCadSteps(legacyRecoveryCheckpointSteps(record.checkpoint),options);
 return checkpoint===record.checkpoint?record:{...record,checkpoint};
}
const baseRecordKey=key=>key+':base';
const baseReference=(checkpoint,dwgSource)=>({revision:checkpoint.revision,contentStateId:checkpoint.contentStateId,
 dwgSha:dwgSource?.sourceSha256??null});
const sameBase=(a,b)=>a?.revision===b.revision&&a?.contentStateId===b.contentStateId&&a?.dwgSha===b.dwgSha;
export async function persistRecoveryRecord(db,record){
 record=await prepareDurableRecoveryRecord(record);
 const t=db.transaction([STORE,META],'readwrite'),done=completion(t),s=t.objectStore(STORE),meta=t.objectStore(META);done.catch(()=>{});
 try{const old=await request(meta.get(record.key));
  if(old&&(old.documentId!==record.documentId||old.revision>record.revision||old.revision===record.revision&&old.contentStateId!==record.contentStateId))throw Error('Native recovery revision conflict');
  const {checkpoint,gripCheckpoints,bytes,selection,dwgSource,...metadata}=record;
  if(record.mode==='checkpoint'&&gripCheckpoints?.some(packet=>packet.kind==='dimension-grip/v1')){
   const gripBase=baseReference(checkpoint,dwgSource);
   // Store the immutable checkpoint once. Serializing it for every grip can
   // block the renderer before the next frame even after the worker commits.
   if(!sameBase(old?.gripBase,gripBase))s.put({key:baseRecordKey(record.key),checkpoint,dwgSource});
   s.put({...metadata,selection,gripCheckpoints,gripBase});meta.put({...metadata,gripBase});
  }else{
   s.put(record);meta.put(metadata);
   if(old?.gripBase)s.delete(baseRecordKey(record.key));
  }
  await done;return {key:record.key,revision:record.revision,mode:record.mode,warning:record.warning};
 }catch(e){try{t.abort();}catch{}await done.catch(()=>{});throw e;}
}
export async function readRecoveryRecord(db,key){
 const t=db.transaction(STORE,'readonly'),done=completion(t),store=t.objectStore(STORE);done.catch(()=>{});
 const row=await request(store.get(key));
 const base=row?.gripBase?await request(store.get(baseRecordKey(key))):null;
 await done;
 if(!row)throw Error('Native recovery snapshot no longer exists');
 if(!row.gripBase)return row;
 if(base?.checkpoint?.documentId!==row.documentId||!sameBase(row.gripBase,baseReference(base.checkpoint,base.dwgSource))){
  throw Error('Native recovery checkpoint base differs');
 }
 const {gripBase,...record}=row;
 return {...record,checkpoint:base.checkpoint,...(base.dwgSource?{dwgSource:base.dwgSource}:{})};
}
export async function listRecoveryRecords(db){
 const t=db.transaction(META,'readonly'),done=completion(t);done.catch(()=>{});const rows=await request(t.objectStore(META).getAll());await done;
 return rows.map(({key,sourceName,revision,dirty,mode,warning,updatedAt})=>({key,sourceName,revision,dirty,mode,warning,updatedAt})).sort((a,b)=>b.updatedAt-a.updatedAt);
}
export async function deleteRecoveryRecord(db,key){
 const t=db.transaction([STORE,META],'readwrite'),done=completion(t),store=t.objectStore(STORE);
 store.delete(key);store.delete(baseRecordKey(key));t.objectStore(META).delete(key);await done;
}
/** Serial durable publications; only a completed IDB transaction is reported stored.
 * Coalesce superseded pending revisions within each independent drawing lineage.
 * Storage failure never cancels an acknowledged engineering transaction. */
export class NativeRecoveryJournal{
 constructor({factory=globalThis.indexedDB,onStatus=()=>{}}={}){this.factory=factory;this.onStatus=onStatus;this.pending=new Map();this.tail=null;}
 enqueue(record){if(!this.factory)return;this.pending.set(record.key,record);if(!this.tail)this.tail=Promise.resolve().then(()=>this.drain());}
 async drain(){
  try{while(this.pending.size){const rows=[...this.pending.values()];this.pending.clear();for(const row of rows){let db;try{db=await openNativeRecoveryDb(this.factory);const receipt=await persistRecoveryRecord(db,row);this.onStatus({...receipt,status:'stored'});}catch(e){this.onStatus({key:row.key,revision:row.revision,status:'warning',warning:'Native recovery not stored: '+e.message});}finally{db?.close();}}}}
  finally{this.tail=null;}
 }
 whenIdle(){return this.tail||Promise.resolve();}
}
