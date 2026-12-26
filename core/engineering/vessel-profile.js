export const VESSEL_ENDS = ['START', 'END'];
export const HEAD_PROFILES = ['OPEN', 'FLAT', 'ELLIPSOIDAL'];
export const VESSEL_EPS = 1e-6;
export const finiteVesselPoint = p => p && [p.x,p.y,p.z].every(Number.isFinite) && p.elevationBasis!=='UNRESOLVED';
export const vAdd = (a,b) => ({x:a.x+b.x,y:a.y+b.y,z:a.z+b.z});
export const vSub = (a,b) => ({x:a.x-b.x,y:a.y-b.y,z:a.z-b.z});
export const vScale = (a,k) => ({x:a.x*k,y:a.y*k,z:a.z*k});
export const vDot = (a,b) => a.x*b.x+a.y*b.y+a.z*b.z;
export const vCross = (a,b) => ({x:a.y*b.z-a.z*b.y,y:a.z*b.x-a.x*b.z,z:a.x*b.y-a.y*b.x});
export const vLength = a => Math.hypot(a.x,a.y,a.z);
export function vUnit(a,message='Vessel direction is degenerate'){
 const length=vLength(a);
 if(!(length>VESSEL_EPS))throw Error(message);
 return vScale(a,1/length);
}
const worldAxes={
 X:{x:1,y:0,z:0},
 Y:{x:0,y:1,z:0},
 Z:{x:0,y:0,z:1},
};
const point = p => ({x:p.x,y:p.y,z:p.z});
const real = value => Number.isFinite(value)&&value>VESSEL_EPS;

export function vesselFrame(geometry){
 const {ep1,ep2,odMm,vesselClock}=geometry||{};
 if(!finiteVesselPoint(ep1)||!finiteVesselPoint(ep2)||!real(odMm))throw Error('Resolve the shell axis and outside diameter');
 const along=vSub(ep2,ep1),axis=vUnit(along),lengthMm=vLength(along);
 const reference=vesselClock || Object.keys(worldAxes).sort((a,b)=>Math.abs(vDot(axis,worldAxes[a]))-Math.abs(vDot(axis,worldAxes[b])))[0];
 const seed=worldAxes[reference];
 if(!seed)throw Error('Choose vessel clocking along X, Y or Z');
 const zero=vUnit(vSub(seed,vScale(axis,vDot(seed,axis))),'Vessel clocking axis is parallel to the shell. Choose a different datum axis.');
 return {origin:point(ep1),end:point(ep2),axis,zero,quarter:vCross(axis,zero),reference,lengthMm,radiusMm:odMm/2};
}

export function normalizeVesselHeads(heads,geometry){
 if(!heads||typeof heads!=='object'||Array.isArray(heads))throw Error('Specify the vessel start and end profiles');
 const {radiusMm}=vesselFrame(geometry),out={};
 for(const side of VESSEL_ENDS){
  const head=heads[side];
  if(!head||head.profile==='OPEN')continue;
  const shellWall=geometry.wallThicknessMm;
  if(!real(shellWall)||shellWall>=radiusMm)throw Error('Enter an explicit valid shell wall before closing a vessel head');
  const {profile,wallMm}=head;
  if(!HEAD_PROFILES.includes(profile)||!real(wallMm)||wallMm>=radiusMm)throw Error(side+' head requires a valid profile and explicit wall thickness');
  if(profile==='FLAT'){out[side]={profile,wallMm,depthMm:wallMm};continue;}
  const {depthMm}=head;
  if(!real(depthMm)||wallMm>=Math.min(depthMm*depthMm/radiusMm,radiusMm*radiusMm/depthMm)){
   throw Error(side+' ellipsoidal head needs positive depth and a wall below the minimum meridional curvature radius');
  }
  out[side]={profile,wallMm,depthMm};
 }
 return out;
}

export function headDatum(geometry,side){
 if(!VESSEL_ENDS.includes(side))throw Error('Choose the start or end head');
 const frame=vesselFrame(geometry),head=normalizeVesselHeads(geometry?.vesselHeads||{},geometry)[side];
 if(!head)throw Error(side+' head is open');
 const axis=vScale(frame.axis,side==='START'?-1:1),tangent=side==='START'?frame.origin:frame.end;
 return {head,side,tangent,axis,crown:vAdd(tangent,vScale(axis,head.depthMm)),radiusMm:frame.radiusMm};
}

export function meridianPoint(head,radiusMm,angle,inner=false){
 if(head.profile==='FLAT')return {r:radiusMm*Math.sin(angle),z:inner?0:head.depthMm};
 const sine=Math.sin(angle),cosine=Math.cos(angle),depth=head.depthMm;
 const r=radiusMm*sine,z=depth*cosine;
 if(!inner)return {r,z};
 const nr=sine/radiusMm,nz=cosine/depth,magnitude=Math.hypot(nr,nz);
 return {r:r-head.wallMm*nr/magnitude,z:z-head.wallMm*nz/magnitude};
}

