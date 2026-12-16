import {checkpointWirePages,postCheckpointPage} from './checkpoint-wire-pages.js';
import {runCadSteps} from '../../core/cad-work-slices.js';
import {recoverySuperseded} from './recovery-publication-queue.js';
/** One independent read-only materializer/persistence worker per journal
 * job. The journal serializes jobs and coalesces pending revisions. Only a
 * completed IndexedDB transaction can produce a stored acknowledgement. */
export async function persistSparseRecoveryInWorker(record,{signal,onCommit}={}){
 if(signal?.aborted)throw recoverySuperseded();
 const worker=new Worker(new URL('./native-recovery-worker.js',import.meta.url),{type:'module'});
 let done=false,abort;
 try{
  const answer=new Promise((resolve,reject)=>{abort=()=>{done=true;reject(recoverySuperseded());};signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted)abort();worker.onmessage=e=>{const p=e.data;if(p?.phase==='committing'&&p.key===record.key&&p.revision===record.revision){onCommit?.();return;}done=true;if(p?.key!==record.key||p?.revision!==record.revision||p?.error)reject(Error(p?.error||'Native recovery worker receipt differs'));else resolve(p.receipt);};worker.onerror=e=>{done=true;reject(Error(e.message||'Native recovery worker failed'));};worker.onmessageerror=()=>{done=true;reject(Error('Native recovery worker message failed'));};});answer.catch(()=>{});
  // Use existing checkpoint graph paging, including copied source buffers.
  const {chain,...metadata}=record,request={requestId:'native-recovery',payload:{checkpoint:chain.baseline,receipts:chain.receipts,metadata}};
  function* send(){const pages=checkpointWirePages(request);if(pages)for(const frame of pages){if(done)return;postCheckpointPage((m,t)=>worker.postMessage(m,t),frame);yield {phase:'Sending durable recovery baseline'};}else worker.postMessage(request);}
  await runCadSteps(send(),{isCurrent:()=>!signal?.aborted});return await answer;
 }finally{signal?.removeEventListener('abort',abort);worker.terminate();}
}
