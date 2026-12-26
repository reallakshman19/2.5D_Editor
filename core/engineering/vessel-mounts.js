import {crownNozzlePlacement,normalizeVesselHeads,saddlePlacement,vesselFrame,
 vAdd,vDot,vLength,vScale,vSub,vUnit,VESSEL_EPS} from './vessel-profile.js';
import {routeRecords,connectionRecords,componentRecords} from './network-record-index.js';
import {routeDependencies,routeNode,recordLocalRouteChange} from './route-dependencies.js';
import {nozzleBindingWarning} from './authored-nozzle.js';
import {fittingRefs} from './legacy-fitting-ports.js';
import {replaceFixedRecords} from '../../editor/fixed-collection-change.js';

export const isVesselMount=c=>['HEAD_CROWN','SADDLE'].includes(c?.metadata?.vesselMount?.kind);
export const vesselOwnerId=c=>c?.type==='EQUIPMENT-SHELL'?c.id:c?.metadata?.vesselMount?.vesselId;
const locked=c=>c?.locked===true||c?.fixed===true;
const required=(v,label)=>{const out=String(v??'').trim();if(!out)throw Error('Enter '+label);return out;};
const cleanMount=(shell,kind,input)=>kind==='HEAD_CROWN'?
 {kind,vesselId:shell.id,side:input.side,projectionMm:input.projectionMm}:
 {kind,vesselId:shell.id,stationMm:input.stationMm,azimuthDeg:input.azimuthDeg};

function axialNozzle(shell,prior,p){
 const id=prior?.id||required(p.childId,'nozzle ID'),tag=required(p.tag??prior?.label,'nozzle tag');
 const mount=cleanMount(shell,'HEAD_CROWN',p.mount??prior.metadata.vesselMount);
 const odMm=p.odMm??prior?.geometry?.odMm,wallThicknessMm=p.wallThicknessMm??prior?.geometry?.wallThicknessMm;
 const {root,face}=crownNozzlePlacement(shell,mount,odMm,wallThicknessMm);
 return {...prior,id,type:'NOZZLE',label:tag,fixed:true,geometry:{origin:face,ep1:root,ep2:face,odMm,wallThicknessMm},
  attributes:{...prior?.attributes,'EQUIPMENT-ID':shell.attributes?.['EQUIPMENT-ID'],'NOZZLE-TAG':tag,...(p.size?{SIZE:String(p.size)}:{})},
  metadata:{...prior?.metadata,nozzleDefinition:'face-axis-v1',vesselMount:mount,source:prior?.metadata?.source||{kind:'user-authored-head-nozzle'}}};
}

function saddle(shell,prior,p){
 const id=prior?.id||required(p.childId,'saddle ID'),tag=required(p.tag??prior?.label,'saddle tag');
 const mount=cleanMount(shell,'SADDLE',p.mount??prior.metadata.vesselMount),hardware=p.hardware??prior?.metadata?.saddleHardware;
 const {widthMm,thicknessMm,wrapDeg,densityKgM3=null}=hardware||{};
 const sourceRef=required(hardware?.sourceRef,'saddle hardware drawing or record reference');
 if(densityKgM3!==null&&!(Number.isFinite(densityKgM3)&&densityKgM3>0))throw Error('Saddle density must be positive or left unspecified');
 const data={widthMm,thicknessMm,wrapDeg,densityKgM3,sourceRef};
 const shape=saddlePlacement(shell,mount,data);
 const a={...prior?.attributes,'SUPPORT-NAME':tag,'SUPPORT-KIND':'VESSEL-SADDLE','EQUIPMENT-ID':shell.attributes?.['EQUIPMENT-ID'],'SADDLE-HARDWARE-REF':sourceRef};
 if(densityKgM3!==null)a['MATERIAL-DENSITY-KG-M3']=densityKgM3;else delete a['MATERIAL-DENSITY-KG-M3'];
 return {...prior,id,type:'SUPPORT',label:tag,fixed:true,attributes:a,
  geometry:{origin:shape.origin,supportProfile:'VESSEL_SADDLE',vesselSaddle:shape},
  metadata:{...prior?.metadata,vesselMount:mount,saddleHardware:data,source:prior?.metadata?.source||{kind:'user-authored-vessel-saddle'}}};
}

