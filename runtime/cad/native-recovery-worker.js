import {CheckpointWireReceiver} from './checkpoint-wire-pages.js';
import {openNativeRecoveryDb,persistRecoveryRecord} from './native-recovery-journal.js';
const receiver=new CheckpointWireReceiver();
self.onmessage=async event=>{
 let record,db;
 try{
  const request=receiver.accept(event.data);if(!request)return;
  record={...request.payload.metadata,chain:{baseline:request.payload.checkpoint,receipts:request.payload.receipts}};
  request.payload=null;
  db=await openNativeRecoveryDb();const receipt=await persistRecoveryRecord(db,record,{consumeWorkerInput:true,onCommit:()=>self.postMessage({key:record.key,revision:record.revision,phase:'committing'})});
  self.postMessage({key:record.key,revision:record.revision,receipt});
 }catch(error){self.postMessage({key:record?.key,revision:record?.revision,error:error.message});}
 finally{db?.close();}
};
