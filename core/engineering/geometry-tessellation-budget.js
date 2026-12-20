// Conservative analytic-to-facet error policy. Segment counts are explicit
// caps when a chord budget is entered, fixed counts otherwise.
// For two-parameter surfaces Taylor's theorem bounds triangle interpolation
// by (sqrt(Muu)*du + sqrt(Mvv)*dv)^2/8, using bounded second derivatives
// and Cauchy-Schwarz on mixed derivatives. This includes the diagonal error.
export function validateChordBudget(value){
 if(value!=null&&(!Number.isFinite(value)||value<=0))throw Error('Chord error budget must be positive mm');
 return value;
}
const cap=(n,lo,hi)=>Math.min(hi,Math.max(Math.min(lo,hi),n));
export function circleFacetBudget(radiusMm,sweepRad,budgetMm,maxSegments,minSegments=8){
 validateChordBudget(budgetMm);
 const angle=4*Math.asin(Math.sqrt(Math.min(1,budgetMm/(2*radiusMm))));
 const segments=cap(Math.ceil(sweepRad/angle),minSegments,maxSegments);
 const achievedMm=2*radiusMm*Math.sin(sweepRad/(4*segments))**2;
 return {segments,achievedMm};
}
export function selectFacetBudget(asset,config){
 const {radialSegments:r,longitudinalSegments:l,chordErrorMm:e}=config;
 if(e==null)return {radialSegments:r,longitudinalSegments:l,achievedMm:null,requestedMm:null,method:'fixed segments'};
 validateChordBudget(e);
 const p=asset.parameters;
 if(asset.kind==='mesh')return {radialSegments:r,longitudinalSegments:l,achievedMm:null,requestedMm:e,method:'source mesh retained; analytic error unavailable'};
 if(['box','pyramid'].includes(asset.kind))return {radialSegments:r,longitudinalSegments:l,achievedMm:0,requestedMm:e,method:'planar polyhedron'};
 if(['cylinder','snout'].includes(asset.kind)){
  const a=circleFacetBudget(asset.kind==='cylinder'?p.radius:Math.max(p.radiusBottom,p.radiusTop),2*Math.PI,e,r);
  return {radialSegments:a.segments,longitudinalSegments:l,achievedMm:a.achievedMm,requestedMm:e,method:'maximum ring chord sagitta'};
 }
 if(['sphere','elbow'].includes(asset.kind)){
  const radius=asset.kind==='sphere'?p.diameter/2:p.tubeRadius,R=asset.kind==='sphere'?radius:p.bendRadius+radius;
  const a=2*Math.PI*Math.sqrt(radius),b=(asset.kind==='sphere'?Math.PI:p.sweepAngleRad)*Math.sqrt(R);
  const target=Math.sqrt(8*e),n=cap(Math.ceil(2*a/target),8,r),m=cap(Math.ceil(2*b/target),4,l);
  return {radialSegments:n,longitudinalSegments:m,achievedMm:(a/n+b/m)**2/8,requestedMm:e,method:'conservative parametric triangle interpolation bound'};
 }
 return {radialSegments:r,longitudinalSegments:l,achievedMm:null,requestedMm:e,method:'analytic error unavailable'};
}