function componentRowsByVessel(rows,id){return rows.filter(c=>isVesselMount(c)&&c.metadata.vesselMount.vesselId===id);}
function ensureCompatibleMounts(rows,shell){
 const children=componentRowsByVessel(rows,shell.id),heads=new Set(),saddles=[];
 for(const c of children){
  const mount=c.metadata.vesselMount;
  if(mount.kind==='HEAD_CROWN'){
   if(heads.has(mount.side))throw Error('Only one centered axial nozzle can occupy the '+mount.side.toLowerCase()+' head');
   heads.add(mount.side);
  }else saddles.push(c);
 }
 saddles.sort((a,b)=>a.metadata.vesselMount.stationMm-b.metadata.vesselMount.stationMm);
 for(let i=1;i<saddles.length;i++){
  const a=saddles[i-1].metadata,b=saddles[i].metadata;
  if(b.vesselMount.stationMm-a.vesselMount.stationMm<(a.saddleHardware.widthMm+b.saddleHardware.widthMm)/2-VESSEL_EPS){
   throw Error('Saddle hardware stations overlap on the vessel');
  }
 }
}

function followBoundFace(model,routes,before,after,release,warnings,allowedBound){
 const ref=before.metadata.portRefs?.EP2;
 if(!ref)return after;
 const old=before.geometry,g=after.geometry;
 const moved=vLength(vSub(g.ep2,old.ep2))>VESSEL_EPS,dims=g.odMm!==old.odMm||g.wallThicknessMm!==old.wallThicknessMm;
 const axis=vUnit(vSub(g.ep2,g.ep1)),turned=vDot(axis,vUnit(vSub(old.ep2,old.ep1)))<1-1e-8;
 if(release&&(moved||dims||turned)){
  const metadata={...after.metadata};delete metadata.portRefs;
  warnings.push('Released pipe face for '+before.id);
  return {...after,metadata};
 }
 if(dims||turned)throw Error('Nozzle '+before.id+' changes its bound weld dimensions or approach axis. Explicitly release the pipe first.');
 if(!moved)return after;
 const r=routes.get(ref.routeId),node=r&&routeNode(r,ref.nodeId),d=r&&routeDependencies(r);
 const ids=d?.incident.get(ref.nodeId)||[];
 const linked=(connectionRecords(model.connections).get(ref.routeId)||[]).some(c=>[c.a,c.b].some(end=>end.routeId===ref.routeId&&end.nodeId===ref.nodeId));
 const owners=(allowedBound.get(ref.routeId)||[]).filter(c=>c.id!==before.id&&fittingRefs(c).some(end=>end.nodeId===ref.nodeId&&end.routeId===ref.routeId));
 if(!node||ids.length!==1||d.byNode.has(ref.nodeId)||linked||owners.length||locked(node)||locked(r)||
   vLength(vSub(node,old.ep2))>VESSEL_EPS||nozzleBindingWarning(before,r)){
  throw Error('Nozzle '+before.id+' requires a unique movable straight pipe end at the current face');
 }
 const s=r.segments[d.segments.get(ids[0])],atStart=s.from===node.id,far=routeNode(r,atStart?s.to:s.from,d);
 if(s.kind&&s.kind!=='PIPE'||locked(s)||locked(s.properties))throw Error('The adjoining pipe is locked or is outside the supported straight-pipe scope');
 const extension=vSub(far,g.ep2),along=vDot(extension,axis);
 if(along<1||vLength(vSub(extension,vScale(axis,along)))>VESSEL_EPS)throw Error('The new nozzle face would offset, reverse or consume the adjoining pipe');
 const nearNext={...node,...g.ep2},p=atStart?nearNext:far,q=atStart?far:nearNext;
 const oldStart=atStart?node:far,oldEnd=atStart?far:node,span=vSub(q,p),length=vLength(span);
 const changes=[];
 for(const id of d.bySegment.get(s.id)||[]){
  const i=d.attachments.get(id),a=r.engineering[i],station=a.anchor.fraction;
  if(!Number.isFinite(station)||locked(a)||locked(a.payload))throw Error('A hosted attachment cannot be re-stationed: '+a.id);
  const position=vAdd(oldStart,vScale(vSub(oldEnd,oldStart),station)),fraction=vDot(vSub(position,p),span)/(length*length);
  if(fraction<0||fraction>1)throw Error('The new nozzle face passes hosted attachment '+a.id);
  changes.push([i,{...a,anchor:{...a.anchor,fraction}}]);
 }
 const candidate=recordLocalRouteChange(r,{...r,nodes:replaceFixedRecords(r.nodes,[[d.nodes.get(node.id),nearNext]]),
  ...(changes.length?{engineering:replaceFixedRecords(r.engineering,changes)}:{})},{nodes:[node.id],attachments:changes.map(([,a])=>a.id)});
 const error=nozzleBindingWarning(after,candidate);
 if(error)throw Error(error);
 routes.set(r.id,candidate);
 warnings.push('Moved pipe end '+r.id+' / '+node.id+' with nozzle '+before.id);
 return after;
}

