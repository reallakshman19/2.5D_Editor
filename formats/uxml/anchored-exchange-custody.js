import {canonicalJson,hashText,SCHEMA,FRAME} from '../../vendor/geometry-contract/geometry-contract.mjs';
import {preserveExchange} from './imported-geometry-exchange.js';

// These labels/properties never enter physical boundary generation. Unknown
// attributes remain in the comparison because a custom field may own shape.
const descriptiveKeys=new Set(['TAG','NAME','DESCRIPTION','ISONOTE','MATERIAL','MATERIAL-SPECIFICATION','MATERIAL-SPECIFICATION-EDITION','MATERIAL-GRADE','MATERIAL-SOURCE','MATERIAL-LOCATOR','MATERIAL-AUTHORITY']);
// Snapshot the actual editable projection, not the original record's spelling
// of dimensions, roles or route attributes. Ignore ephemeral generated IDs.
export function exchangeProjectionSignature(c,graph){
 if(!c)return null;
 const points=(c.anchorIds||[]).map(id=>{const a=graph.anchors[id];return a?{role:a.role,point:a.point}:null;}).map(v=>canonicalJson(JSON.parse(JSON.stringify(v)))).sort();
 const {geometryExchange,geometryAssembly,sourceAnnotations,engineeringAttributes,...derived}=c.derived||{};
 return hashText(canonicalJson(JSON.parse(JSON.stringify({type:c.type,points,derived,attributes:Object.fromEntries(Object.entries(c.attributes||{}).filter(([key])=>!descriptiveKeys.has(key)))}))));
}
export function hasAnchoredExchange(c){
 const a=c?.derived?.geometryAssembly,e=c?.derived?.geometryExchange;
 return !!(a?.authority||(!a&&e&&(e.bodies?.length||e.rejectedBodies?.length||e.rejectedExchange||e.schema!==SCHEMA||e.frame!==FRAME||!Array.isArray(e.bodies))));
}
export function captureExchangeProjections(ceg,live,projectionIds){
 const result=[];
 for(const [liveId,sourceId] of projectionIds){
  if(hasAnchoredExchange(ceg.components[sourceId])&&live.components[liveId])
   result.push([liveId,sourceId,exchangeProjectionSignature(live.components[liveId],live)]);
 }
 return result;
}
// A changed projection cannot establish a new relation between arbitrary body
// and engineering ports. Keep historical bytes, publish only current geometry,
// and explain why. A no-op round trip keeps exact source asset/pose and identity.
export function reconcileAnchoredExchange({old,record,live,graph,baseline}){
 if(!hasAnchoredExchange(old))return;
 const exchange=preserveExchange(old.derived.geometryExchange);
 if(baseline&&baseline[1]===old.id&&baseline[2]===exchangeProjectionSignature(live,graph)){
  if(old.derived.geometryAssembly?.authority)record.derived.geometryAssembly=structuredClone(old.derived.geometryAssembly);
  if(exchange)record.derived.geometryExchange=exchange;
  return;
 }
 const warning='Imported explicit body relation to current source anchors/dimensions changed or is unverified; original body retained as historical evidence, not published as current geometry';
 delete record.derived.geometryAssembly;
 delete record.derived.geometryExchange;
 record.derived.geometryExchangeHistorical={warning,...(exchange?{exchange}:{}),...(old.derived.geometryAssembly?{assembly:old.derived.geometryAssembly}:{})};
 record.diagnostics=[...(record.diagnostics||[]),'UXML_EXPLICIT_BODY_RELATION_UNRESOLVED'];
}
