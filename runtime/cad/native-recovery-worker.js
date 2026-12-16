import {CheckpointWireReceiver} from './checkpoint-wire-pages.js';
import {openNativeRecoveryDb,persistRecoveryRecord} from './native-recovery-journal.js';
const receiver=new CheckpointWireReceiver();
self.onmessage=async event=>{
 let record,db;
 try{
  const request=receiver.accept(event.data);if(!request)return;
  const {metadata,checkpoint,receipts}=request.payload;
  record={...metadata,chain:{baseline:checkpoint,receipts}};
  db=await openNativeRecoveryDb();const receipt=await persistRecoveryRecord(db,record);
  self.postMessage({key:record.key,revision:record.revision,receipt});
 }catch(error){self.postMessage({key:record?.key,revision:record?.revision,error:error.message});}
 finally{db?.close();}
};
