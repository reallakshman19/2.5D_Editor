import {localDefinition,framePoint,frameVector} from './construction-plane.js';
import {affineVector,ocsAffine,inverseOcsPoint,cross3,dot3} from './cad/affine3d.js';
// Exact authored XY guide parameters, independent of renderer tessellation.
const TAU=2*Math.PI;
const finitePoint=p=>p&&[p.x,p.y,p.z].every(Number.isFinite);
const xyAngle=(c,p)=>Math.atan2(p.y-c.y,p.x-c.x);
const positive=a=>((a%TAU)+TAU)%TAU;
export function createPlanarConicGuide(type,points,options={}){
 if(!['CIRCLE','ARC','ELLIPSE'].includes(type)||points.length!==(type==='CIRCLE'?2:3)||!points.every(finitePoint))throw Error('Select finite conic definition points');
 if(options.plane&&options.plane!=='XY'){const {frame,local}=localDefinition(points,options.plane),g=createPlanarConicGuide(type,local);const center=framePoint(frame,g.center),normal=frame.n;if(type==='ELLIPSE')return {...g,center,normal,majorAxis:frameVector(frame,g.majorAxis)};const start=frameVector(frame,{x:Math.cos(g.startAngle),y:Math.sin(g.startAngle),z:0}),ocs=inverseOcsPoint(start,ocsAffine(normal));return {...g,center,normal,startAngle:positive(Math.atan2(ocs.y,ocs.x))};}
 const [center,start,end]=points;
 if(points.some(p=>p.z!==center.z))throw Error('Conic guide points must share the active XY plane');
 const radius=Math.hypot(start.x-center.x,start.y-center.y);
 if(!(radius>0))throw Error('Select a nonzero guide radius');
 const startAngle=xyAngle(center,start);
 if(type==='ELLIPSE'){
  const dx=start.x-center.x,dy=start.y-center.y,minor=Math.abs((end.x-center.x)*(-dy/radius)+(end.y-center.y)*(dx/radius));
  if(!(minor>0))throw Error('Select a non-collinear minor-axis point');
  const swapped=minor>radius,majorAxis=swapped?{x:-dy*minor/radius,y:dx*minor/radius,z:0}:{x:dx,y:dy,z:0};
  return {kind:type,center:{...center},normal:{x:0,y:0,z:1},majorAxis,ratio:Math.min(minor,radius)/Math.max(minor,radius),startAngle:0,sweep:TAU};
 }
 if(end&&end.x===center.x&&end.y===center.y)throw Error('Select a nonzero arc end direction');
 const sweep=type==='CIRCLE'?TAU:positive(xyAngle(center,end)-startAngle);
 if(!(sweep>0))throw Error('Select a distinct arc end direction');
 return {kind:type,center:{...center},normal:{x:0,y:0,z:1},radius,startAngle,sweep};
}
// Circular angles use native OCS; centres and ellipse axes are authoritative WCS.
export function guideConicDirection(g,a){
 if(g.kind==='ELLIPSE'){const u=g.majorAxis,v=cross3(g.normal,u);return {x:u.x*Math.cos(a)+v.x*g.ratio*Math.sin(a),y:u.y*Math.cos(a)+v.y*g.ratio*Math.sin(a),z:u.z*Math.cos(a)+v.z*g.ratio*Math.sin(a)};}
 return affineVector({x:g.radius*Math.cos(a),y:g.radius*Math.sin(a),z:0},ocsAffine(g.normal));
}
export function conicGuidePoint(g,t){
 const d=guideConicDirection(g,g.startAngle+g.sweep*t);
 return {x:g.center.x+d.x,y:g.center.y+d.y,z:g.center.z+d.z};
}
export function validGuideConic(g){
 if(!['CIRCLE','ARC','ELLIPSE'].includes(g?.kind)||!finitePoint(g.center)||!finitePoint(g.normal)||Math.abs(Math.hypot(g.normal.x,g.normal.y,g.normal.z)-1)>1e-9||!Number.isFinite(g.startAngle)||!(g.sweep>0&&g.sweep<=TAU)||g.kind!=='ARC'&&g.sweep!==TAU)return false;
 if(g.kind!=='ELLIPSE')return Number.isFinite(g.radius)&&g.radius>0;
 if(!finitePoint(g.majorAxis)||!(g.ratio>0&&g.ratio<=1))return false;
 const length=Math.hypot(g.majorAxis.x,g.majorAxis.y,g.majorAxis.z);
 return length>0&&Math.abs(dot3(g.normal,g.majorAxis))<=length*1e-9;
}
export function guideConicNativeGeometry(g){
 if(!validGuideConic(g))throw Error('Invalid exact construction conic');
 const extrusion={...g.normal};
 if(g.kind==='ELLIPSE')return {center:{...g.center},extrusion,majorAxis:{...g.majorAxis},ratio:g.ratio,startParam:positive(g.startAngle),endParam:positive(g.startAngle)+TAU};
 const deg=a=>positive(a)*180/Math.PI;
 return {center:inverseOcsPoint(g.center,ocsAffine(extrusion)),extrusion,radius:g.radius,startAngle:deg(g.startAngle),endAngle:deg(g.startAngle+g.sweep)};
}
// Ellipse circumference requires quadrature, not circular radius*sweep.
export function conicGuideLength(g){if(g.kind!=='ELLIPSE')return g.radius*g.sweep;const a=Math.hypot(g.majorAxis.x,g.majorAxis.y,g.majorAxis.z),b=a*g.ratio,n=2048,h=g.sweep/n,speed=t=>Math.hypot(a*Math.sin(t),b*Math.cos(t));let sum=speed(g.startAngle)+speed(g.startAngle+g.sweep);for(let i=1;i<n;i++)sum+=(i%2?4:2)*speed(g.startAngle+i*h);return sum*h/3;}
export function translateConicGuide(g,delta){
 return {...g,center:{x:g.center.x+delta.dx,y:g.center.y+delta.dy,z:g.center.z+delta.dz}};
}
// Display subdivision only. Exact radius/centre/sweep remain the source of truth.
export function sampleConicGuide(g){
 const segments=Math.max(1,Math.ceil(g.sweep/TAU*64));
 const points=Array.from({length:segments+1},(_,i)=>conicGuidePoint(g,i/segments));
 if(['CIRCLE','ELLIPSE'].includes(g.kind))points[segments]={...points[0]};
 return points;
}
