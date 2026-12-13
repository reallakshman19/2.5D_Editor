// Exact authored XY guide parameters, independent of renderer tessellation.
const TAU=2*Math.PI;
const finitePoint=p=>p&&[p.x,p.y,p.z].every(Number.isFinite);
const xyAngle=(c,p)=>Math.atan2(p.y-c.y,p.x-c.x);
const positive=a=>((a%TAU)+TAU)%TAU;
export function createPlanarConicGuide(type,points){
 if(!['CIRCLE','ARC'].includes(type)||points.length!==(type==='CIRCLE'?2:3)||!points.every(finitePoint))throw Error('Select finite conic definition points');
 const [center,start,end]=points;
 if(points.some(p=>p.z!==center.z))throw Error('Conic guide points must share the active XY plane');
 const radius=Math.hypot(start.x-center.x,start.y-center.y);
 if(!(radius>0))throw Error('Select a nonzero guide radius');
 const startAngle=xyAngle(center,start);
 if(end&&end.x===center.x&&end.y===center.y)throw Error('Select a nonzero arc end direction');
 const sweep=type==='CIRCLE'?TAU:positive(xyAngle(center,end)-startAngle);
 if(!(sweep>0))throw Error('Select a distinct arc end direction');
 return {kind:type,center:{...center},normal:{x:0,y:0,z:1},radius,startAngle,sweep};
}
export function conicGuidePoint(g,t){
 const a=g.startAngle+g.sweep*t;
 return {x:g.center.x+g.radius*Math.cos(a),y:g.center.y+g.radius*Math.sin(a),z:g.center.z};
}
export function conicGuideLength(g){return g.radius*g.sweep;}
export function translateConicGuide(g,delta){
 return {...g,center:{x:g.center.x+delta.dx,y:g.center.y+delta.dy,z:g.center.z+delta.dz}};
}
// Display subdivision only. Exact radius/centre/sweep remain the source of truth.
export function sampleConicGuide(g){
 const segments=Math.max(1,Math.ceil(g.sweep/TAU*64));
 const points=Array.from({length:segments+1},(_,i)=>conicGuidePoint(g,i/segments));
 if(g.kind==='CIRCLE')points[segments]={...points[0]};
 return points;
}
