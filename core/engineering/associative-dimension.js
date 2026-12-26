import {routeRecords} from './network-record-index.js';
import {routeDependencies,routeNode} from './route-dependencies.js';
import {finiteVesselPoint,headDatum,vLength,vSub} from './vessel-profile.js';

export const ASSOCIATIVE_DIMENSION='DIM_ASSOCIATIVE';
export const DIMENSION_PLANES=['XY','XZ','YZ'];
export const DIMENSION_MODES=['LINEAR','ELEVATION'];
const physicalRoles=new Set(['runIn','runOut','branch','inlet','outlet']);
const componentRoles=new Set(['EP1','EP2','START_TANGENT','END_TANGENT','START_CROWN','END_CROWN','SADDLE_CONTACT']);
const empty=[];
const xyz=({x,y,z})=>({x,y,z});
const exists=v=>typeof v==='string'&&v.trim().length>0&&v.length<=1024;
const round=n=>Number(n.toFixed(3));

export function normalizeDimensionRef(ref){
 if(ref?.kind==='PROJECT_ORIGIN')return {kind:ref.kind};
 const {kind,routeId,ownerId,role}=ref||{};
 if(!exists(ownerId))throw Error('Choose an authored dimension reference');
 if(kind==='ROUTE_NODE'&&exists(routeId))return {kind,routeId,ownerId};
 if(kind==='FITTING_PORT'&&exists(routeId)&&physicalRoles.has(role))return {kind,routeId,ownerId,role};
 if(kind==='EQUIPMENT_DATUM'&&componentRoles.has(role))return {kind,ownerId,role};
 throw Error('The dimension reference type or role is unsupported');
}
export function normalizeDimension(input){
 const {plane,mode,unit,offsetMm,labelOffsetMm=0,heightMm,refs}=input||{};
 if(input?.version!==undefined&&input.version!==1)throw Error('Unsupported associative dimension version');
 if(!DIMENSION_PLANES.includes(plane)||!DIMENSION_MODES.includes(mode)||mode==='ELEVATION'&&plane==='XY'||!['mm','m'].includes(unit)||
  ![offsetMm,labelOffsetMm,heightMm].every(Number.isFinite)||heightMm<=0||!Array.isArray(refs)||refs.length!==2){
  throw Error('Choose a measurement mode, compatible plane and units, with two references and finite layout dimensions');
 }
 const normalized=refs.map(normalizeDimensionRef);
 if(JSON.stringify(normalized[0])===JSON.stringify(normalized[1]))throw Error('Choose two different dimension references');
 return {version:1,plane,mode,unit,offsetMm,labelOffsetMm,heightMm,refs:normalized};
}

function componentDatums(component,byId){
 const g=component?.geometry||{};
 if(component?.type==='EQUIPMENT-SHELL')return [
  ['START_TANGENT','Start tangent',g.ep1],['END_TANGENT','End tangent',g.ep2],
  ...['START','END'].flatMap(side=>{
   try{return [[side+'_CROWN',side==='START'?'Start head crown':'End head crown',headDatum(g,side).crown]];}catch{return [];}
  }),
 ];
 if(component?.type==='NOZZLE'){
  const mount=component.metadata?.vesselMount;
  if(mount&&!byId.has(mount.vesselId))return [];
  return [['EP1','Nozzle root',g.ep1],['EP2','Nozzle weld face',g.ep2]];
 }
 if(component?.type==='SUPPORT'&&component.metadata?.vesselMount?.kind==='SADDLE'&&byId.has(component.metadata.vesselMount.vesselId)){
  return [['SADDLE_CONTACT','Saddle contact station',g.origin]];
 }
 return [];
}
const indexComponents=rows=>new Map(rows.map(c=>[c.id,c]));
export function dimensionDatumChoices(model,ownerId){
 const byId=indexComponents(model.components||empty),component=byId.get(ownerId);
 return componentDatums(component,byId).filter(([, ,p])=>finiteVesselPoint(p))
  .map(([role,label,p])=>({ref:{kind:'EQUIPMENT_DATUM',ownerId,role},label,point:xyz(p)}));
}

export function dimensionResolver(model){
 const routes=routeRecords(model.routes||empty),byId=indexComponents(model.components||empty);
 return {
  owner(ref){
   if(ref.kind==='PROJECT_ORIGIN')return null;
   return ref.routeId?routes.get(ref.routeId):byId.get(ref.ownerId);
  },
  dependencies(ref){
   const own=this.owner(ref),parent=own?.metadata?.vesselMount?.vesselId;
   return parent?[own,byId.get(parent)]:[own];
  },
  read(ref){
   if(ref.kind==='PROJECT_ORIGIN')return {point:{x:0,y:0,z:0},label:'Project origin'};
   const own=this.owner(ref);
   const designation=ref.routeId?ref.routeId+' / '+ref.ownerId:ref.ownerId;
   if(!own)return {error:'Missing '+designation};
   let p,label;
   if(ref.kind==='EQUIPMENT_DATUM'){
    const row=componentDatums(own,byId).find(([role])=>role===ref.role);
    p=row?.[2];label=(own.label||own.id)+' · '+(row?.[1]||ref.role);
   }else{
    const index=routeDependencies(own),record=ref.kind==='FITTING_PORT'?own.engineering?.[index.attachments.get(ref.ownerId)]:null;
    p=routeNode(own,ref.kind==='ROUTE_NODE'?ref.ownerId:record?.ports?.[ref.role],index);
    const role=record?record.type+' '+ref.role:(index.incident.get(ref.ownerId)||[]).length===1?'Weld end':'Route datum';
    label=(own.spec?.pipeline||own.id)+' · '+role+(record?'':' '+ref.ownerId);
   }
   return finiteVesselPoint(p)?{point:xyz(p),label}:{error:'Unresolved '+designation+(ref.role?' / '+ref.role:'')};
  },
 };
}

