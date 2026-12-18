import {componentOutsideDiameter} from '../../core/engineering/physical-dimensions.js';
import {toThree,SCALE} from '../../geometry/pipe-geometry.js';

export function sectionAxes(direction,across){
 return [across,direction.clone().cross(across).normalize()];
}

export function reducerRadii(component,fallback){
 const large=componentOutsideDiameter(component),small=Number(component.geometry?.reducerSmallOdMm);
 const inlet=large>0?large*SCALE/2:fallback;
 return [inlet,small>0?small*SCALE/2:inlet*.55];
}

export function reducerDirection(component,runDirection){
 const axis=component.geometry?.reducerAxis;
 return axis&&[axis.x,axis.y,axis.z].every(Number.isFinite)&&Math.hypot(axis.x,axis.y,axis.z)>0?toThree(axis).normalize():runDirection;
}

export const oletSymbol=type=>['OLET','WELDOLET','SOCKOLET','THREADOLET'].includes(type);

export function sectionRing(center,direction,across,radius){
 const normal=direction.clone().cross(across).normalize();
 return Array.from({length:25},(_,i)=>{
  const angle=i*Math.PI/12;
  return center.clone().addScaledVector(across,Math.cos(angle)*radius).addScaledVector(normal,Math.sin(angle)*radius);
 });
}
