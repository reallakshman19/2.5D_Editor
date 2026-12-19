import {routeDependencies,routeNode,routeSegment} from './route-dependencies.js';
import {preserveStation} from './attachment-station-remap.js';
import {effectivePipeSpecification} from './connected-pipe-specification.js';
import {resolveCatalogueOutlet} from './catalogue-branch-outlet.js';
import {nominalSizeToDn} from './nominal-size.js';
import {replacePipeFitting} from './replace-pipe-fitting.js';
import {fittingRefs} from './legacy-fitting-ports.js';
import {PCD_REVISION} from '../../data/catalogue/source-pin.js';

import {REDUCER_LOCAL_CENTRE} from './reducer-fit-mode.js';
const eps=1e-6;
const sub=(a,b)=>({x:a.x-b.x,y:a.y-b.y,z:a.z-b.z});
const mul=(v,k)=>({x:v.x*k,y:v.y*k,z:v.z*k});
const offset=(a,d)=>({...a,x:a.x+d.x,y:a.y+d.y,z:a.z+d.z});
const dot=(a,b)=>a.x*b.x+a.y*b.y+a.z*b.z;
const mag=v=>Math.hypot(v.x,v.y,v.z);
const locked=v=>v?.fixed||v?.locked||v?.payload?.fixed||v?.payload?.locked||v?.properties?.fixed||v?.properties?.locked;
const usable=n=>n&&[n.x,n.y,n.z].every(Number.isFinite)&&n.elevationBasis!=='UNRESOLVED';
const dn=v=>nominalSizeToDn(v)??(/^\d+$/.test(String(v))?Number(v):null);
const sourceSize=(spec,size,schedule)=>dn(spec.size)>0&&dn(spec.size)===dn(size)&&
 typeof schedule==='string'&&schedule.length>0&&String(spec.schedule).trim().toUpperCase()===schedule.trim().toUpperCase();
const same=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=eps;

