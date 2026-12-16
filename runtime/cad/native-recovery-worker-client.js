import {checkpointWirePages,postCheckpointPage} from './checkpoint-wire-pages.js';
import {runCadSteps} from '../../core/cad-work-slices.js';
/** One independent read-only materializer/persistence worker per journal
 * job. The journal serializes jobs and coalesces pending revisions. Only a
 * completed IndexedDB transaction can produce a stored acknowledgement. */
export async function persistSparseRecoveryInWorker(record){
 const worker=new Worker(new URL('./native-recovery-worker.js',import.meta.url),{type:'module'});
 let done=false;
 try{
  const answer=new Promise((resolve,reject)=>{worker.onmessage=e=>{done=true;const p=e.data;if(p?.key!==record.key||p?.revision!==record.revision||p?.error)reject(Error(p?.error||'Native recovery worker receipt differs'));else resolve(p.receipt);};worker.onerror=e=>{done=true;reject(Error(e.message||'Native recovery worker failed'));};worker.onmessageerror=()=>{done=true;reject(Error('Native recovery worker message failed'));};});answer.catch(()=>{});
  // Use existing checkpoint graph paging, including copied source buffers.
  const {chain,...metadata}=record,request={requestId:'native-recovery',payload:{checkpoint:chain.baseline,receipts:chain.receipts,metadata}};
  function* send(){const pages=checkpointWirePages(request);if(pages)for(const frame of pages){if(done)return;postCheckpointPage((m,t)=>worker.postMessage(m,t),frame);yield {phase:'Sending durable recovery baseline'};}else worker.postMessage(request);}
  await runCadSteps(send());return await answer;
 }finally{worker.terminate();}
}
