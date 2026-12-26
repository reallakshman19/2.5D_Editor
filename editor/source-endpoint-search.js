import {branchPortOccupied} from '../core/engineering/branch-port-connection.js';
import {branchPortRole} from '../core/engineering/route-attachment-ports.js';

// Explicit endpoint search uses authoritative route nodes, not a capped
// nearest-segment query. Cache only immutable route objects, lazily on demand.
const endpointsByRoute=new WeakMap();
const finite=p=>p&&[p.x,p.y,p.z].every(Number.isFinite);
const key=(routeId,nodeId)=>JSON.stringify([routeId,nodeId]);
function endpoints(route){
 const cached=endpointsByRoute.get(route);if(cached)return cached;
 const nodes=new Map(route.nodes.map(n=>[n.id,n])),eligible=new Set(),branches=new Map();
 for(const s of route.segments){
  const a=nodes.get(s.from),b=nodes.get(s.to);
  if(!finite(a)||!finite(b)||Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)===0)continue;
  eligible.add(a.id);eligible.add(b.id);
 }
 for(const record of route.engineering||[]){
  const role=branchPortRole(record),nodeId=role&&record.ports?.[role];
  if(nodeId&&finite(nodes.get(nodeId))){eligible.add(nodeId);branches.set(nodeId,record);}
 }
 const result=[...eligible].map(id=>({node:nodes.get(id),branch:branches.get(id)}));
 endpointsByRoute.set(route,result);return result;
}
export function findSourceEndpoints(routes,sourceRouteId,point,tolerance,{connections=[]}={}){
 if(!finite(point)||!Number.isFinite(tolerance)||tolerance<0||tolerance>25)throw Error('Enter a finite source point and connection tolerance from 0 to 25 mm');
 const hits=[];
 for(const route of routes){
  if(route.id===sourceRouteId)continue;
  for(const {node:n,branch} of endpoints(route)){
   const gap=Math.hypot(n.x-point.x,n.y-point.y,n.z-point.z);
   if(gap>tolerance||branch&&branchPortOccupied(route,n.id,connections))continue;
   const line=route.spec?.pipeline||route.spec?.pipelineRef,port=branch?branch.type+' branch outlet':n.id;
   hits.push({routeId:route.id,nodeId:n.id,gap,key:key(route.id,n.id),kind:branch?'branch':'pipe',
    label:[line||route.id,port,'X '+n.x+' Y '+n.y+' EL '+n.z,'gap '+gap.toFixed(3)+' mm'].join(' · ')});
  }
 }
 return hits.sort((a,b)=>a.gap-b.gap||a.key.localeCompare(b.key));
}
