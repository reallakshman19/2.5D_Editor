// Typed native topology records, not a replay of the original XML. Preserve
// their exact values only while the live editable projection is unchanged.
// Source-only analysis datums remain distinct from generated live constraints.
import {canonicalJson,hashText} from '../../vendor/geometry-contract/geometry-contract.mjs';
import {canonicalizeNativeUnits} from './native-unit-authority.js';
const sections=['anchors','ports','segments','supports'];
const keys=['anchorIds','portIds','segmentIds','supportIds'];
const copy=x=>structuredClone(x);
const clean=x=>JSON.parse(JSON.stringify(x));
export function captureNativeTopology(adapter){
 if(adapter.sourceTopologyAdapter){adapter=copy(adapter.sourceTopologyAdapter);canonicalizeNativeUnits(adapter);}
 const rows=[];
 for(const section of sections)for(const row of adapter[section]||[])rows.push([section,copy(row)]);
 for(const c of adapter.components||[])rows.push(['component',{id:c.id,refs:Object.fromEntries(keys.filter(k=>Object.hasOwn(c,k)).map(k=>[k,copy(c[k])])),...(Object.hasOwn(c.derived||{},'engineeringTopologyLinks')?{links:copy(c.derived.engineeringTopologyLinks)}:{})}]);
 return rows;
}
export function editableTopologySignature(graph){
 const components=Object.entries(graph.components||{}).map(([id,c])=>{
  // Explicit body edits are external to the live engineering graph. A change
  // in dimensions, type, attributes, geometry, ownership, or connection makes
  // this certificate stale; no original topology is restored over that edit.
  const {geometryExchange,geometryAssembly,geometryBodyEdits,geometryBodyEditHistorical,engineeringAttributes,...derived}=c.derived||{};
  return [id,c.type,c.anchorIds,c.attributes,derived];
 });
 const anchors=Object.entries(graph.anchors||{}).map(([id,a])=>[id,a.role,a.point,a.connectedTo]);
 return hashText(canonicalJson(clean([components,anchors,graph.topologyLinks||[]])));
}
export function certifyNativeTopology(source,live){
 return source?.nativeTopologySignature&&source.nativeTopologySignature===editableTopologySignature(live)&&Array.isArray(source.graph?.nativeTopologySource)&&!contradictoryNativePorts(source.graph.nativeTopologySource).length?source.graph.nativeTopologySource:null;
}
export function restoreNativeTopology(adapter,rows){
 if(!Array.isArray(rows))return adapter;
 const current=new Map(adapter.components.map(c=>[c.id,c])),source=new Map(rows.filter(r=>r[0]==='component').map(([,r])=>[r.id,r]));
 if(current.size!==source.size||[...source.keys()].some(id=>!current.has(id)))return adapter;
 const restored={...adapter};
 for(const section of sections)restored[section]=rows.filter(r=>r[0]===section).map(([,r])=>copy(r));
 restored.components=[...source.keys()].map(id=>{
  const c=current.get(id);
  const record=source.get(c.id),next={...c,derived:{...c.derived}};
  for(const k of keys){delete next[k];if(Object.hasOwn(record.refs,k))next[k]=copy(record.refs[k]);}
  delete next.derived.engineeringTopologyLinks;
  if(Object.hasOwn(record,'links'))next.derived.engineeringTopologyLinks=copy(record.links);
  return next;
 });
 return restored;
}

// A native port may only designate its own unique source anchor. Preserve the
// contradictory record as source evidence, not as a live connectivity claim.
export function contradictoryNativePorts(rows){
 const anchors=new Map();
 for(const [kind,a] of rows)if(kind==='anchors'){if(anchors.has(a.id))anchors.set(a.id,null);else anchors.set(a.id,a);}
 return rows.filter(([kind,p])=>kind==='ports'&&(!p.anchorId||anchors.get(p.anchorId)?.componentId!==p.componentId)).map(([,p])=>({record:copy(p),message:p.id+': native port anchor is absent, ambiguous or belongs to a different occurrence'}));
}
