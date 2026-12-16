import {openNativeCheckpoint} from './native-open-recovery.js';

// All timestamps are measured on the caller clock. Worker progress is received
// progress, not a synchronized worker clock. Retain one summary per phase,
// not one record per page: acquisition diagnostics remain bounded by phases.
export async function profileNativeCheckpointOpen(client,params,stallMs,captureMs){
 const started=performance.now(),milestones=new Map(),checkpoint=params.checkpoint;
 let requestId;
 const unsubscribe=client.transport.onOpenProgress?.(p=>{
  if(requestId!==undefined&&p.requestId!==requestId)return;
  requestId=p.requestId;
  const key=JSON.stringify([p.phase,p.detail??null]),ms=performance.now()-started;
  const prior=milestones.get(key);
  if(prior){prior.lastMs=ms;prior.count++;}
  else milestones.set(key,{phase:p.phase,detail:p.detail??null,firstMs:ms,lastMs:ms,count:1});
 });
 try{
  const summary=await openNativeCheckpoint(client,params,stallMs);
  const profile={documentId:checkpoint.documentId,revision:checkpoint.revision,contentStateId:checkpoint.contentStateId,
   sourceBytes:checkpoint.byteLength,checkpointNodes:checkpoint.nodes.length,captureMs,openRequestMs:performance.now()-started,
   requestId:requestId??null,delivery:client.transport.lastOpenDelivery?{...client.transport.lastOpenDelivery}:null,milestones:[...milestones.values()]};
  return {summary,profile};
 }finally{unsubscribe?.();}
}
