import {sampleNativeSpline} from './cad/native-curves.js';
const valid=p=>p&&[p.x,p.y,p.z].every(Number.isFinite);
const same=(a,b)=>a.x===b.x&&a.y===b.y&&a.z===b.z;
export function createPathGuide(kind,points){
 if(!['LINE','POLYLINE','SPLINE'].includes(kind)||!Array.isArray(points)||points.length<2||kind==='LINE'&&points.length!==2||!points.every(valid))throw Error('Choose valid construction points');
 if(points.some((p,i)=>i&&same(p,points[i-1])))throw Error('Consecutive construction points must be distinct');
 const definition=points.map(p=>({...p}));
 if(kind!=='SPLINE')return {kind,definition,closed:kind==='POLYLINE'&&same(definition[0],definition.at(-1))};
 // Open clamped control-point B-spline; no interpolation promise.
 const degree=Math.min(3,definition.length-1),n=definition.length;
 const knots=[...Array(degree+1).fill(0),...Array.from({length:n-degree-1},(_,i)=>(i+1)/(n-degree)),...Array(degree+1).fill(1)];
 return {kind,definition,closed:false,spline:{degree,controlPoints:definition.map(p=>({...p})),knots}};
}
export const samplePathGuide=g=>g.spline?sampleNativeSpline(g.spline):g.definition.map(p=>({...p}));
export function translatePathGuide(g,d){
 const move=p=>({x:p.x+d.dx,y:p.y+d.dy,z:p.z+d.dz});
 return {...g,definition:g.definition.map(move),...(g.spline?{spline:{...g.spline,controlPoints:g.spline.controlPoints.map(move)}}:{})};
}