export function meridianAtRadius(head,radiusMm,r,inner=false){
 const rim=head.profile==='FLAT'?radiusMm:inner?radiusMm-head.wallMm:radiusMm;
 if(!(r>=0&&r<rim))throw Error('Nozzle opening exceeds the head rim');
 if(head.profile==='FLAT')return {r,z:inner?0:head.depthMm,angle:Math.asin(r/radiusMm)};
 let lo=0,hi=Math.PI/2;
 for(let step=0;step<46;step++){
  const mid=(lo+hi)/2;
  if(meridianPoint(head,radiusMm,mid,inner).r<r)lo=mid;else hi=mid;
 }
 const angle=(lo+hi)/2;
 return {r,z:meridianPoint(head,radiusMm,angle,inner).z,angle};
}

export function crownNozzlePlacement(shell,mount,odMm,wallThicknessMm){
 if(!shell||shell.type!=='EQUIPMENT-SHELL'||shell.id!==mount?.vesselId)throw Error('Referenced vessel is unavailable');
 const {axis,tangent,crown,head,radiusMm}=headDatum(shell.geometry,mount.side);
 if(!real(mount.projectionMm)||!real(odMm)||!real(wallThicknessMm)||wallThicknessMm>=odMm/2)throw Error('Enter axial projection, actual nozzle OD and a valid wall');
 const boreRadiusMm=odMm/2;
 if(boreRadiusMm>=radiusMm-Math.max(head.wallMm,shell.geometry.wallThicknessMm)-VESSEL_EPS){
  throw Error('Axial nozzle opening must stay inside the head and shell rim');
 }
 const seat=meridianAtRadius(head,radiusMm,boreRadiusMm,true);
 return {root:vAdd(tangent,vScale(axis,seat.z)),face:vAdd(crown,vScale(axis,mount.projectionMm)),axis,crown,boreRadiusMm};
}

export function saddlePlacement(shell,mount,hardware){
 if(!shell||shell.type!=='EQUIPMENT-SHELL'||shell.id!==mount?.vesselId)throw Error('Referenced vessel is unavailable');
 const frame=vesselFrame(shell.geometry),{stationMm,azimuthDeg}=mount,{widthMm,thicknessMm,wrapDeg}=hardware||{};
 if(![stationMm,azimuthDeg].every(Number.isFinite)||!real(widthMm)||!real(thicknessMm)||
  !(Number.isFinite(wrapDeg)&&wrapDeg>0&&wrapDeg<=180))throw Error('Enter a vessel saddle station, clock angle, width, thickness and wrap up to 180°');
 if(stationMm-widthMm/2 < -VESSEL_EPS || stationMm+widthMm/2 > frame.lengthMm+VESSEL_EPS)throw Error('Saddle footprint must fit between the vessel tangent planes');
 const a=(azimuthDeg%360)*Math.PI/180,radial=vAdd(vScale(frame.zero,Math.cos(a)),vScale(frame.quarter,Math.sin(a)));
 const center=vAdd(frame.origin,vScale(frame.axis,stationMm));
 return {center,origin:vAdd(center,vScale(radial,frame.radiusMm)),axis:frame.axis,radial,radiusMm:frame.radiusMm,widthMm,thicknessMm,wrapDeg};
}

// Interchange carries the resolved shape. Native records own mounting and IDs.
export function vesselGeometrySnapshot(values,base=values){
 const out={};
 if(values?.vesselHeads){
  try{
   const g={...base,vesselClock:values.vesselClock},heads=normalizeVesselHeads(values.vesselHeads,g),frame=vesselFrame(g);
   for(const side of VESSEL_ENDS)if(heads[side]){
    const bore=values.vesselHeads[side].boreRadiusMm;
    if(Number.isFinite(bore)&&bore>0&&bore<frame.radiusMm-Math.max(heads[side].wallMm,g.wallThicknessMm))heads[side].boreRadiusMm=bore;
   }
   if(Object.keys(heads).length)Object.assign(out,{vesselHeads:heads,vesselClock:frame.reference});
  }catch{/* Unsupported source profile remains outside the physical projection. */}
 }
 const s=values?.vesselSaddle;
 if(s&&[s.center,s.origin,s.axis,s.radial].every(finiteVesselPoint)&&[s.radiusMm,s.widthMm,s.thicknessMm,s.wrapDeg].every(real)&&
   s.wrapDeg<=180&&Math.abs(vLength(s.axis)-1)<VESSEL_EPS&&Math.abs(vLength(s.radial)-1)<VESSEL_EPS&&Math.abs(vDot(s.axis,s.radial))<VESSEL_EPS&&
   vLength(vSub(s.origin,vAdd(s.center,vScale(s.radial,s.radiusMm))))<VESSEL_EPS){
  out.supportProfile='VESSEL_SADDLE';
  out.vesselSaddle={center:point(s.center),origin:point(s.origin),axis:point(s.axis),radial:point(s.radial),
   radiusMm:s.radiusMm,widthMm:s.widthMm,thicknessMm:s.thicknessMm,wrapDeg:s.wrapDeg};
 }
 return out;
}
