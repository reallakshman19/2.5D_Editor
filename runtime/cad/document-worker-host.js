import {checkpointWirePages,CheckpointWireReceiver,postCheckpointPage} from './checkpoint-wire-pages.js';
import {DirectSessionTransport} from './session-transport.js';
import {decodeCommand} from './session-command-codec.js';
import {EnvelopeType,createErrorEnvelope,SessionErrorCode} from './session-envelope.js';
/** The same authority and command codec run on Web Workers and real worker-thread tests. */
export function attachDocumentWorkerHost({listen,post}){
 const host=new DirectSessionTransport({cloneQueryReplies:false,isolatedWorkerRequests:true}); // postMessage already clones once
 const receiver=new CheckpointWireReceiver();
 host.onMessage(response=>{
  const cs=response.data?.changeSet;if(cs)response={...response,data:{...response.data,changeSet:{...cs,affectedIds:cs.affectedIds}}};
  const bytes=response.type===EnvelopeType.SAVE_RESPONSE?response.data?.bytes:null;
  try{const pages=checkpointWirePages(response);if(pages){for(const frame of pages)postCheckpointPage(post,frame);}else post(response,bytes instanceof Uint8Array?[bytes.buffer]:[]); }catch(error){post(createErrorEnvelope({requestId:response.requestId,documentId:response.documentId,sourceRevision:response.sourceRevision,code:SessionErrorCode.EXECUTION_FAILED,message:error.message}));}
 });
 listen(frame=>{let request;try{
  request=receiver.accept(frame);if(!request)return;
  if(request.type===EnvelopeType.COMMAND_REQUEST)request.payload.command=decodeCommand(request.payload.command);
  host.send(request);
 }catch(err){post(createErrorEnvelope({requestId:request?.requestId||frame?.id||'unknown',documentId:request?.documentId,code:SessionErrorCode.EXECUTION_FAILED,message:err.message}));}});
 return ()=>{receiver.clear();host.terminate();};
}
