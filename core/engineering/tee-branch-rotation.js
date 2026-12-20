import {fittingRefs} from './legacy-fitting-ports.js';
import {createAttachmentLookup,resolvePipeAttachment} from './pipe-attachments.js';
import {rotatePipeRestraints} from './support-restraints.js';
import {finiteVector,rotateAttachmentProperties,transformPhysicalFields} from './physical-frame-transform.js';
import {rotationTransform} from './network-rigid-transform.js';
import {elevationUnresolved} from '../../editor/route-elevation.js';
import {classifySegmentOrientation} from '../../editor/route-metrics.js';

const key=(...parts)=>JSON.stringify(parts);
const node=(r,n)=>key('node',r,n);
const diff=(a,b)=>({x:a.x-b.x,y:a.y-b.y,z:a.z-b.z});
const len=a=>Math.hypot(a.x,a.y,a.z);
const fixed=x=>x?.fixed===true||x?.locked===true||x?.payload?.fixed===true||x?.payload?.locked===true||/^(NOZZLE|EQUIPMENT)$/.test(x?.type||'');
const tolerance=0.01;

export function prepareTeeBranchRotation({command,originals,components=[],connections=[],localConnections}){
 const reject=reason=>({kind:'network',routes:[],components:[],connections,warnings:[reason+'; original geometry retained']});
 const id=command.routeId,root=originals.find(r=>r.id===id);
 const tee=root?.engineering?.find(a=>a.id===command.teeId&&a.type==='TEE');
 const {runIn,runOut,branch}=tee?.ports??{};
 if(!runIn||!runOut||command.branchPortId!==branch||new Set([runIn,runOut,branch]).size!==3)
  return reject('Choose a tee with an explicit branch port and two separate run ports');
 if(fixed(tee))return reject('Selected tee is fixed or locked');
 const nodes=new Map(originals.flatMap(r=>r.nodes.map(n=>[node(r.id,n.id),n])));
 const first=nodes.get(node(id,runIn)),last=nodes.get(node(id,runOut)),face=nodes.get(node(id,branch));
 if(![first,last,face].every(finiteVector))return reject('Tee ports do not have finite coordinates');
 if([first,last,face].some(elevationUnresolved))return reject('A tee port has unresolved engineering elevation');
 const axis=diff(last,first),l=len(axis),angle=command.angle;
 if(!(l>tolerance)||typeof angle!=='number'||!Number.isFinite(angle)||angle%360===0)
  return reject('A nonzero rotation and distinct run-port coordinates are required');
 const delta=diff(face,first);
 const t=(delta.x*axis.x+delta.y*axis.y+delta.z*axis.z)/(l*l);
 const pivot={x:first.x+t*axis.x,y:first.y+t*axis.y,z:first.z+t*axis.z};
 if(t<=0||t>=1||len(diff(face,pivot))<=tolerance)
  return reject('Tee branch does not resolve to a radial takeoff between the run ports');
 const {point,vector}=rotationTransform(pivot,axis,angle);
 const adj=new Map(),unresolved=new Map(),records=new Map();
 function edge(a,b){
  const token=Symbol();
  for(const [u,v] of [[a,b],[b,a]]){if(!adj.has(u))adj.set(u,[]);adj.get(u).push([v,token]);}
 }
 function bad(k,problem){unresolved.set(k,problem);}
 function ports(h,list){
  for(const k of list)if(nodes.has(k))edge(h,k);else bad(h,'An attached fitting has an unresolved port');
 }
 const strictHost=(rec,lookup)=>{
  const span=lookup.segments.get(rec.anchor?.segmentId),fraction=rec.anchor?.fraction;
  if(!span||!Number.isFinite(fraction)||fraction<0||fraction>1)return null;
  return {span,fraction};
 };
 for(const r of originals){
  const lookup=createAttachmentLookup(r),taps=new Map();
  for(const a of r.engineering??[]){
   if(a===tee)continue;
   const h=key('fitting',r.id,a.id),refs=Object.values(a.ports??{}).map(n=>node(r.id,n));
   const hosted=strictHost(a,lookup),hostSpan=lookup.segments.get(a.anchor?.segmentId);
   records.set(h,{a,r,lookup,refs,hostSpan,hosted});
   if(refs.length)ports(h,refs);
   if(a.anchor?.segmentId&&!hosted){
    bad(h,'An attachment has an unresolved host station');
    if(hostSpan)for(const n of [hostSpan.from,hostSpan.to])bad(node(r.id,n),'An attachment on the moving branch has an unresolved host station');
   }
   if(hosted){
    const {span,fraction}=hosted;
    const station=key('station',r.id,span.id,fraction);
    let stations=taps.get(span.id);if(!stations){stations=new Map();taps.set(span.id,stations);}
    stations.set(fraction,station);
    edge(h,station);
   }
  }
  for(const s of r.segments){
   const a=node(r.id,s.from),b=node(r.id,s.to);
   if(!nodes.has(a)||!nodes.has(b)){for(const k of [a,b])bad(k,'A pipe span has an unresolved endpoint');continue;}
   const ordered=[...(taps.get(s.id)??[])].sort(([x],[y])=>x-y).map(([,k])=>k);
   const chain=[a,...ordered,b];
   for(let i=1;i<chain.length;i++)edge(chain[i-1],chain[i]);
  }
 }
 for(const link of localConnections??connections){
  const a=node(link.a.routeId,link.a.nodeId),b=node(link.b.routeId,link.b.nodeId);
  if(nodes.has(a)&&nodes.has(b))edge(a,b);
  else {bad(a,'A connection leaves the resolved network');bad(b,'A connection leaves the resolved network');}
 }
 const legacy=new Map();
 for(const c of components){
  const refs=fittingRefs(c).map(a=>node(a.routeId,a.nodeId)),h=key('legacy',c.id);
  const source=c.metadata?.source;
  if(!refs.length&&source?.routeId&&source.nodeId)refs.push(node(source.routeId,source.nodeId));
  legacy.set(h,{c,refs,routeId:source?.routeId??c.attributes?.ROUTE_ID??c.metadata?.advisoryHostRouteId});
  if(refs.length)ports(h,refs);
 }
 const seed=node(id,branch),protectedKeys=new Set([node(id,runIn),node(id,runOut)]);
 const seen=new Set([seed]),queue=[[seed,null]];let cycle=false;
 for(let i=0;i<queue.length;i++){
  const [k,parent]=queue[i];
  if(protectedKeys.has(k))return reject('An alternate path reaches a protected tee run port');
  if(unresolved.has(k))return reject(unresolved.get(k));
  for(const [next,token] of adj.get(k)??[]){
   if(token===parent)continue;
   if(seen.has(next))cycle=true;else{seen.add(next);queue.push([next,token]);}
  }
 }
 if(cycle)return reject('The branch contains a closed connection loop');
 const movingByRoute=new Map();
 for(const r of originals){
  const moving=new Set(r.nodes.filter(n=>seen.has(node(r.id,n.id))).map(n=>n.id));
  if(!moving.size)continue;
  if(r.nodes.some(n=>moving.has(n.id)&&elevationUnresolved(n)))return reject('A moving branch node has unresolved engineering elevation');
  if(r.nodes.some(n=>moving.has(n.id)&&(!finiteVector(n)||fixed(n))))return reject('A moving branch node is unresolved, fixed or locked');
  if(r.segments.some(s=>(moving.has(s.from)||moving.has(s.to))&&fixed(s)))return reject('The branch reaches a fixed pipe span');
  if(r.engineering?.some(a=>a!==tee&&!a.anchor?.segmentId&&!Object.values(a.ports??{}).length))
   return reject('An unbound attachment has no exact owner on this route');
  movingByRoute.set(r.id,moving);
 }
 for(const [h,{a}] of records)if(seen.has(h)&&fixed(a))return reject('The branch reaches a fixed fitting or equipment');
 for(const [h,{c,refs,routeId}] of legacy){
  if(seen.has(h)&&fixed(c))return reject('The branch reaches fixed legacy equipment');
  if(!refs.length&&movingByRoute.has(routeId))return reject('A legacy attachment has no exact branch owner');
 }
 function attachment(r,a,lookup,isTee=false){
  const out=structuredClone(a),properties=rotateAttachmentProperties(r,a,resolvePipeAttachment(r,a,lookup),vector);
  if(!isTee&&finiteVector(out.lastPoint))out.lastPoint=point(out.lastPoint);
  if(out.anchor?.offsetMm)out.anchor.offsetMm=vector(out.anchor.offsetMm);
  if(finiteVector(out.branchDirection))out.branchDirection=vector(out.branchDirection);
  if(out.restraints)out.restraints=rotatePipeRestraints(out.restraints,vector);
  transformPhysicalFields(out.payload,point,vector);
  if(Object.keys(properties).length)out.properties={...out.properties,...properties};
  return out;
 }
 const routes=[];
 for(const r of originals){
  const ids=movingByRoute.get(r.id);if(!ids)continue;
  const nextNodes=r.nodes.map(n=>ids.has(n.id)?point(n):n),nextById=new Map(nextNodes.map(n=>[n.id,n]));
  const nextSegments=r.segments.map(s=>ids.has(s.from)||ids.has(s.to)?{...s,orientation:classifySegmentOrientation(nextById.get(s.from),nextById.get(s.to))}:s);
  const lookup=createAttachmentLookup(r),engineering=r.engineering?.map(a=>a===tee||seen.has(key('fitting',r.id,a.id))?attachment(r,a,lookup,a===tee):a);
  routes.push({...r,nodes:nextNodes,segments:nextSegments,...(engineering?{engineering}:{})});
 }
 const moved=[];
 for(const [h,{c}] of legacy)if(seen.has(h)){
  const next=structuredClone(c);
  transformPhysicalFields(next.geometry,point,vector);transformPhysicalFields(next.metadata?.source,point,vector);
  if(next.metadata?.restraints)next.metadata.restraints=rotatePipeRestraints(next.metadata.restraints,vector);
  for(const k of ['squarePos','circleCoord'])if(next.metadata?.[k])next.metadata[k]=point(next.metadata[k]);
  moved.push(next);
 }
 const movedNodes=[],fixedNodes=[],changedSpans=[],changedFittings=[];
 const byRoute=new Map(routes.map(r=>[r.id,r]));
 for(const r of originals){
  const next=byRoute.get(r.id),before=new Map(r.nodes.map(n=>[n.id,n]));
  const changed=new Set((next?.nodes||[]).filter(n=>len(diff(n,before.get(n.id)))>1e-9).map(n=>n.id));
  for(const n of r.nodes)(changed.has(n.id)?movedNodes:fixedNodes).push([r.id,n.id]);
  for(const s of r.segments)if(changed.has(s.from)||changed.has(s.to))changedSpans.push([r.id,s.id]);
  const fittings=new Map((next?.engineering||[]).map(a=>[a.id,a]));
  for(const a of r.engineering||[])if(fittings.has(a.id)&&JSON.stringify(fittings.get(a.id))!==JSON.stringify(a))changedFittings.push([r.id,a.id]);
 }
 const editScope={teeId:tee.id,routeId:id,branchPortId:branch,runPorts:[runIn,runOut],angle,pivot,
  axis:{x:axis.x/l,y:axis.y/l,z:axis.z/l},movedNodes,fixedNodes,changedSpans,changedFittings,movedInline:moved.map(c=>c.id)};
 return {kind:'network',routes,components:moved,connections,warnings:[],editScope};
}
