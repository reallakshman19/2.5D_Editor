import {circularBend} from './circular-bend.js';
import {routeDependencies,routeNode} from './route-dependencies.js';
import {comparePipeEnds} from './fitting-port-dimensions.js';
import {effectivePipeSpecification} from './connected-pipe-specification.js';
import {preserveStation} from './attachment-station-remap.js';
import {replaceFixedRecords} from '../../editor/fixed-collection-change.js';
import {elevationUnresolved} from '../../editor/route-elevation.js';
import {supportPlateProfile} from './support-plate.js';
import {resolvePipeAttachment,segmentFrame} from './pipe-attachments.js';
const eps=1e-6,dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
const finite=p=>p&&[p.x,p.y,p.z].every(Number.isFinite)&&!elevationUnresolved(p);
const fixed=e=>e?.fixed||e?.locked||e?.payload?.fixed||e?.payload?.locked;
const pipe=s=>s&&(!s.kind||s.kind==='PIPE');
const xyz=p=>({x:p.x,y:p.y,z:p.z});
export const hostedReplacementFamily=t=>t==='ELBOW'||t==='SUPPORT';
// Same-family source replacement. The route and occurrence remain the sole
// authority; no extra insertion, implicit connection or change to restraints.
export function replaceHostedFamily(route,old,next,request){
 const index=routeDependencies(route),i=index.attachments.get(old.id),fail=reason=>({route,warnings:[reason+'; original occurrence retained']});
 const publish=(r,record,warnings)=>({route:{...r,engineering:replaceFixedRecords(r.engineering,[[i,record]])},warnings});
 if(old.type!==next.type||fixed(old)||old.payload?.assemblyId)return fail('Same-family replacement requires an editable independent occurrence');
 if(next.type==='SUPPORT'){
  const g=resolvePipeAttachment(route,old),warnings=[],frame=segmentFrame(route,old.anchor?.segmentId);
  if(!old.anchor||!Number.isFinite(old.anchor.fraction)||old.anchor.fraction<0||old.anchor.fraction>1||!finite(frame?.a)||!finite(frame?.b)||!finite(g.origin)||!g.axis)return fail('Explicit resolved support host and station required');
  if(request.placementMode&&request.placementMode!=='keep')return fail('Support replacement retains its authored host station');
  const {payload}=next;
  const physical=supportPlateProfile({type:'SUPPORT',geometry:{...payload,origin:g.origin}});
  // Other authored profiles remain inspectable, but this operation only
  // certifies the explicit plate profile; unknown source geometry is advisory.
  if(!physical)warnings.push('Replacement support plate dimensions/frame not established; review authored physical profile');
  const record={...next,lastPoint:xyz(g.origin),anchor:{...old.anchor},restraints:old.restraints,geometryStatus:physical?'STATION_MATCHED':'UNRESOLVED'};
  delete record.warning;delete record.placement;if(warnings.length)record.warning=warnings.join('; ');
  return publish(route,record,warnings);
 }
 const {runIn,runOut,center}=old.ports||{},a=routeNode(route,runIn,index),b=routeNode(route,runOut,index),c=routeNode(route,center,index);
 if(![a,b,c].every(finite)||new Set([runIn,runOut,center]).size!==3)return fail('Explicit elbow tangent ports and corner datum required');
 const end=(id)=>{const ids=index.incident.get(id)||[];if(ids.length!==1)return null;const s=route.segments[index.segments.get(ids[0])];if(!pipe(s))return null;const n=routeNode(route,s.from===id?s.to:s.from,index);return finite(n)?{s,n}:null;};
 const l=end(runIn),r=end(runOut);if(!l||!r||l.s.id===r.s.id)return fail('Exactly one authored pipe at each tangent is required');
 const v=next.payload;if(!(Number.isFinite(v.centerToEnd)&&v.centerToEnd>0&&Number.isFinite(v.angle)&&v.angle>0&&Number.isFinite(v.odMm)&&v.odMm>0))return fail('Explicit elbow source angle, OD and centre-to-end required');
 const bend=circularBend(l.n,c,r.n,{centerToEnd:v.centerToEnd,expectedAngle:v.angle,odMm:v.odMm});if(bend.warning)return fail(bend.warning);
 const warnings=[];
 for(const q of [l,r]){const section=effectivePipeSpecification(route,q.s),check=comparePipeEnds(section,v);if(check.conflicts.length)return fail('Adjacent pipe '+check.conflicts.join(' and ')+' differs from replacement');if(!section.odMm)return fail('Adjacent pipe OD unresolved');if(check.unknown.includes('wallThicknessMm'))warnings.push('Mating wall thickness unresolved; physical wall not inferred');}
 // Verify that the old tangents actually lie on the authored pipe axes. An
 // existing oblique or eccentric port cannot be silently snapped to a corner.
 const oldBend=circularBend(l.n,c,r.n,{centerToEnd:dist(a,c)});
 if(oldBend.warning||dist(oldBend.ep1,a)>eps||dist(oldBend.ep2,b)>eps)return fail('Existing tangent geometry is inconsistent with authored corner');
 const move=dist(a,bend.ep1)>eps||dist(b,bend.ep2)>eps;
 const mode=request.placementMode||'keep';
 if(!['keep','centre','auto'].includes(mode))return fail('Elbow replacement supports keep tangents or fixed corner fitting');
 if(move&&mode==='keep')return fail('New takeout differs from existing tangents; choose fixed corner fit');
 if(move){
  const protectedPorts=new Set(request.protectedPorts||[]);
  if(request.hasUnboundRouteComponents||[a,b].some(n=>fixed(n)||protectedPorts.has(n.id)||(index.byNode.get(n.id)||[]).some(id=>id!==old.id))||[l.s,r.s].some(fixed))return fail('Protected or externally bound tangent prevents local fit');
 }
 const nodeEdits=move?[[index.nodes.get(runIn),{...a,...bend.ep1}],[index.nodes.get(runOut),{...b,...bend.ep2}]]:[],nodes=replaceFixedRecords(route.nodes,nodeEdits),draft={...route,nodes};
 const edits=[];
 if(move)for(const q of [l,r]){
  const before=segmentFrame(route,q.s.id),after=segmentFrame(draft,q.s.id);if(!before||!after)return fail('Adjacent pipe degenerate');
  for(const id of index.bySegment.get(q.s.id)||[]){const j=index.attachments.get(id),e=route.engineering[j],f=e.anchor.fraction,point={x:before.a.x+(before.b.x-before.a.x)*f,y:before.a.y+(before.b.y-before.a.y)*f,z:before.a.z+(before.b.z-before.a.z)*f};
   const preserved=preserveStation(e,point,[after.a,after.b],[q.s],'Original station lies within replacement elbow; reattach explicitly');
   if(!preserved.anchor)return fail('Replacement takeout would consume authored attachment '+id);
   edits.push([j,preserved]);
  }
 }
 const record={...next,lastPoint:xyz(c),payload:{...v,radiusMm:bend.radiusMm,centerToEnd:bend.centerToEnd,angle:bend.angle,length:bend.arcLengthMm},geometryStatus:'SPAN_MATCHED',placement:{mode,nominalLengthMm:bend.arcLengthMm,installedLengthMm:bend.arcLengthMm}};
 delete record.warning;if(warnings.length)record.warning=[...new Set(warnings)].join('; ');
 return publish({...draft,engineering:replaceFixedRecords(route.engineering,edits)},record,[...new Set(warnings)]);
}
