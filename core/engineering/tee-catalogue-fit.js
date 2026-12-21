import {createEndpointLinkIndex,endpointLinkClosure} from './endpoint-link-index.js';
import {routeDependencies,routeNode} from './route-dependencies.js';
import {effectivePipeSpecification} from './connected-pipe-specification.js';

export const TEE_REFERENCE='reference-only';
const eps=1e-6;
const numeric=v=>typeof v==='number'&&Number.isFinite(v)&&v>0?v:null;
export const isTeeCatalogueReplacement=p=>p?.component==='TEE'&&typeof p?.fields?.catalogueRecordId==='string'&&p.fields.catalogueRecordId.length>0;
function pipeEnd(route,segment){
 const spec=effectivePipeSpecification(route,segment),sources=spec.sources??{};
 const trace=segment.properties?.custom??{},revision=trace['CATALOGUE-REVISION'];let identity;
 try{identity=JSON.parse(trace['CATALOGUE-IDENTITY']??'null');}catch{}
 const adopted=typeof revision==='string'&&revision.length>0&&identity&&identity.size===spec.size&&identity.schedule===spec.schedule&&
  numeric(identity.odMm)&&identity.odMm===spec.odMm&&numeric(identity.wallThicknessMm)&&identity.wallThicknessMm===spec.wallThicknessMm&&trace['CATALOGUE-RECORD-ID'];
 return {routeId:route.id,segmentId:segment.id,odMm:spec.odMm,wallThicknessMm:spec.wallThicknessMm,
  odSource:sources.odMm||(adopted?'ADOPTED_CATALOGUE':'MODEL'),wallSource:sources.wallThicknessMm||(adopted?'ADOPTED_CATALOGUE':'MODEL'),
  advisoryRecordId:sources.recordId??null,adoptedRecordId:adopted||null,adoptedRevision:adopted?revision:null};
}
function compareWeldEnd(face,od,wall,ends){
 const catalogueOdMm=numeric(od),catalogueWallMm=numeric(wall),pipe=ends.length===1?ends[0]:null;
 const mismatch=(a,b)=>numeric(a)&&numeric(b)&&Math.abs(a-b)>eps;
 const authoritative=pipe&&pipe.odSource!=='PIPE_TABLE'&&pipe.wallSource!=='PIPE_TABLE';
 const conflict=pipe&&((pipe.odSource!=='PIPE_TABLE'&&mismatch(catalogueOdMm,pipe.odMm))||(pipe.wallSource!=='PIPE_TABLE'&&mismatch(catalogueWallMm,pipe.wallThicknessMm)));
 const status=conflict?'CONFLICT':
  !authoritative||!catalogueOdMm||!catalogueWallMm||!numeric(pipe.odMm)||!numeric(pipe.wallThicknessMm)?'UNKNOWN':'MATCH';
 return {face,status,catalogueOdMm,catalogueWallMm,pipe,incidentCount:ends.length};
}
// Catalogue insertion creates an open branch, not a third verified pipe end.
// Manual geometric tees remain available without assigning catalogue identity or mass.
export function requireTeeCatalogueInsertionFit(route,segment,p){
 if(String(p?.component||'').toUpperCase()!=='TEE'||!p.catalogueRecordId)return;
 const host=pipeEnd(route,segment);
 const rows=[compareWeldEnd('Run 1',p.odMm,p.wallThicknessMm,[host]),compareWeldEnd('Run 2',p.odMm,p.wallThicknessMm,[host]),
  compareWeldEnd('Branch',p.branchOdMm,p.branchWallThicknessMm,[])];
 throw Error('Catalogue tee not inserted: weld-end dimensions not verified. An inline insert leaves the branch open. Use a manual geometry tee or replace an existing connected three-port tee. '+teeFitMessage({rows}));
}
// A length match cannot establish weld-end compatibility. Use only explicit
// pipe incidence and distinguish modeled weld dimensions from table advice.
export function teeCatalogueFit(routes,connections,p,context=null){
 const byId=context?.byId??new Map(routes.map(r=>[r.id,r])),root=byId.get(p.routeId),d=root&&routeDependencies(root);
 const tee=root?.engineering?.[d.attachments.get(p.id)],f=p.fields||{};
 const linkIndex=context?.linkIndex??createEndpointLinkIndex(connections||[]),closures=[];
 const rows=[['Run 1','runIn',f.odMm,f.wallThicknessMm],['Run 2','runOut',f.odMm,f.wallThicknessMm],['Branch','branch',f.branchOdMm,f.branchWallThicknessMm]].map(([face,role,od,wall])=>{
  const nodeId=tee?.type==='TEE'?tee.ports?.[role]:null,node=nodeId&&routeNode(root,nodeId,d),ends=[];
  const closure=node?endpointLinkClosure(linkIndex,JSON.stringify([root.id,nodeId])):new Set();closures.push(closure);
  for(const key of closure){
   const [rid,nid]=JSON.parse(key),r=byId.get(rid),idx=r&&routeDependencies(r),peer=idx&&routeNode(r,nid,idx);
   if(!peer||Math.hypot(peer.x-node.x,peer.y-node.y,peer.z-node.z)>eps){ends.push(null);continue;}
   for(const sid of idx.incident.get(nid)||[]){
    const seg=r.segments[idx.segments.get(sid)];if(!seg||seg.kind&&seg.kind!=='PIPE')continue;
    ends.push(pipeEnd(r,seg));
   }
  }
  return compareWeldEnd(face,od,wall,ends);
 });
 for(let i=0;i<closures.length;i++)for(let j=i+1;j<closures.length;j++){
  if([...closures[i]].some(key=>closures[j].has(key))){
   for(const k of [i,j]){rows[k].status='UNKNOWN';rows[k].problem='shared physical endpoint with another tee face';}
  }
 }
 const a=tee?.ports?.runIn&&routeNode(root,tee.ports.runIn,d),b=tee?.ports?.runOut&&routeNode(root,tee.ports.runOut,d);
 const placement=a&&b?{installedLengthMm:Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z),nominalLengthMm:numeric(f.length),mode:p.placementMode||'keep'}:null;
 return {rows,placement,ok:rows.every(x=>x.status==='MATCH')};
}
// SPAN_MATCHED records placement geometry, not current weld fit. Recompute from
// the current snapshot so Undo, reload and linked-end edits need no stored flag.
export function createTeeWeldFitReview(model){
 const routes=model.routes||[],connections=model.connections||[];let context;
 return (routeId,record)=>{
  const fields=record?.payload;
  if(record?.type!=='TEE'||record.geometryStatus!=='SPAN_MATCHED'||!isTeeCatalogueReplacement({component:record.type,fields}))return null;
  context??={byId:new Map(routes.map(r=>[r.id,r])),linkIndex:createEndpointLinkIndex(connections)};
  const fit=teeCatalogueFit(routes,connections,{routeId,id:record.id,fields},context);
  const status=fit.ok?'MATCH':fit.rows.some(row=>row.status==='CONFLICT')?'CONFLICT':'UNKNOWN';
  const headline=status==='MATCH'?'Current modeled tee weld-end dimensions match':status==='CONFLICT'?'Tee weld fit needs review: current pipe dimensions conflict':'Tee weld fit needs review: current dimensions are not verified';
  return {status,fit,message:headline+' | '+teeFitMessage(fit)};
 };
}
export function changedPipeTeeWarnings(model,routeId,segmentIds=null){
 const review=createTeeWeldFitReview(model),warnings=[];
 for(const route of model.routes||[])for(const tee of route.engineering||[]){
  const result=review(route.id,tee);
  if(result&&result.status!=='MATCH'&&result.fit.rows.some(({pipe,status})=>status!=='MATCH'&&pipe?.routeId===routeId&&(!segmentIds||segmentIds.has(pipe.segmentId)))){
   warnings.push(route.id+' / '+tee.id+': '+result.message);
  }
 }
 return warnings;
}
export function teeFitMessage(fit){
 const fmt=x=>numeric(x)?x.toFixed(2)+' mm':'unknown';
 return fit.rows.map(r=>r.face+': catalogue OD '+fmt(r.catalogueOdMm)+', wall '+fmt(r.catalogueWallMm)+'; mating pipe OD '+fmt(r.pipe?.odMm)+', wall '+fmt(r.pipe?.wallThicknessMm)+(r.pipe?' ('+r.pipe.routeId+'/'+r.pipe.segmentId+'; '+r.pipe.odSource+'/'+r.pipe.wallSource+')':' (no unique resolved pipe end)')+'; '+r.status+(r.problem?' ('+r.problem+')':'')+(r.pipe?.advisoryRecordId?' [table reference '+r.pipe.advisoryRecordId+']':'')+(r.pipe?.adoptedRecordId?' [adopted '+r.pipe.adoptedRecordId+' @ '+r.pipe.adoptedRevision.slice(0,12)+']':'')).join(' | ');
}
export function requireTeeCatalogueFit(routes,connections,p){
 if(!isTeeCatalogueReplacement(p)||p.catalogueTeeAction===TEE_REFERENCE)return;
 const f=teeCatalogueFit(routes,connections,p);
 if(!f.ok)throw Error('Tee weld-end dimensions not verified. '+teeFitMessage(f));
}
