import {EngineeringDiagnostics} from '../../core/engineering/network-diagnostics.js';
import {PipeClearanceIndex} from '../../core/engineering/pipe-clearance-review.js';
import {applyRouteRecordDelta} from '../../core/engineering/route-record-delta.js';
const diagnostics=new EngineeringDiagnostics();
const index=new PipeClearanceIndex();
const yieldControl=()=>new Promise(resolve=>setTimeout(resolve,0));
let revision=0,tail=Promise.resolve();
let review=null, reviewId=null;

async function dispatch(m){
 if(m.baseRevision!==revision)throw Error('Diagnostics revision mismatch');
 if(m.kind==='clearanceBegin'){
  const snapshot=await diagnostics.prepare({yieldControl});
  review=await index.createReview(snapshot,{cacheBytes:m.cacheBytes,yieldControl});
  reviewId=m.reviewId;
  const {counts,networkCount,pipeCount,missingOD,excludedPipes,legacyInlineCount}=snapshot.topology;
  return {counts,networkCount,pipeCount,missingOD,excludedPipes,legacyInlineCount,progress:review.status()};
 }
 if(m.kind==='clearanceAdvance'||m.kind==='clearancePage'||m.kind==='clearanceCancel'){
  if(!review||reviewId!==m.reviewId)throw Error('Clearance review has expired');
  if(m.kind==='clearanceAdvance')return review.advance({sliceMs:m.sliceMs,maxWork:m.maxWork});
  if(m.kind==='clearancePage')return review.report(m.page);
  review=null;reviewId=null;
  return {cancelled:true};
 }
 review=null;reviewId=null;
 for(const id of m.removed)diagnostics.removeRoute(id);
 for(const r of m.routes)diagnostics.updateRoute(r);
 for(const delta of m.deltas||[])diagnostics.updateRoute(applyRouteRecordDelta(diagnostics.routes.get(delta.id),delta));
 if(m.inline!==undefined)diagnostics.updateInline(m.inline);
 if(m.connections!==undefined)diagnostics.updateConnections(m.connections);
 revision=m.revision;
 if(m.kind==='clearanceSync')return {ready:true};
 return diagnostics.result({yieldControl});
}
self.onmessage=({data:m})=>{
 const run=async()=>{try{
  const result=await dispatch(m);
  self.postMessage({id:m.id,revision,result});
 }catch(e){self.postMessage({id:m.id,error:String(e.message||e)});}};
 tail=tail.then(run,run);
};
