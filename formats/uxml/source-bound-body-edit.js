// Explicit visual/body edits do not imply edits to engineering ports or route
// dimensions. The immutable incoming geometry and typed anchor graph stay in
// the original source record. A changed editable projection invalidates the
// body override instead of moving an engineering connection silently.
import {canonicalJson,makeBody,validateBody} from '../../vendor/geometry-contract/geometry-contract.mjs';
import {exchangeProjectionSignature,hasAnchoredExchange} from './anchored-exchange-custody.js';
import {preserveExchange} from './imported-geometry-exchange.js';
const same=(a,b)=>canonicalJson(a)===canonicalJson(b);
const snapshot=b=>({id:b.id,geometryRef:b.geometryRef,role:b.role,transform:b.transform});
const sourceIndex=new WeakMap();
function indexes(source){
 let i=sourceIndex.get(source);if(!i){i={projection:new Map(source.projectionIds||[]),baseline:new Map((source.exchangeProjections||[]).map(r=>[r[0],r])),edits:new Map((source.bodyEdits||[]).map(r=>[r.liveId,r]))};sourceIndex.set(source,i);}return i;
}
const warning='Explicit body-only edit; engineering anchors and connections retained; edited body-to-port relation not independently established';
function binding(source,live,liveId){
 if(!source)return null;const i=indexes(source),id=i.projection.get(liveId),original=source.graph?.components?.[id],base=i.baseline.get(liveId);
 if(!id||!hasAnchoredExchange(original)||base?.[1]!==id||base[2]!==exchangeProjectionSignature(live.components[liveId],live))return null;
 const exchange=preserveExchange(original.derived.geometryExchange);
 return exchange?.bodies?.length?{id,original,base,exchange}:null;
}
export function sourceBoundBodies(source,live){
 if(!source)return [];
 const rows=[];
 for(const [liveId] of source.exchangeProjections||[]){
  const target=binding(source,live,liveId);if(!target)continue;
  const {id,original,exchange}=target,stored=indexes(source).edits.get(liveId);
  const bodies=applyEdits(exchange.bodies,stored,target.base,liveId,id);
  const anchors=(original.anchorIds||[]).map(a=>source.graph.anchors[a]).filter(Boolean);
  for(const body of bodies)rows.push({liveId,sourceId:id,type:original.type,body,anchors});
 }
 return rows;
}
function applyEdits(bodies,row,base,liveId,sourceId){
 if(!row||row.signature!==base[2]||row.liveId!==liveId||row.sourceId!==sourceId)return bodies;
 const edits=new Map((row.edits||[]).map(e=>[e.original.id,e]));
 return bodies.map(b=>{
  const e=edits.get(b.id);if(!e||!same(e.original,snapshot(b)))return b;
  try{return validateBody({...b,role:e.after.role,transform:e.after.transform});}catch{return b;}
 });
}
export function updateSourceBoundBody(source,live,{liveId,sourceId,expected,pose,role}){
 const target=binding(source,live,liveId);if(!target||target.id!==sourceId)throw Error('Source occurrence or engineering anchor projection changed; reopen the source body editor');
 const original=target.exchange.bodies.find(b=>b.id===expected?.id);
 if(!original)throw Error('Source body no longer exists');
 const rows=source.bodyEdits||[],prior=rows.find(r=>r.liveId===liveId),current=applyEdits(target.exchange.bodies,prior,target.base,liveId,sourceId).find(b=>b.id===original.id);
 if(!same(snapshot(current),expected))throw Error('Source body changed; reload before applying');
 const next=makeBody({...original,role,transform:pose});
 if(same(snapshot(current),snapshot(next)))return source;
 const retained=(prior?.signature===target.base[2]?prior.edits:[]).filter(e=>e.original.id!==original.id);
 if(!same(snapshot(original),snapshot(next)))retained.push({original:snapshot(original),after:snapshot(next)});
 return {...source,bodyEdits:[...rows.filter(r=>r.liveId!==liveId),...(retained.length?[{liveId,sourceId,signature:target.base[2],edits:retained}]:[])]};
}
export function reconcileSourceBodyEdits({source,live,liveId,record}){
 const row=indexes(source).edits.get(liveId);if(!row)return;
 const target=binding(source,live,liveId);
 if(!target||target.id!==row.sourceId||row.signature!==target.base[2]){
  record.derived.geometryBodyEditHistorical={...row,warning:'Body-only edit no longer matches current engineering anchor projection'};
  record.diagnostics=[...(record.diagnostics||[]),'UXML_SOURCE_BODY_EDIT_STALE'];return;
 }
 const bodies=applyEdits(target.exchange.bodies,row,target.base,liveId,target.id);
 if(!bodies.some((b,i)=>!same(snapshot(b),snapshot(target.exchange.bodies[i]))))return;
 // Source-bound assemblies resolve first in the writer; an explicit scoped
 // world-frame body edit supersedes that body representation, not its anchors.
 if(record.derived.geometryAssembly){record.derived.geometryBodyEditOriginalAssembly=record.derived.geometryAssembly;delete record.derived.geometryAssembly;}
 record.derived.geometryExchange={...target.exchange,bodies,warning:[target.exchange.warning,warning].filter(Boolean).join('; ')};
 record.derived.geometryBodyEdits={...row,warning};
 record.diagnostics=[...(record.diagnostics||[]),'UXML_EXPLICIT_BODY_ONLY_EDIT'];
}
