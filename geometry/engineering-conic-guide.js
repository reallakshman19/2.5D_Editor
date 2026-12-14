// Exact authored XY guide parameters, independent of renderer tessellation.
const TAU=2*Math.PI;
const finitePoint=p=>p&&[p.x,p.y,p.z].every(Number.isFinite);
const xyAngle=(c,p)=>Math.atan2(p.y-c.y,p.x-c.x);
const positive=a=>((a%TAU)+TAU)%TAU;
export function createPlanarConicGuide(type,points){
 if(!['CIRCLE','ARC','ELLIPSE'].includes(type)||points.length!==(type==='CIRCLE'?2:3)||!points.every(finitePoint))throw Error('Select finite conic definition points');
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
export function conicGuidePoint(g,t){
 const a=g.startAngle+g.sweep*t;
 if(g.kind==='ELLIPSE'){const u=g.majorAxis,v={x:-u.y*g.ratio,y:u.x*g.ratio};return {x:g.center.x+u.x*Math.cos(a)+v.x*Math.sin(a),y:g.center.y+u.y*Math.cos(a)+v.y*Math.sin(a),z:g.center.z};}
 return {x:g.center.x+g.radius*Math.cos(a),y:g.center.y+g.radius*Math.sin(a),z:g.center.z};
}
// Ellipse circumference requires quadrature, not circular radius*sweep.
export function conicGuideLength(g){if(g.kind!=='ELLIPSE')return g.radius*g.sweep;const a=Math.hypot(g.majorAxis.x,g.majorAxis.y),b=a*g.ratio,n=2048,h=g.sweep/n,speed=t=>Math.hypot(a*Math.sin(t),b*Math.cos(t));let sum=speed(g.startAngle)+speed(g.startAngle+g.sweep);for(let i=1;i<n;i++)sum+=(i%2?4:2)*speed(g.startAngle+i*h);return sum*h/3;}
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
