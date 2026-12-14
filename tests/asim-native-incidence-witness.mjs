// Independently map editable terminal ownership to downloaded native anchors.
// No proximity or route-name inference, and no import of the export adapter.
const roles={ep1:['EP1','RUN_IN'],runIn:['EP1','RUN_IN'],EP1:['EP1','RUN_IN'],ep2:['EP2','RUN_OUT'],runOut:['EP2','RUN_OUT'],EP2:['EP2','RUN_OUT'],bp:['BRANCH_OUT','BP','TEE_BRANCH_POINT'],branch:['BRANCH_OUT','BP','TEE_BRANCH_POINT'],BRANCH_OUT:['BRANCH_OUT','BP','TEE_BRANCH_POINT']};
const nodeKey=(routeId,nodeId)=>JSON.stringify([routeId,nodeId]);
export function nativeNodeIncidence(model,byOwner,projection){
 const nodes=new Map(),issues=[];
 const bind=(routeId,nodeId,owner,role)=>{
  if(typeof routeId!=='string'||typeof nodeId!=='string'||!roles[role])return;
  const id=projection.get(owner)||owner,k=nodeKey(routeId,nodeId),matches=(byOwner.get(id)||[]).filter(a=>roles[role].includes(a.role));
  if(matches.length!==1){issues.push({id,routeId,nodeId,role,count:matches.length});return;}
  if(!nodes.has(k))nodes.set(k,new Set());nodes.get(k).add(matches[0].id);
 };
 for(const r of model.routes||[]){
  for(const s of r.segments||[]){const owner='route:'+r.id+':seg:'+s.id;bind(r.id,s.from,owner,'EP1');bind(r.id,s.to,owner,'EP2');}
  for(const a of r.engineering||[])for(const [role,nodeId] of Object.entries(a.ports||{}))bind(r.id,nodeId,a.id,role);
 }
 for(const c of model.components||[])for(const [role,ref] of Object.entries(c.metadata?.portRefs||{}))if(ref)bind(ref.routeId,ref.nodeId,c.id,role);
 return {issues,anchorsFor:ref=>[...(nodes.get(nodeKey(ref?.routeId,ref?.nodeId))||[])]};
}