export function prepareLocalCentreReducer(capture){
 const refuse=reason=>{throw Error('Local reducer centre fit refused: '+reason);};
 const {command,originals,components=[],connections=[],localConnections=connections}=capture;
 const p=command.payload,f=p.fields||{},route=originals.find(r=>r.id===command.routeId);
 if(!route||locked(route)||p.hasUnboundRouteComponents)refuse('route is missing, locked or has an unbound component');
 const d=routeDependencies(route),old=route.engineering?.[d.attachments.get(p.id)];
 if(p.component!=='REDUCER'||old?.type!=='REDUCER'||old.closure||old.anchor||locked(old)||old.payload?.assemblyId||p.assembly||
 !/^CONC(?:ENTRIC)?$/i.test(f.subtype)||!/^CONC(?:ENTRIC)?$/i.test(old.payload?.subtype||''))refuse('only an unlocked, standalone concentric reducer is supported');
 if(f.revision!==PCD_REVISION||f.provenance!=='pipe-component-data'||!f.catalogueSource||
 !/^REDUCER\|CONCENTRIC\|/.test(f.catalogueRecordId||''))refuse('select the exact pinned concentric reducer record');
 const ports=old.ports||{},a=routeNode(route,ports.runIn,d),b=routeNode(route,ports.runOut,d);
 if(Object.keys(ports).length!==2||!usable(a)||!usable(b)||locked(a)||locked(b))refuse('two unlocked run faces with resolved coordinates are required');
 const moving=new Set([a.id,b.id]),linked=ref=>ref?.routeId===route.id&&moving.has(ref.nodeId);
 if((p.protectedPorts||[]).some(id=>moving.has(id))||localConnections.some(l=>linked(l.a)||linked(l.b)))refuse('a reducer face is linked or protected');
 for(const c of components){
  const refs=fittingRefs(c),owner=c.attributes?.ROUTE_ID||c.metadata?.source?.routeId;
  if(refs.some(linked)||!refs.length&&owner===route.id)refuse('a reducer face is externally owned or the route has an unbound component');
 }
 if(route.engineering.some(e=>e!==old&&Object.values(e.ports||{}).some(id=>moving.has(id))))refuse('another fitting owns a reducer face');
 const adjacent=n=>{
  const ids=d.incident.get(n.id)||[],s=ids.length===1&&routeSegment(route,ids[0],d);
  if(!s||locked(s)||s.kind&&s.kind!=='PIPE')return null;
  const other=routeNode(route,s.from===n.id?s.to:s.from,d);return usable(other)?{s,other}:null;
 };
 const left=adjacent(a),right=adjacent(b);
 if(!left||!right||left.s.id===right.s.id)refuse('one unlocked, straight pipe is required on each side');
 const delta=sub(b,a),oldLength=mag(delta),L=f.length;
 if(!(oldLength>eps&&Number.isFinite(L)&&L>eps))refuse('known positive installed and catalogue lengths are required');
 const u=mul(delta,1/oldLength),ahead=v=>{const extent=dot(v,u);return extent>eps&&mag(sub(v,mul(u,extent)))<=eps;};
 if(!ahead(sub(a,left.other))||!ahead(sub(right.other,b)))refuse('the two adjacent pipes must be collinear and forward');
 const D=f.odMm,t=f.wallThicknessMm,D2=f.reducerSmallOdMm,t2=f.reducerSmallWallThicknessMm;
 const inlet=effectivePipeSpecification(route,left.s),outlet=effectivePipeSpecification(route,right.s);
 if(![D,t,D2,t2].every(Number.isFinite)||!(D>D2&&D2>0&&t>0&&t<D/2&&t2>0&&t2<D2/2)||
 !sourceSize(inlet,f.size,f.schedule)||!sourceSize(outlet,f.branchSize,f.smallSchedule)||
 !same(inlet.odMm,D)||!same(inlet.wallThicknessMm,t)||!same(outlet.odMm,D2)||!same(outlet.wallThicknessMm,t2))refuse('both pipe sizes, schedules, ODs and walls must match the selected fitting mating ends');
 const shift=mul(u,(oldLength-L)/2),newA=offset(a,shift),newB=offset(b,mul(shift,-1));
 if(!usable(newA)||!usable(newB)||!ahead(sub(newA,left.other))||!ahead(sub(right.other,newB))||!same(mag(sub(newB,newA)),L))refuse('the fit would collapse or reverse an adjacent pipe');
 const nodes=route.nodes.map(n=>n.id===a.id?newA:n.id===b.id?newB:n),moved={...route,nodes},movedIndex=routeDependencies(moved);
 const checkOlets=[],adjusted=route.engineering.map(e=>{
  if(e===old)return e;
  const host=[left.s,right.s].find(s=>s.id===e.anchor?.segmentId);
  if(!host)return e;
  const fraction=e.anchor.fraction;
  if(!['SUPPORT','OLET'].includes(e.type)||!Number.isFinite(fraction)||fraction<0||fraction>1||
    e.type==='SUPPORT'&&Object.keys(e.ports||{}).length)refuse('unsupported or unresolved attachment '+e.id);
  const start=routeNode(route,host.from,d),end=routeNode(route,host.to,d);
  const fixed=offset(start,mul(sub(end,start),fraction));
  const candidate=preserveStation(e,fixed,[routeNode(moved,host.from,movedIndex),routeNode(moved,host.to,movedIndex)],[host],'Station leaves its host');
  if(!candidate.anchor)refuse('attachment '+e.id+' cannot stay at its world station');
  if(e.type==='OLET'){
   const prior=resolveCatalogueOutlet(route,e,d);
   if(!prior.equipmentJoint)refuse('outlet '+e.id+' was already unresolved');
   checkOlets.push({id:e.id,prior});
  }
  // lastPoint on an olet is the physical shell surface root, not the axis.
  return {...e,anchor:candidate.anchor};
 });
 const remapped={...moved,engineering:adjusted},index=routeDependencies(remapped);
 for(const {id,prior} of checkOlets){
  const next=resolveCatalogueOutlet(remapped,adjusted[index.attachments.get(id)],index);
  if(!next.equipmentJoint||mag(sub(prior.ep1,next.ep1))>eps||mag(sub(prior.ep2,next.ep2))>eps)refuse('outlet '+id+' would lose its saddle or move');
 }
 // No metadata-only fallback. The exact same scoped preparation serves preview
 // and commit. The source mass remains a reference on this new operation.
 const fields={...f,reducerAxis:u,dryMassKg:undefined},base=replacePipeFitting(remapped,{...p,fields,retainDimensions:false,placementMode:'keep'});
 const fitted=base.route.engineering[d.attachments.get(old.id)],payload={...fitted.payload};
 delete payload.dryMassKg;
 const {warning,...clean}=fitted;
 const record={...clean,payload,geometryStatus:'SPAN_MATCHED',placement:{mode:REDUCER_LOCAL_CENTRE,nominalLengthMm:L,installedLengthMm:mag(sub(newB,newA))}};
 const engineering=base.route.engineering.map(e=>e.id===old.id?record:e);
 return {kind:'network',routes:[{...base.route,engineering}],components:[],connections,
  warnings:['Local centre fit kept attachment stations and adjacent far ends fixed. Verify supplier mating details before fabrication.']};
}
