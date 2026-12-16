import {DocumentAuthority} from './document-authority.js';
import {captureNativeCheckpointSteps,restoreNativeCheckpointSteps} from './native-authority-checkpoint.js';
import {prepareSparseLineReceiptSteps} from './native-sparse-line-receipt.js';
/** Immutable source baseline plus acknowledged sparse receipts. This is only
 * a queued work description, never an on-disk recovery schema. Materialize in
 * the dedicated recovery worker into the existing exact checkpoint format. */
export function sparseRecoveryChain(session){
 const owner=session.transactionLease?.owner,d=session.document;
 if(!owner?.recoverySource||!owner.sparseReceipts?.length||owner.documentId!==d.id||owner.revision!==d.revision||owner.contentStateId!==d.contentStateId)return null;
 return {baseline:{...owner.checkpoint,source:owner.recoverySource},receipts:owner.sparseReceipts.slice()};
}
export function* materializeSparseRecoverySteps(record){
 if(record.mode!=='pending-sparse')return record;
 const {baseline,receipts}=record.chain||{};
 if(!baseline?.source||!Array.isArray(receipts)||!receipts.length)throw Error('Invalid queued native recovery chain');
 const a=new DocumentAuthority();
 try{
  a.adoptCheckpoint(yield* restoreNativeCheckpointSteps(baseline));
  for(const {packet,result,kind} of receipts){
   const prepared=yield* prepareSparseLineReceiptSteps(a,packet,result,kind,{withView:false});
   if(!prepared)throw Error('Invalid queued native recovery receipt');prepared.commit();
  }
  if(a.document.id!==record.documentId||a.document.revision!==record.revision||a.document.contentStateId!==record.contentStateId)throw Error('Queued native recovery identity differs');
  const checkpoint={...yield* captureNativeCheckpointSteps(a,{includeSource:false}),source:baseline.source};
  const {chain,...metadata}=record;return {...metadata,mode:'checkpoint',checkpoint};
 }finally{a.close();}
}
