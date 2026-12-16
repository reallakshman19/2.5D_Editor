import {pipeEndpointDatums} from './pipe-elevation-datum.js';
const known=p=>p&&p.elevationBasis!=='UNRESOLVED'&&[p.x,p.y,p.z].every(Number.isFinite);
// Read-only engineering dimension witnesses. Never imply clearance or developed
// fitting length from the schematic vertices. Vertical end cross-sections retain
// the existing unresolved BOP/TOP convention.
export function routeDimensionWitness(points,odMm){
 if(!Array.isArray(points)||points.length<2)throw Error('Choose at least two route points');
 if(!points.every(known))return {endDistanceMm:null,riseMm:null,horizontalRunMm:null,centrelineLengthMm:null,spans:[],endDatums:null};
 const spans=points.slice(1).map((b,i)=>{const a=points[i],dx=b.x-a.x,dy=b.y-a.y,dz=b.z-a.z,horizontalMm=Math.hypot(dx,dy);return {index:i,dx,dy,dz,horizontalMm,lengthMm:Math.hypot(horizontalMm,dz),inclinationDeg:Math.atan2(dz,horizontalMm)*180/Math.PI};});
 const a=points[0],b=points.at(-1),horizontalRunMm=Math.hypot(b.x-a.x,b.y-a.y),riseMm=b.z-a.z;
 return {endDistanceMm:Math.hypot(horizontalRunMm,riseMm),riseMm,horizontalRunMm,centrelineLengthMm:spans.reduce((s,v)=>s+v.lengthMm,0),spans,endDatums:{start:pipeEndpointDatums(a,points[1],odMm),end:pipeEndpointDatums(b,points.at(-2),odMm)}};
}
