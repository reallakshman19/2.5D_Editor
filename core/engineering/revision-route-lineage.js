const key=(routeId,segmentId)=>JSON.stringify([routeId,segmentId]);
const list=v=>Array.isArray(v)?v:[];
const valid=v=>v&&typeof v.routeId==='string'&&typeof v.segmentId==='string'&&['split','join'].includes(v.operation);
// Explicit operation ancestry; no geometric nearest-neighbour matching.
export function retainSegmentLineage(segment,routeId,operation){
 const entry={routeId,segmentId:segment.id,operation},prior=list(segment.revisionLineage).filter(valid);
 return {...segment,revisionLineage:prior.some(v=>key(v.routeId,v.segmentId)===key(routeId,segment.id)&&v.operation===operation)?prior:[...prior,entry]};
}
export function routeLineageChanges(before,after){
 const old=new Map();for(const r of before.routes||[])for(const s of r.segments||[])old.set(key(r.id,s.id),s);
 const current=new Set();for(const r of after.routes||[])for(const s of r.segments||[])current.add(key(r.id,s.id));
 const rows=[],seen=new Set();for(const r of after.routes||[])for(const s of r.segments||[])for(const v of list(s.revisionLineage).filter(valid)){const id=key(v.routeId,v.segmentId),target=key(r.id,s.id),dedupe=JSON.stringify([id,target,v.operation]);if(id===target||!old.has(id)||seen.has(dedupe))continue;seen.add(dedupe);rows.push({operation:v.operation,before:{routeId:v.routeId,segmentId:v.segmentId},after:{routeId:r.id,segmentId:s.id},sourceStillPresent:current.has(id)});}
 return rows;
}
