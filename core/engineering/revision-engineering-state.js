import {createAuthoredPortIndex} from './authored-port-index.js';
const stableRef=r=>({routeId:r?.routeId??null,nodeId:r?.nodeId??null});
const key=r=>JSON.stringify([r.routeId,r.nodeId]);
// Report authored connections independently of coordinate equality and
// occurrence identities. A dangling endpoint is unresolved, not a connection.
export function revisionConnectionState(model,namespace=''){
 const ports=createAuthoredPortIndex(model),links=new Map();
 for(const l of model.connections||[]){const a=stableRef(l.a),b=stableRef(l.b),ends=[a,b].sort((x,y)=>key(x).localeCompare(key(y))),sourceId=l.id??JSON.stringify(ends),id=namespace?namespace+String(sourceId):sourceId;const row={id,ends,resolved:ends.every(r=>ports.hasNode(r.routeId,r.nodeId)),toleranceMm:l.toleranceMm??null};if(!links.has(id))links.set(id,[]);links.get(id).push(row);}
 return links;
}
export function connectionRevisionChanges(before,after,{independent=false}={}){
 const a=revisionConnectionState(before,independent?'before:':''),b=revisionConnectionState(after,independent?'after:':''),rows=[],counts={added:0,removed:0,modified:0,unchanged:0,ambiguous:0};
 for(const id of new Set([...a.keys(),...b.keys()])){const x=a.get(id)||[],y=b.get(id)||[],status=x.length>1||y.length>1?'ambiguous':!x.length?'added':!y.length?'removed':JSON.stringify(x[0])===JSON.stringify(y[0])?'unchanged':'modified';counts[status]++;if(status!=='unchanged')rows.push({id,status,before:x,after:y});}
 return {counts,rows};
}
// Deliberately exclude transient render diagnostics and timestamps. Include
// authored port references, fixed/locked state and physical authority status.
export function occurrenceEngineeringState(c){const m=c.metadata||{};return {fixed:c.fixed??null,locked:c.locked??null,ports:m.ports??null,portRefs:m.portRefs??null,shellJoint:m.shellJoint??null,equipmentQuantityStatus:m.equipmentQuantityStatus??null,supportHost:m.supportHost??null};}
