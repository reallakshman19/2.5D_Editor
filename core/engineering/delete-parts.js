// Deletes any mix of pipes, fittings, valve sets, supports and steel in one step.
//  - A fitting between two pipes that stay: the pipe closes up. Otherwise the ends stay where they are.
//  - A support goes with the pipe it sits on. A set goes as a whole.
//  - What is left keeps its place; ends that are open now are counted in the message.
import {editTopologyRecord} from '../../editor/local-topology-command.js';
import {CommandTypes} from '../../editor/command-types.js';
import {preparePipeScopeDeletion} from './delete-pipe-scope.js';
import {prepareInlineOwnerDeletion} from './delete-inline-owner.js';
import {fittingRefs} from './legacy-fitting-ports.js';
import {isSteelRoute} from './steel-member-edit.js';
import {partsAgree} from './parts-agree.js';
import {registerNetworkOperation} from './network-transaction.js';
const plural=(n,one,many=one+'s')=>n+' '+(n===1?one:many),keyOf=r=>r.routeId+'\n'+r.nodeId;

export function prepareDeleteParts({command,originals,components,connections,uxmlSource}){
 const work={routes:new Map(originals.map(r=>[r.id,r])),components:new Map(components.map(c=>[c.id,c])),connections,uxmlSource,warnings:[]},wanted=new Map(),loose=[];
 for(const p of command.parts||[]){if(p.routeId&&work.routes.has(p.routeId)){if(!wanted.has(p.routeId))wanted.set(p.routeId,new Set());wanted.get(p.routeId).add(p.id);}else if(work.components.has(p.id))loose.push(p.id);else throw Error('A picked part no longer exists');}
 const take=r=>{for(const x of r.routes||[])work.routes.set(x.id,x);for(const id of r.removedRouteIds||[])work.routes.delete(id);for(const c of r.components||[])work.components.set(c.id,c);for(const id of r.removedComponentIds||[])work.components.delete(id);work.connections=r.connections;if(r.uxmlSource)work.uxmlSource=r.uxmlSource;};
 const state=()=>({originals:[...work.routes.values()],components:[...work.components.values()],connections:work.connections,uxmlSource:work.uxmlSource});
 const before=openEnds({routes:originals,components,connections});let closed=0;
 for(const [routeId,ids] of wanted){
  const start=work.routes.get(routeId),spans=start.segments.filter(s=>ids.has(s.id)),records=(start.engineering||[]).filter(e=>ids.has(e.id));
  if(isSteelRoute(start)){drop(routeId);continue;}
  // The whole line: nothing of it has to be worked out piece by piece.
  if(spans.length===start.segments.length&&(start.engineering||[]).every(e=>ids.has(e.id)||e.anchor&&!e.ports)&&!start.segments.some(s=>s.uxmlSourceId)&&!work.uxmlSource?.projectionIds){drop(routeId);continue;}
  for(const s of spans)take(preparePipeScopeDeletion({command:{routeId,segmentId:s.id,removeHostedSupports:true},...state()}));
  const done=new Set();
  for(const e of records){
   const route=work.routes.get(routeId),now=route?.engineering?.find(x=>x.id===e.id),set=e.payload?.assemblyId;if(!now||set&&done.has(set))continue;if(set)done.add(set);
   const between=betweenPipes(route,now),r=editTopologyRecord(route,{type:CommandTypes.DELETE_PIPE_ATTACHMENT,payload:{id:e.id,heal:between,removeOnHealFailure:true,...bindings(work,routeId)}}).route;
   if(r===route||r.engineering?.some(x=>x.id===e.id))throw Error('This part is fixed and can\'t be deleted: '+e.id);
   if(between&&r.segments.length<route.segments.length)closed++;work.routes.set(routeId,tidy(r,now));
  }
  const left=work.routes.get(routeId);if(left&&!left.segments.length&&!(left.engineering||[]).length)drop(routeId);
 }
 for(const id of loose)if(work.components.has(id))take(prepareInlineOwnerDeletion({command:{ownerId:id,disposition:'retain-open-ends'},...state()}));
 cutLinks();
 const now=originals.filter(r=>work.routes.has(r.id)).map(r=>work.routes.get(r.id)),was=new Map(components.map(c=>[c.id,c])),opened=[...openEnds({routes:now,components:[...work.components.values()],connections:work.connections})].filter(k=>!before.has(k)).length;
 const notes=[...(closed?[plural(closed,'gap')+' in the pipe closed']:[]),...(opened?[plural(opened,'open end')+' now']:[])];
 return {kind:'network',routes:now.filter(r=>!originals.includes(r)),removedRouteIds:originals.filter(r=>!work.routes.has(r.id)).map(r=>r.id),components:[...work.components.values()].filter(c=>was.get(c.id)!==c),removedComponentIds:components.filter(c=>!work.components.has(c.id)).map(c=>c.id),connections:work.connections,warnings:notes,...(work.uxmlSource!==uxmlSource?{uxmlSource:work.uxmlSource}:{})};

 function drop(routeId){
  work.routes.delete(routeId);
  for(const c of [...work.components.values()]){
   const refs=c.metadata?.portRefs||{},own=c.attributes?.ROUTE_ID===routeId||c.metadata?.source?.routeId===routeId,bound=Object.values(refs);
   if(own&&bound.every(r=>r.routeId===routeId)&&c.type==='SUPPORT'){work.components.delete(c.id);continue;}
   if(bound.some(r=>r.routeId===routeId))work.components.set(c.id,{...c,metadata:{...c.metadata,portRefs:Object.fromEntries(Object.entries(refs).filter(([,r])=>r.routeId!==routeId)),detachedSourcePorts:[...(c.metadata.detachedSourcePorts||[]),...Object.entries(refs).filter(([,r])=>r.routeId===routeId).map(([role,r])=>({role,...r,reason:'host line deleted'}))]}});
  }
 }
 function cutLinks(){const nodes=new Map([...work.routes.values()].map(r=>[r.id,new Set(r.nodes.map(n=>n.id))])),touched=new Set(originals.map(r=>r.id)),alive=ref=>!touched.has(ref?.routeId)||nodes.get(ref.routeId)?.has(ref.nodeId);const kept=work.connections.filter(l=>alive(l.a)&&alive(l.b));if(kept.length!==work.connections.length)work.connections=kept;}
}
/** A fitting that has a pipe on both sides of its run, and no branch in use. */
function betweenPipes(route,e){
 if(!e.ports)return false;const set=e.payload?.assemblyId,members=set?route.engineering.filter(x=>x.payload?.assemblyId===set):[e],own=new Set(members.flatMap(x=>Object.values(x.ports||{})));
 return route.segments.filter(s=>own.has(s.from)!==own.has(s.to)).length===2;
}
function bindings(work,routeId){
 const ports=new Set();let unbound=false;for(const l of work.connections)for(const r of [l.a,l.b])if(r?.routeId===routeId)ports.add(r.nodeId);
 for(const c of work.components.values()){const refs=fittingRefs(c);for(const r of refs)if(r.routeId===routeId)ports.add(r.nodeId);if(!refs.length&&(c.attributes?.ROUTE_ID===routeId||c.metadata?.source?.routeId===routeId))unbound=true;}
 return {protectedPorts:[...ports],hasUnboundRouteComponents:unbound};
}
/** Points that only the deleted fitting used go with it. */
function tidy(route,gone){
 const used=new Set([...route.segments.flatMap(s=>[s.from,s.to]),...(route.engineering||[]).flatMap(e=>Object.values(e.ports||{}))]),own=new Set(Object.values(gone.ports||{}));
 return route.nodes.some(n=>own.has(n.id)&&!used.has(n.id))?{...route,nodes:route.nodes.filter(n=>!own.has(n.id)||used.has(n.id))}:route;
}
const openEnds=model=>new Set(partsAgree(model,{steel:false,openEnds:true}).filter(f=>f.kind==='OPEN').map(f=>f.key));
registerNetworkOperation('deleteParts',prepareDeleteParts);
