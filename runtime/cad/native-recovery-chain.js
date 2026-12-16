import {DocumentAuthority} from './document-authority.js';
import {captureNativeCheckpointSteps,restoreNativeCheckpointSteps} from './native-authority-checkpoint.js';
import {prepareSparseLineReceiptSteps} from './native-sparse-line-receipt.js';
// Stable custody identity for the actual retained immutable baseline object.
const baselineIds=new WeakMap();
/** Source baseline and acknowledged sparse receipts, shared by incremental
 * durable storage and the compatible full-checkpoint fallback. */
export function sparseRecoveryChain(session){
 const owner=session.transactionLease?.owner,d=session.document;
 if(!owner?.recoverySource||!owner.sparseReceipts?.length||owner.documentId!==d.id||owner.revision!==d.revision||owner.contentStateId!==d.contentStateId)return null;
 let baselineId=baselineIds.get(owner.checkpoint);if(!baselineId){baselineId=globalThis.crypto.randomUUID();baselineIds.set(owner.checkpoint,baselineId);}
 return {baselineId,baseline:{...owner.checkpoint,source:owner.recoverySource},receipts:owner.sparseReceipts.slice()};
}
export function* restoreSparseRecoveryAuthoritySteps(record){
 const {baseline,receipts}=record.chain||{};
 if(!baseline?.source||!Array.isArray(receipts)||!receipts.length)throw Error('Invalid queued native recovery chain');
 const a=new DocumentAuthority();let complete=false;
 try{
  a.adoptCheckpoint(yield* restoreNativeCheckpointSteps(baseline));
  for(const {packet,result,kind} of receipts){
   const prepared=yield* prepareSparseLineReceiptSteps(a,packet,result,kind,{withView:false});
   if(!prepared)throw Error('Invalid queued native recovery receipt');prepared.commit();
  }
  if(a.document.id!==record.documentId||a.document.revision!==record.revision||a.document.contentStateId!==record.contentStateId)throw Error('Queued native recovery identity differs');
  complete=true;return a;
 }finally{if(!complete)a.close();}
}
export function* materializeSparseRecoverySteps(record){
 if(record.mode!=='pending-sparse')return record;
 const a=yield* restoreSparseRecoveryAuthoritySteps(record);
 try{
  const checkpoint={...yield* captureNativeCheckpointSteps(a,{includeSource:false}),source:record.chain.baseline.source};
  const {chain,incrementalRecovery,...metadata}=record;return {...metadata,mode:'checkpoint',checkpoint};
 }finally{a.close();}
}
