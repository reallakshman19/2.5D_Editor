import {annotationPoints,createGuideAnnotation} from './engineering-guide-annotation.js';
import {validateOrientedPlanar} from './engineering-guide-transform.js';
// Versioned exact construction geometry in canonical millimetres.
// Do not infer pressure topology from a display polyline or unknown extension.
import {sampleConicGuide,validGuideConic} from './engineering-conic-guide.js';
import {sampleClosedPlanarGuide,createClosedPlanarGuide} from './engineering-planar-guide.js';
import {samplePathGuide,createPathGuide} from './engineering-path-guide.js';
const finite=p=>p&&[p.x,p.y,p.z].every(Number.isFinite);
export function exactGuideFromDerived(d){
 if(d?.guideCoordinateUnit!=='MM'||d?.guideBasisVersion!==1)throw Error('Unknown guide basis or coordinate unit');
 const entries=[['conic',d.guideConic],['planar',d.guidePlanar],['path',d.guidePath],['annotation',d.guideAnnotation]].filter(([,v])=>v!=null);
 if(entries.length!==1)throw Error('Expected one exact guide basis');
 const [key,b]=entries[0],type=b.kind;
 let points;
 if(key==='annotation'){
  if(type==='DIM_ASSOCIATIVE'||type==='DIM_SNAPSHOT'){
   if(!Array.isArray(b.definition)||b.definition.length!==2||!b.definition.every(finite)||!finite(b.labelPoint)||
    !(Number.isFinite(b.height)&&b.height>0)||typeof b.text!=='string'||b.text.length>160||
    !Array.isArray(b.segments)||b.segments.length>8||!b.segments.every(s=>Array.isArray(s)&&s.length===2&&s.every(finite)))throw Error('Invalid measured dimension snapshot');
   const annotation={...structuredClone(b),kind:'DIM_SNAPSHOT'};
   return {type:annotation.kind,annotation,points:annotationPoints(annotation)};
  }
  const a=createGuideAnnotation(type,b.definition,{height:b.height,text:b.text});return {type,annotation:a,points:annotationPoints(a)};
 }
 if(key==='conic'){
  if(!validGuideConic(b))throw Error('Invalid exact conic basis');
  points=sampleConicGuide(b);
 }else if(key==='planar'){
  if(b.oriented){if(!validateOrientedPlanar(b))throw Error('Invalid oriented planar primitive');}
  else {const checked=createClosedPlanarGuide(type,b.definition,{sides:b.sides});if(!b.closed||b.vertices?.length!==checked.vertices.length||!b.vertices.every((p,i)=>finite(p)&&Math.hypot(p.x-checked.vertices[i].x,p.y-checked.vertices[i].y,p.z-checked.vertices[i].z)<=1e-6))throw Error('Inconsistent closed guide vertices');}
  points=sampleClosedPlanarGuide(b);
 }else{
  const checked=createPathGuide(type,b.definition);
  if(b.closed!==checked.closed)throw Error('Inconsistent path closure');
  if(type==='SPLINE'){
   const s=b.spline,n=b.definition.length;
   if(!s||!Number.isInteger(s.degree)||s.degree<1||s.degree>=n||s.controlPoints?.length!==n||s.knots?.length!==n+s.degree+1||!s.knots.every((v,i)=>Number.isFinite(v)&&(!i||v>=s.knots[i-1]))||!(s.knots[n]>s.knots[s.degree])||!s.controlPoints.every((p,i)=>finite(p)&&['x','y','z'].every(k=>p[k]===b.definition[i][k])))throw Error('Invalid spline basis');
  }else if(b.spline)throw Error('Unexpected spline basis');
  points=samplePathGuide(b);
 }
 if(points.length<2||!points.every(finite))throw Error('Invalid guide geometry');
 return {type,[key]:structuredClone(b),points};
}
export function hasExactGuideBasis(d){return !!(d?.guideConic||d?.guidePlanar||d?.guidePath||d?.guideAnnotation||d?.guideBasisVersion);}
