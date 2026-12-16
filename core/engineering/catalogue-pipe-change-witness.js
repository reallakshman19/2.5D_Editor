import {routeRecords} from './network-record-index.js';
import {routeDependencies} from './route-dependencies.js';
import {createEndpointLinkIndex,endpointLinkClosure} from './endpoint-link-index.js';
import {effectivePipeSpecification} from './connected-pipe-specification.js';
import {comparePipeEnds,fittingPortSection} from './fitting-port-dimensions.js';
const key=(r,n)=>JSON.stringify([r,n]),pipe=s=>s&&(!s.kind||s.kind==='PIPE');
const inlineRole={ep1:'runIn',EP1:'runIn',ep2:'runOut',EP2:'runOut',bp:'branch',BRANCH_OUT:'branch'};
// One source-bound preview for exact scope and physical boundary warnings.
// All checks use the FINAL tentative definition, not a mix of old/new pipes.
export function cataloguePipeChangeWitness(before,updates,connections=[],components=[]){
 const original=routeRecords(before),updated=new Map(updates.map(r=>[r.id,r])),after=routeRecords(before.map(r=>updated.get(r.id)||r)),links=createEndpointLinkIndex(connections),rows=[],warnings=[],inline=new Map();
 for(const c of components)for(const [role,ref] of Object.entries(c.metadata?.portRefs||{})){if(!inlineRole[role]||!ref?.routeId||!ref.nodeId)continue;const k=key(ref.routeId,ref.nodeId);if(!inline.has(k))inline.set(k,[]);inline.get(k).push({id:c.id,role:inlineRole[role],type:c.type,values:{...c.attributes,...c.geometry}});}
 for(const r of updates){const old=original.get(r.id),deps=routeDependencies(old);for(const s of r.segments){const prior=old.segments[deps.segments.get(s.id)];if(s===prior||!pipe(s)||!prior)continue;
  const a=effectivePipeSpecification(old,prior),b=effectivePipeSpecification(r,s),ends=[],seen=new Set();
  function add(rid,id,role,target,kind,priorTarget=target){const k=JSON.stringify([rid,id,role,kind]);if(seen.has(k))return;seen.add(k);const x=comparePipeEnds(b,target),p=comparePipeEnds(a,priorTarget);ends.push({routeId:rid,id,role,kind,...x,introduced:x.conflicts.filter(k=>!p.conflicts.includes(k)),target});}
  for(const n of [s.from,s.to])for(const k of endpointLinkClosure(links,key(r.id,n))){const [rid,nid]=JSON.parse(k),q=after.get(rid);if(!q)continue;const d=routeDependencies(q);
   for(const id of d.incident.get(nid)||[]){const p=q.segments[d.segments.get(id)];if(rid===r.id&&id===s.id||!pipe(p))continue;const oldPeer=original.get(rid),oldSegment=oldPeer?.segments[routeDependencies(oldPeer).segments.get(id)];add(rid,id,nid,effectivePipeSpecification(q,p),'pipe',oldSegment?effectivePipeSpecification(oldPeer,oldSegment):null);}
   for(const id of d.byNode.get(nid)||[]){const e=q.engineering[d.attachments.get(id)];for(const [role,node] of Object.entries(e.ports||{}))if(node===nid)add(rid,id,role,fittingPortSection(e.type,role,{...e.payload,...e.properties}),'fitting');}
   for(const e of inline.get(k)||[])add(rid,e.id,e.role,fittingPortSection(e.type,e.role,e.values),'inline');
  }
  rows.push({routeId:r.id,segmentId:s.id,before:a,after:b,ends});
  for(const e of ends){const prefix=r.id+'/'+s.id+' → '+e.routeId+'/'+e.id;if(e.conflicts.length)warnings.push(prefix+': '+e.conflicts.join(', ')+' mismatch'+(e.introduced.length?' (new conflict)':' (existing conflict)')+'; review physical transition');else if(e.unknown.length)warnings.push(prefix+': '+e.unknown.join(', ')+' unresolved at mating end');}
 }}
 return {rows,warnings:[...new Set(warnings)]};
}
