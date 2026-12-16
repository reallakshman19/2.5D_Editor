import {checkpointWirePages,CheckpointWireReceiver,postCheckpointPage} from './checkpoint-wire-pages.js';
import {DirectSessionTransport} from './session-transport.js';
import {decodeCommand} from './session-command-codec.js';
import {EnvelopeType,createErrorEnvelope,SessionErrorCode} from './session-envelope.js';
/** The same authority and command codec run on Web Workers and real worker-thread tests. */
export function attachDocumentWorkerHost({listen,post}){
 const progress=(requestId,progress)=>post({type:EnvelopeType.EVENT_NOTIFICATION,event:'native-open-progress',requestId,progress});
 let lastProgress=0,lastRequest=null;const reportedPhases=new Set();
 // Graph and token-list linking interleave thousands of times. Emit the first
 // occurrence of each phase and the existing 100 ms heartbeat, not every
 // phase oscillation. Keep request-local custody and every real work slice.
 const host=new DirectSessionTransport({cloneQueryReplies:false,isolatedWorkerRequests:true,onOpenProgress:(request,p)=>{
  const now=performance.now();if(lastRequest!==request.requestId){lastRequest=request.requestId;reportedPhases.clear();lastProgress=0;}
  if(!reportedPhases.has(p.phase)||now-lastProgress>=100){reportedPhases.add(p.phase);lastProgress=now;progress(request.requestId,{phase:'worker-restore',detail:p.phase,completed:p.completed,total:p.total});}
 }}); // postMessage already clones once
 const receiver=new CheckpointWireReceiver();
 host.onMessage(response=>{
  const cs=response.data?.changeSet;if(cs)response={...response,data:{...response.data,changeSet:{...cs,affectedIds:cs.affectedIds}}};
  const bytes=response.type===EnvelopeType.SAVE_RESPONSE?response.data?.bytes:null;
  try{const pages=checkpointWirePages(response);if(pages){for(const frame of pages)postCheckpointPage(post,frame);}else post(response,bytes instanceof Uint8Array?[bytes.buffer]:[]); }catch(error){post(createErrorEnvelope({requestId:response.requestId,documentId:response.documentId,sourceRevision:response.sourceRevision,code:SessionErrorCode.EXECUTION_FAILED,message:error.message}));}
 });
 listen(frame=>{let request;try{
  request=receiver.accept(frame);if(!request){if(frame?.phase==='begin'&&frame.header?.type===EnvelopeType.OPEN_REQUEST)progress(frame.id,{phase:'worker-receiving'});return;}
  if(request.type===EnvelopeType.OPEN_REQUEST)progress(request.requestId,{phase:'worker-checkpoint-received'});
  if(request.type===EnvelopeType.COMMAND_REQUEST)request.payload.command=decodeCommand(request.payload.command);
  host.send(request);
 }catch(err){post(createErrorEnvelope({requestId:request?.requestId||frame?.id||'unknown',documentId:request?.documentId,code:SessionErrorCode.EXECUTION_FAILED,message:err.message}));}});
 return ()=>{receiver.clear();host.terminate();};
}
