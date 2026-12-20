import {componentToGeometryView} from '../../core/geometry/geometry-view.js';
import {componentOutsideDiameter} from '../../core/engineering/physical-dimensions.js';
import {circleFacetBudget,selectFacetBudget} from '../../core/engineering/geometry-tessellation-budget.js';
const finite=p=>p&&[p.x,p.y,p.z].every(Number.isFinite);
const delta=(a,b)=>[a.x-b.x,a.y-b.y,a.z-b.z];
export function publicationFacetPolicy(c,graph,policy,override){
 const e=policy.exportUxmlFacetToleranceUm/1000;
 if(!(e>0))return {policy,precision:null};
 const geometry=override||componentToGeometryView(c,graph).geometry,od=componentOutsideDiameter({geometry,attributes:c.attributes}),r=od/2;
 if(['PIPE','NOZZLE','EQUIPMENT-SHELL'].includes(c.type)&&r>0&&!geometry.equipmentJoint&&!geometry.equipmentJoints){
  const result=circleFacetBudget(r,2*Math.PI,e,policy.exportDxfPipeRadialSegments,6);
  return {policy:{...policy,exportDxfPipeRadialSegments:result.segments},precision:{requestedMm:e,achievedMm:result.achievedMm,radialSegments:result.segments,method:'outer annular ring sagitta'}};
 }
 if(['ELBOW','BEND'].includes(c.type)&&r>0&&[geometry.ep1,geometry.ep2,geometry.cp].every(finite)){
  const a=delta(geometry.cp,geometry.ep1),b=delta(geometry.ep2,geometry.cp),l=Math.hypot(...a),m=Math.hypot(...b);
  if(l>0&&m>0&&Math.abs(l-m)<=1e-6*Math.max(l,m)){
   const angle=Math.acos(Math.max(-1,Math.min(1,a.reduce((s,x,i)=>s+x*b[i],0)/(l*m)))),radius=l/Math.tan(angle/2);
   if(angle>1e-6&&angle<Math.PI-1e-6&&radius>r){
    const precision=selectFacetBudget({kind:'elbow',parameters:{tubeRadius:r,bendRadius:radius,sweepAngleRad:angle}},{radialSegments:policy.bendRadialSegments,longitudinalSegments:policy.bendLongitudinalSegments,chordErrorMm:e});
    return {policy:{...policy,bendRadialSegments:precision.radialSegments,bendLongitudinalSegments:precision.longitudinalSegments},precision};
   }
  }
 }
 return {policy,precision:{requestedMm:e,achievedMm:null,method:'existing kernel boundary; analytic error unverified'}};
}
