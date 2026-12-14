// Editor-only advisory relation. Never write ENGINEERING-ATTACHMENT,
// native explicit host candidates or a structural port connection.
import {advisoryOnly,resolveAdvisoryHost,withAdvisoryHost} from '../../core/engineering/advisory-support-association.js';
export const ADVISORY_SUPPORT_HOST='ENGINEERING-ADVISORY-SUPPORT-HOST';
const unique='UNIQUE_GEOMETRIC_CANDIDATE',unresolved='UNRESOLVED';
export function advisorySupportDeclaration(c,routeIndex){
 if(c.type!=='SUPPORT')return null;
 const m=c.metadata||{};
 if(advisoryOnly(c)){
  const route=routeIndex.get(m.advisoryHostRouteId),host=resolveAdvisoryHost(c,route?[route]:[]);
  if(host)return {version:1,status:unique,routeId:host.route.id,segmentId:host.segment.id,fraction:host.fraction};
  return {version:1,status:unresolved};
 }
 if(m.advisoryHostStatus===unresolved&&!c.attributes?.ROUTE_ID&&!m.source?.routeId&&!Object.keys(m.portRefs||{}).length)return {version:1,status:unresolved};
 return null;
}
export function restoreAdvisorySupport(c,raw,hosts){
 if(c.type!=='SUPPORT'||raw===undefined||raw===null)return {component:c};
 let row;try{row=typeof raw==='string'?JSON.parse(raw):raw;}catch{}
 const invalid=()=>({component:withAdvisoryHost(c,null),warning:c.id+': advisory support declaration unresolved; standalone geometry retained'});
 if(row?.version!==1)return invalid();
 if(row.status===unresolved)return {component:withAdvisoryHost(c,null)};
 if(row.status!==unique||typeof row.routeId!=='string'||typeof row.segmentId!=='string'||!Number.isFinite(row.fraction)||row.fraction<0||row.fraction>1)return invalid();
 const r=hosts.get(JSON.stringify([row.routeId,row.segmentId]));
 if(!r||r.segments.length!==1)return invalid();
 const probe={...c,metadata:{...c.metadata,advisoryHostRouteId:r.id,advisoryHostSegmentId:r.segments[0].id}};
 delete probe.metadata.advisoryHostSourceId;
 const host=resolveAdvisoryHost(probe,[r]);
 if(!host)return invalid();
 const length=Math.hypot(host.b.x-host.a.x,host.b.y-host.a.y,host.b.z-host.a.z);
 if(Math.abs(host.fraction-row.fraction)*length>1e-6)return invalid();
 return {component:withAdvisoryHost(c,host)};
}
