import {sourcePlaneZ,sourceVertices} from '../../core/geometry/cad-source-plane.js';
import {sampleHatchBoundary,measureHatch} from './native-hatch.js';
// Reuse native DXF edge grammar: exact circle and bulged polyline, no guessed closure.
export function nativeHatchBoundary(entity){
 if(!entity||entity.state?.deleted)return null;
 const z=sourcePlaneZ(entity),g=entity.geometry;if(z==null)return null;
 let boundary;
 if(entity.type==='CIRCLE'&&Number.isFinite(g.radius)&&g.radius>0){
  boundary={kind:'edges',flags:1,closed:true,edges:[{type:2,center:{...g.center,z},radius:g.radius,startAngle:0,endAngle:360,ccw:true}],sourceHandles:[]};
 }else if(['LWPOLYLINE','POLYLINE'].includes(entity.type)&&g.closed===true){
  const pts=sourceVertices(entity);if(pts.length<2||pts.some(p=>p.bulge!=null&&!Number.isFinite(p.bulge)))return null;
  boundary={kind:'polyline',flags:3,closed:true,hasBulge:pts.some(p=>Boolean(p.bulge)),points:pts.map(p=>({...p,z})),sourceHandles:[]};
 }else return null;
 const m=measureHatch({boundaries:[boundary]});return m&&m.area>0?{boundary,elevation:z}:null;
}
export function findHatchBoundary(pt,session,snap,renderer,container){
 if(!pt||!session?.hasDocument?.())return null;
 const tol=Math.max(120,snap?.calculateWorldTolerance?.(renderer?._camera,container?.clientHeight||800)||280);
 const candidates=session.spatialIndex?.searchPoint?.(pt.x,pt.y,tol)||[];
 for(const id of candidates){const e=session.getEntity(id);if(nativeHatchBoundary(e))return e;}
 for(const e of session.document?.entities||[]){
  const n=nativeHatchBoundary(e);if(!n)continue;
  const pts=sampleHatchBoundary(n.boundary);let inside=false;
  for(let i=0,j=pts.length-1;i<pts.length;j=i++){const a=pts[i],b=pts[j];if((a.y>pt.y)!==(b.y>pt.y)&&pt.x<(b.x-a.x)*(pt.y-a.y)/(b.y-a.y)+a.x)inside=!inside;}
  if(inside)return e;
 }return null;
}