const axesFor={XY:['x','y','z'],XZ:['x','z','y'],YZ:['y','z','x']};
function draftDimension(input,points,broken){
 const [u,v,w]=axesFor[input.plane],z=points[0][w];
 const original=points.map(point=>({...point,[w]:z}));
 const a={...original[0]},b={...original[1]};
 if(input.mode==='ELEVATION')b[u]=a[u];
 const du=b[u]-a[u],dv=b[v]-a[v],length=Math.hypot(du,dv);
 const normal=input.mode==='ELEVATION'?[1,0]:length?[(-dv)/length,du/length]:[0,1];
 const offset=point=>({...point,[u]:point[u]+normal[0]*input.offsetMm,[v]:point[v]+normal[1]*input.offsetMm});
 const p=offset(a),q=offset(b),labelPoint={...p,[u]:(p[u]+q[u])/2,[v]:(p[v]+q[v])/2};
 labelPoint[u]+=input.mode==='ELEVATION'?0:(length?du/length:1)*input.labelOffsetMm;
 labelPoint[v]+=input.mode==='ELEVATION'?input.labelOffsetMm:(length?dv/length:0)*input.labelOffsetMm;
 const value=input.mode==='ELEVATION'?points[1].z-points[0].z:length;
 const formatted=round(input.unit==='m'?value/1000:value);
 const segments=[[original[0],p],[original[1],q],[p,q]].filter(([left,right])=>vLength(vSub(left,right))>1e-6);
 if(length>1e-6){
  const tick=Math.min(input.heightMm/3,length/6), along=[du/length,dv/length];
  for(const end of [p,q])segments.push([-1,1].map(sign=>({...end,[u]:end[u]+sign*tick*(along[0]+normal[0]),
   [v]:end[v]+sign*tick*(along[1]+normal[1])})));
 }
 return {kind:ASSOCIATIVE_DIMENSION,definition:original,segments,labelPoint,height:input.heightMm,
  text:broken?'Unresolved dimension reference':(input.mode==='ELEVATION'?'ΔEL ':'')+formatted+' '+input.unit,
  value:broken?null:value,status:broken?'BROKEN':'RESOLVED'};
}

export function prepareDimensionGuide(id,definition,model,prior=null){
 const association=normalizeDimension(definition),resolver=dimensionResolver(model),read=association.refs.map(ref=>resolver.read(ref));
 const failures=read.flatMap(row=>row.error?[row.error]:[]);
 if(failures.length)throw Error(failures.join(' · '));
 const fallback=read.map(row=>row.point),annotation=draftDimension(association,fallback,false);
 return {...prior,id,type:ASSOCIATIVE_DIMENSION,association:{...association,fallback},
  attributes:{...prior?.attributes,SOURCE:'guide-layer',guideType:ASSOCIATIVE_DIMENSION},points:annotation.segments.flat()};
}

function projectGuide(guide,resolver){
 const {association}=guide;
 const read=association.refs.map(ref=>resolver.read(ref)),errors=read.flatMap(row=>row.error?[row.error]:[]);
 const points=read.map((row,i)=>row.point||association.fallback?.[i]);
 const a=points.every(finiteVesselPoint)?draftDimension(association,points,errors.length>0):null;
 return {...guide,annotation:a||undefined,points:a?(a.segments.length?a.segments.flat():[a.labelPoint]):guide.points,
  attributes:{...guide.attributes,'ENGINEERING-DIMENSION-STATUS':errors.length?'BROKEN':'RESOLVED',
   ...(errors.length?{'ENGINEERING-WARNING':errors.join(' · ')}:{})}};
}

// Owner identity lets a distant route edit reuse the same projection and label.
const byGuide=new WeakMap();
export function projectDimensionGuides(routes,components,guides){
 if(!guides.some(g=>g.association))return guides;
 const resolve=dimensionResolver({routes,components});
 return guides.map(g=>{
  if(!g.association)return g;
  try{
   const spec=normalizeDimension(g.association);
   const owners=spec.refs.flatMap(ref=>resolve.dependencies(ref)),cached=byGuide.get(g);
   if(cached&&owners.length===cached.owners.length&&owners.every((r,i)=>r===cached.owners[i]))return cached.guide;
   const guide=projectGuide(g,resolve);byGuide.set(g,{owners,guide});return guide;
  }catch(error){
   return {...g,attributes:{...g.attributes,'ENGINEERING-DIMENSION-STATUS':'BROKEN','ENGINEERING-WARNING':error.message}};
  }
 });
}
