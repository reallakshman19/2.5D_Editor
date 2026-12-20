import {createEndpointLinkIndex,endpointLinkClosure} from './endpoint-link-index.js';
import {routeDependencies,routeNode} from './route-dependencies.js';
import {effectivePipeSpecification} from './connected-pipe-specification.js';

export const TEE_REFERENCE='reference-only';
const eps=1e-6;
const numeric=v=>typeof v==='number'&&Number.isFinite(v)&&v>0?v:null;
export const isTeeCatalogueReplacement=p=>p?.component==='TEE'&&typeof p?.fields?.catalogueRecordId==='string'&&p.fields.catalogueRecordId.length>0;
// A length match cannot establish weld-end compatibility. Use only explicit
// pipe incidence and the existing effective specification for those spans.
export function teeCatalogueFit(routes,connections,p){
 const byId=new Map(routes.map(r=>[r.id,r])),root=byId.get(p.routeId),d=root&&routeDependencies(root);
 const tee=root?.engineering?.[d.attachments.get(p.id)],f=p.fields||{};
 const linkIndex=createEndpointLinkIndex(connections||[]);
 const rows=[['Run 1','runIn',f.odMm,f.wallThicknessMm],['Run 2','runOut',f.odMm,f.wallThicknessMm],['Branch','branch',f.branchOdMm,f.branchWallThicknessMm]].map(([face,role,od,wall])=>{
  const nodeId=tee?.type==='TEE'?tee.ports?.[role]:null,node=nodeId&&routeNode(root,nodeId,d),ends=[];
  if(node)for(const key of endpointLinkClosure(linkIndex,JSON.stringify([root.id,nodeId]))){
   const [rid,nid]=JSON.parse(key),r=byId.get(rid),idx=r&&routeDependencies(r),peer=idx&&routeNode(r,nid,idx);
   if(!peer||Math.hypot(peer.x-node.x,peer.y-node.y,peer.z-node.z)>eps){ends.push(null);continue;}
   for(const sid of idx.incident.get(nid)||[]){
    const seg=r.segments[idx.segments.get(sid)];if(!seg||seg.kind&&seg.kind!=='PIPE')continue;
    const spec=effectivePipeSpecification(r,seg);ends.push({routeId:rid,segmentId:sid,odMm:spec.odMm,wallThicknessMm:spec.wallThicknessMm,odSource:spec.sources?.odMm||'model',wallSource:spec.sources?.wallThicknessMm||'model'});
   }
  }
  const catalogueOdMm=numeric(od),catalogueWallMm=numeric(wall),pipe=ends.length===1?ends[0]:null;
  const mismatch=(a,b)=>numeric(a)&&numeric(b)&&Math.abs(a-b)>eps;
  const status=pipe&&(mismatch(catalogueOdMm,pipe.odMm)||mismatch(catalogueWallMm,pipe.wallThicknessMm))?'CONFLICT':!pipe||!catalogueOdMm||!catalogueWallMm||!numeric(pipe.odMm)||!numeric(pipe.wallThicknessMm)?'UNKNOWN':'MATCH';
  return {face,status,catalogueOdMm,catalogueWallMm,pipe,incidentCount:ends.length};
 });
 const a=tee?.ports?.runIn&&routeNode(root,tee.ports.runIn,d),b=tee?.ports?.runOut&&routeNode(root,tee.ports.runOut,d);
 const placement=a&&b?{installedLengthMm:Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z),nominalLengthMm:numeric(f.length),mode:p.placementMode||'keep'}:null;
 return {rows,placement,ok:rows.every(x=>x.status==='MATCH')};
}
export function teeFitMessage(fit){
 const fmt=x=>numeric(x)?x.toFixed(2)+' mm':'unknown';
 return fit.rows.map(r=>r.face+': catalogue OD '+fmt(r.catalogueOdMm)+', wall '+fmt(r.catalogueWallMm)+'; mating pipe OD '+fmt(r.pipe?.odMm)+', wall '+fmt(r.pipe?.wallThicknessMm)+(r.pipe?' ('+r.pipe.routeId+'/'+r.pipe.segmentId+'; '+r.pipe.odSource+'/'+r.pipe.wallSource+')':' (no unique resolved pipe end)')+'; '+r.status).join(' | ');
}
export function requireTeeCatalogueFit(routes,connections,p){
 if(!isTeeCatalogueReplacement(p)||p.catalogueTeeAction===TEE_REFERENCE)return;
 const f=teeCatalogueFit(routes,connections,p);
 if(!f.ok)throw Error('Tee weld-end dimensions not verified. '+teeFitMessage(f));
}
