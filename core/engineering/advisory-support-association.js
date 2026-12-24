// Inferred host is an editing hint, never topology or restraint authority.
// Use the same numerical coincidence tolerance as staged source stations.
// No nearest-pipe search across unrelated source occurrences.
import {transformLegacyFitting,fittingRefs} from './legacy-fitting-ports.js';
import {routeDependencies,routeNode,routeSegment} from './route-dependencies.js';
import {rotationTransform} from './network-rigid-transform.js';
import {openElbowCorner} from './delete-inline-owner.js';
const EPS=1e-6;
const finite=p=>p&&[p.x,p.y,p.z].every(Number.isFinite);
const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
const delta=(a,b)=>({x:b.x-a.x,y:b.y-a.y,z:b.z-a.z});
const add=(a,b)=>({...a,x:a.x+b.x,y:a.y+b.y,z:a.z+b.z});
export function advisoryOnly(c){
 return c?.type==='SUPPORT'&&Boolean(c.metadata?.advisoryHostRouteId)&&!c.attributes?.ROUTE_ID&&!c.metadata?.source?.routeId&&!fittingRefs(c).length;
}
/** Parts that are bound to no port and still go with their run: such a support, and an elbow without dimensions at its corner. */
export const followsRun=c=>advisoryOnly(c)||Boolean(openElbowCorner(c));
function station(route,segment,p){
 if(!finite(p)||!['PIPE','LINE'].includes(segment.kind||'PIPE'))return null;
 const deps=routeDependencies(route),a=routeNode(route,segment.from,deps),b=routeNode(route,segment.to,deps);
 if(!finite(a)||!finite(b))return null;
 const d=delta(a,b),l2=d.x*d.x+d.y*d.y+d.z*d.z;
 if(!(l2>EPS*EPS))return null;
 const v=delta(a,p),t=(d.x*v.x+d.y*v.y+d.z*v.z)/l2;
 if(t < -EPS/Math.sqrt(l2)||t > 1+EPS/Math.sqrt(l2))return null;
 const f=Math.max(0,Math.min(1,t)),q=add(a,{x:d.x*f,y:d.y*f,z:d.z*f});
 return distance(q,p)<=EPS?{route,segment,fraction:f,a,b}:null;
}
const sourceSegments=new WeakMap();
function sourceMatches(route,source){
 let index=sourceSegments.get(route);
 if(!index){index=new Map();for(const s of route.segments||[])if(s.uxmlSourceId){const rows=index.get(s.uxmlSourceId)||[];rows.push(s);index.set(s.uxmlSourceId,rows);}sourceSegments.set(route,index);}
 return index.get(source)||[];
}
function candidates(routes,p,segments){
 let found=null;
 for(const r of routes)for(const s of segments(r)){
  if(!s)continue;const hit=station(r,s,p);if(!hit)continue;
  if(found)return null;found=hit;
 }
 return found;
}
export function resolveAdvisoryHost(c,routes){
 if(!advisoryOnly(c))return null;
 const m=c.metadata;
 return candidates(routes.filter(r=>r.id===m.advisoryHostRouteId),c.geometry?.origin,r=>{
  const rows=m.advisoryHostSegmentId?[routeSegment(r,m.advisoryHostSegmentId)]:m.advisoryHostSourceId?sourceMatches(r,m.advisoryHostSourceId):r.segments;
  return (rows||[]).filter(s=>s&&(!m.advisoryHostSourceId||s.uxmlSourceId===m.advisoryHostSourceId));
 });
}
export function withAdvisoryHost(c,host){
 const m={...c.metadata};
 if(host){
  m.advisoryHostRouteId=host.route.id;m.advisoryHostSegmentId=host.segment.id;
  if(host.segment.uxmlSourceId)m.advisoryHostSourceId=host.segment.uxmlSourceId;else delete m.advisoryHostSourceId;
  m.advisoryHostFraction=host.fraction;m.advisoryHostStatus='UNIQUE_GEOMETRIC_CANDIDATE';
 }else{
  delete m.advisoryHostRouteId;delete m.advisoryHostSegmentId;delete m.advisoryHostFraction;
  m.advisoryHostStatus='UNRESOLVED';
 }
 const before=c.metadata||{};
 return Object.keys(m).length===Object.keys(before).length&&Object.entries(m).every(([k,v])=>Object.is(v,before[k]))?c:{...c,metadata:m};
}
function nextHost(before,routes,p,command){
 const source=before.segment.uxmlSourceId,id=before.segment.id;
 // Unchanged route and stable segment take precedence over copied source IDs.
 const exact=candidates(routes.filter(r=>r.id===before.route.id),p,r=>[routeSegment(r,id)].filter(s=>s&&(!source||s.uxmlSourceId===source)));
 if(exact)return exact;
 const relevant=r=>r.id===before.route.id||command.type==='splitRoute'&&r.id===command.newRouteId||command.type==='joinRoutes'&&r.id===command.a?.routeId;
 return candidates(routes.filter(relevant),p,r=>source?sourceMatches(r,source):[routeSegment(r,id)]);
}
function sameSegmentEndpoints(before,routes){
 const next=routes.find(r=>r.id===before.route.id),s=next&&routeSegment(next,before.segment.id);
 if(!s||s.from!==before.segment.from||s.to!==before.segment.to)return null;
 const a=routeNode(next,s.from),b=routeNode(next,s.to);
 return finite(a)&&finite(b)?{a,b}:null;
}
function provedHostMotion(before,routes,command){
 const endpoints=sameSegmentEndpoints(before,routes);if(!endpoints)return null;
 const {a,b}=endpoints;
 if(command.type==='rotateNodes'){
  const t=rotationTransform(command.pivot,command.axis,Number(command.angle));
  // The segment must undergo the requested rigid transform at both ends.
  // A stationary segment on the rotation axis is not evidence of movement.
  if(distance(a,before.a)<=EPS&&distance(b,before.b)<=EPS)return null;
  return distance(t.point(before.a),a)<=EPS&&distance(t.point(before.b),b)<=EPS?t:null;
 }
 const da=delta(before.a,a),db=delta(before.b,b);
 return distance(da,db)<=EPS&&Math.hypot(da.x,da.y,da.z)>EPS?{point:p=>finite(p)?add(p,da):p}:null;
}
export function reconcileMovedSupport(before,next,routes){
 if(!advisoryOnly(before)||!finite(before.geometry?.origin)||!finite(next.geometry?.origin)||distance(before.geometry.origin,next.geometry.origin)<=EPS)return {component:next,warnings:[]};
 const host=resolveAdvisoryHost(next,routes);
 return {component:withAdvisoryHost(next,host),warnings:host?[]:['Support '+next.id+': advisory host unresolved after independent movement; edited position retained.']};
}
// Called inside the existing atomic route/network transaction, after geometry
// preparation but before publication. Failure to prove custody never stops an edit.
export function reconcileAdvisorySupports(capture,result){
 if(capture.command.type==='copyNetwork'||(!result.routes?.length&&!result.removedRouteIds?.length)||!(capture.components||[]).some(followsRun))return result;
 const removed=new Set(result.removedRouteIds||[]),changed=new Map((result.routes||[]).map(r=>[r.id,r]));
 const originalIds=new Set(capture.originals.map(r=>r.id));
 const after=[...capture.originals.filter(r=>!removed.has(r.id)).map(r=>changed.get(r.id)||r),...(result.routes||[]).filter(r=>!originalIds.has(r.id))];
 const updates=new Map((result.components||[]).map(c=>[c.id,c])),warnings=[...(result.warnings||[])],deleted=new Set(result.removedComponentIds||[]);
 for(const c of capture.components||[]){
  const corner=deleted.has(c.id)?null:openElbowCorner(c);
  if(corner){
   const at=changed.get(corner.routeId)?.nodes?.find(n=>n.id===corner.nodeId),next=updates.get(c.id)||c;
   if(finite(at)&&!(finite(next.geometry?.origin)&&distance(at,next.geometry.origin)<=EPS)){const p={x:at.x,y:at.y,z:at.z};updates.set(c.id,{...next,geometry:{...next.geometry,origin:p},metadata:{...next.metadata,source:{...next.metadata.source,point:p}}});}
   continue;
  }
  if(!advisoryOnly(c)||deleted.has(c.id)||(!changed.has(c.metadata.advisoryHostRouteId)&&!removed.has(c.metadata.advisoryHostRouteId)))continue;
  const old=resolveAdvisoryHost(c,capture.originals),fixed=c.fixed===true||c.locked===true||c.metadata?.fixed===true||c.metadata?.locked===true;
  let next=updates.get(c.id)||c;
  if(!old||fixed)next=c;
  else if(['moveBranch','rotateNodes','nodeEdit'].includes(capture.command.type)&&next===c){
   const motion=provedHostMotion(old,after,capture.command);
   if(motion){
    next=transformLegacyFitting(c,motion.point,motion.vector);
    const i=warnings.indexOf('Unbound inline component '+c.id+' retained; exact branch ownership unavailable');if(i>=0)warnings.splice(i,1);
   }
  }
  const command=capture.command.type==='splitRoute'?{...capture.command,newRouteId:result.activeRouteId}:capture.command;
  const host=old&&nextHost(old,after,next.geometry?.origin,command);
  const out=withAdvisoryHost(next,host);
  if(!host)warnings.push('Support '+c.id+': advisory host unresolved; physical position retained. Rehost explicitly.');
  else if(fixed&&updates.has(c.id))warnings.push('Support '+c.id+': explicit fixed/locked position retained.');
  if(out!==c)updates.set(c.id,out);else updates.delete(c.id);
 }
 return {...result,components:[...updates.values()],warnings:[...new Set(warnings)]};
}
