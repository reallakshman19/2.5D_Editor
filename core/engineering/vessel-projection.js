import {crownNozzlePlacement,normalizeVesselHeads,saddlePlacement,vLength,vSub,VESSEL_EPS} from './vessel-profile.js';

const hasMount=c=>Boolean(c.metadata?.vesselMount);
const hasHeads=c=>Boolean(c.type==='EQUIPMENT-SHELL'&&c.geometry?.vesselHeads);
function withIssue(component,text,geometry=component.geometry){
 const warnings=[...new Set([...(component.metadata?.warnings||[]),text])];
 return {...component,geometry,attributes:{...component.attributes,'ENGINEERING-WARNING':warnings.join(' · ')},
  metadata:{...component.metadata,warnings,vesselReferenceStatus:'BROKEN'}};
}

export function projectVesselGeometry(records){
 if(!records.some(c=>hasHeads(c)||hasMount(c)))return records;
 const shells=new Map(),mounted=new Map(),updated=new Map();
 for(const c of records){
  if(c.type==='EQUIPMENT-SHELL')shells.set(c.id,c);
  const id=c.metadata?.vesselMount?.vesselId;
  if(!id)continue;
  if(!mounted.has(id))mounted.set(id,[]);
  mounted.get(id).push(c);
 }
 for(const [id,children] of mounted){
  const shell=shells.get(id),valid=new Map(),duplicates=new Set();
  for(const child of children){
   const mount=child.metadata.vesselMount;
   try{
    if(mount.kind==='HEAD_CROWN'){
     const g=child.geometry,pose=crownNozzlePlacement(shell,mount,g.odMm,g.wallThicknessMm);
     if(vLength(vSub(g.ep1,pose.root))>VESSEL_EPS||vLength(vSub(g.ep2,pose.face))>VESSEL_EPS){
      throw Error('Stored nozzle faces disagree with the referenced head');
     }
     if(valid.has(mount.side))duplicates.add(mount.side);
     else valid.set(mount.side,{child,pose});
     updated.set(child.id,{...child,metadata:{...child.metadata,vesselReferenceStatus:'RESOLVED'}});
    }else if(mount.kind==='SADDLE'){
     const shape=saddlePlacement(shell,mount,child.metadata.saddleHardware);
     updated.set(child.id,{...child,geometry:{...child.geometry,origin:shape.origin,supportProfile:'VESSEL_SADDLE',vesselSaddle:shape},
      metadata:{...child.metadata,vesselReferenceStatus:'RESOLVED'}});
    }
   }catch(error){
    const geometry={...child.geometry};delete geometry.vesselSaddle;
    updated.set(child.id,withIssue(child,error.message,geometry));
   }
  }
  if(!hasHeads(shell||{}))continue;
  try{
   const heads=normalizeVesselHeads(shell.geometry.vesselHeads,shell.geometry);
   for(const [side,{child,pose}] of valid)if(!duplicates.has(side)){
    heads[side].boreRadiusMm=pose.boreRadiusMm;
    heads[side].nozzleId=child.id;
   }
   if(duplicates.size)for(const child of children)if(duplicates.has(child.metadata.vesselMount.side)){
    updated.set(child.id,withIssue(child,'Multiple nozzles claim this head datum'));
   }
   const geometry={...shell.geometry,vesselHeads:heads},attributes={...shell.attributes,'ENGINEERING-QUANTITY-STATUS':'VESSEL_TOTAL_UNQUALIFIED'};
   const next={...shell,geometry,attributes,metadata:{...shell.metadata,equipmentQuantityStatus:'VESSEL_TOTAL_UNQUALIFIED'}};
   updated.set(id,duplicates.size||children.some(c=>updated.get(c.id)?.metadata?.vesselReferenceStatus==='BROKEN')?
    withIssue(next,'One or more mounted vessel references are unresolved'):next);
  }catch(error){
   const geometry={...shell.geometry};delete geometry.vesselHeads;
   updated.set(id,withIssue(shell,error.message,geometry));
  }
 }
 for(const [id,shell] of shells)if(hasHeads(shell)&&!updated.has(id)){
  try{
   const heads=normalizeVesselHeads(shell.geometry.vesselHeads,shell.geometry);
   updated.set(id,{...shell,geometry:{...shell.geometry,vesselHeads:heads},metadata:{...shell.metadata,equipmentQuantityStatus:'VESSEL_TOTAL_UNQUALIFIED'}});
  }catch(error){
   const geometry={...shell.geometry};delete geometry.vesselHeads;
   updated.set(id,withIssue(shell,error.message,geometry));
  }
 }
 return records.map(c=>updated.get(c.id)||c);
}

export function vesselSaddleQuantities(component){
 const g=component.geometry?.vesselSaddle;
 if(!g)return null;
 const {radiusMm:r,widthMm:w,thicknessMm:t,wrapDeg}=g,R=r+t,theta=wrapDeg*Math.PI/180;
 if(![R,r,w,t,theta].every(n=>Number.isFinite(n)&&n>0))return null;
 const section=theta*(R*R-r*r)/2,volume=section*w/1e9,area=(2*section+theta*(R+r)*w+2*t*w)/1e6;
 const density=Number(component.metadata?.saddleHardware?.densityKgM3);
 return {metalVolumeM3:volume,externalAreaM2:area,totalBoundaryAreaM2:area,modeledMetalMassKg:density>0?volume*density:null,parts:1};
}