export const vesselEditOperations=new Set(['vesselHeads','vesselAxialNozzle','vesselSaddle']);
export function editMountedVessel(model,p,legacy=null){
 const rows=model.components||[],picked=rows.find(c=>c.id===p.id),owner=vesselOwnerId(picked),beforeShell=rows.find(c=>c.id===owner);
 if(!beforeShell||beforeShell.type!=='EQUIPMENT-SHELL'||!beforeShell.fixed||beforeShell.locked)throw Error('Choose an editable authored vessel');
 const candidate=legacy?.components||rows,warnings=[...(legacy?.warnings||[])],updated=new Map(),routes=new Map((model.routes||[]).map(r=>[r.id,r]));
 const bound=componentRecords(model.components).bound;
 let shell=candidate.find(c=>c.id===owner);
 if(p.operation==='vesselHeads'){
  if(picked!==beforeShell)throw Error('Choose the shell to edit its heads');
  const g={...shell.geometry};
  if(p.clockRef)g.vesselClock=p.clockRef;
  else if(!g.vesselClock)g.vesselClock=vesselFrame(g).reference;
  g.vesselHeads=normalizeVesselHeads(p.heads,g);
  if(!Object.keys(g.vesselHeads).length)delete g.vesselHeads;
  const {attributes={},metadata={}}=shell;
  shell={...shell,geometry:g,attributes:{...attributes,'EQUIPMENT-PROFILE':g.vesselHeads?'CYLINDRICAL-VESSEL-WITH-HEADS':'OPEN-CYLINDRICAL-SHELL'},
   metadata:{...metadata,warnings:(metadata.warnings||[]).filter(w=>!w.startsWith('Open cylindrical shell only'))}};
  updated.set(owner,shell);
 }
 if(p.operation==='vesselAxialNozzle'||p.operation==='vesselSaddle'){
  const prior=picked===beforeShell?null:picked,kind=p.operation==='vesselAxialNozzle'?'HEAD_CROWN':'SADDLE';
  if(prior&&(prior.locked||prior.metadata?.vesselMount?.kind!==kind))throw Error('Choose an editable mounted '+(kind==='SADDLE'?'saddle':'nozzle'));
  if(!shell.geometry.vesselClock){
   shell={...shell,geometry:{...shell.geometry,vesselClock:vesselFrame(shell.geometry).reference}};
   updated.set(owner,shell);
  }
  const next=kind==='HEAD_CROWN'?axialNozzle(shell,prior,p):saddle(shell,prior,p);
  if(!prior&&rows.some(c=>c.id===next.id))throw Error('Equipment identity already exists');
  updated.set(next.id,prior&&kind==='HEAD_CROWN'?followBoundFace(model,routes,prior,next,p.releasePipe,warnings,bound):next);
 }
 if(shell!==beforeShell){
  if(shell.geometry.vesselHeads)normalizeVesselHeads(shell.geometry.vesselHeads,shell.geometry);
  for(const prior of componentRowsByVessel(rows,owner)){
   if(updated.has(prior.id))continue;
   const kind=prior.metadata.vesselMount.kind;
   const next=kind==='HEAD_CROWN'?axialNozzle(shell,prior,{}):saddle(shell,prior,{});
   if(prior.locked&&JSON.stringify(next.geometry)!==JSON.stringify(prior.geometry))throw Error('Vessel edit would move locked equipment '+prior.id);
   if(prior.locked)continue;
   updated.set(prior.id,kind==='HEAD_CROWN'?followBoundFace(model,routes,prior,next,p.releasePipe,warnings,bound):next);
  }
 }
 const components=candidate.map(c=>{const record=updated.get(c.id);updated.delete(c.id);return record||c;}).concat([...updated.values()]);
 ensureCompatibleMounts(components,shell);
 return {components,routes:[...routes.values()],warnings};
}

export function validateVesselMountDeletion(rows,id){
 if(componentRowsByVessel(rows,id).length)throw Error('The vessel owns mounted nozzles or saddles. Remove or reassign those references first.');
 if(rows.find(c=>c.id===id)?.metadata?.vesselMount&&Object.keys(rows.find(c=>c.id===id)?.metadata?.portRefs||{}).length){
  throw Error('Release the mounted nozzle pipe connection before deleting it.');
 }
}
