// Straight pipes, true bends and reducers as the round shapes of the format, solid to the outside diameter,
// as review files of plant systems have them. The model proposes the shape and the finished solid decides:
// a part that is trimmed, bent another way or not round keeps its faces.
import {componentOutsideDiameter} from '../../core/engineering/physical-dimensions.js';
import {modelDirection,modelPoint} from '../../core/engineering/scene-axes.js';
import {reducerProfile} from '../../geometry/annular-wall-kernel.js';

const list=v=>[v.x,v.y,v.z],finite=p=>p&&list(p).every(Number.isFinite);
export const sub=(a,b)=>a.map((v,k)=>v-b[k]),dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2],length=a=>Math.hypot(...a);
export const along=(a,d,s)=>a.map((v,k)=>v+d[k]*s),unit=a=>{const l=length(a);return a.map(v=>v/l);};
export const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
/** Any direction square to z. */
export const square=z=>unit(cross(Math.abs(z[1])<.9?[0,1,0]:[1,0,0],z));

/** A round bar from a to b; with another radius at b it is a cone. */
export function bar(a,b,radius,to=radius){
 const d=sub(b,a),l=length(d);if(!(l>1e-3))return null;const z=d.map(v=>v/l),at=along(a,d,.5);
 return to===radius?{kind:'cylinder',radius,length:l,at,x:square(z),z}:{kind:'cone',from:radius,to,length:l,shift:0,at,x:square(z),z};
}
/** The bend from a to b whose straight lines meet in corner; null when no circle fits. */
export function bend(a,corner,b,radius){
 const u=sub(corner,a),v=sub(b,corner),l=length(u),m=length(v);if(!(l>1e-6&&m>1e-6)||Math.abs(l-m)>1e-5*Math.max(l,m))return null;
 const angle=Math.acos(Math.max(-1,Math.min(1,dot(u,v)/(l*m))));if(angle<1e-3||angle>Math.PI-1e-3)return null;
 // z is the axis the bend turns about, x points from its centre to the start.
 const z=unit(cross(u,v)),x=cross(u.map(c=>c/l),z),R=l/Math.tan(angle/2);
 return {kind:'torus',bend:R,radius,angle,at:along(a,x,-R),x,z};
}

/** The largest distance of the points from the middle line of a shape, and whether they lie at both its ends. */
function measure(shape,points,slack){
 const y=cross(shape.z,shape.x);let radius=0,first=0,last=0;
 for(const p of points){
  const d=sub(p,shape.at);let r;
  if(shape.kind==='torus'){
   const h=dot(d,shape.z),u=dot(d,shape.x),v=dot(d,y),s=Math.atan2(v,u)*shape.bend;r=Math.hypot(Math.hypot(u,v)-shape.bend,h);
   if(s<-slack||s>shape.angle*shape.bend+slack)return null;if(s<slack)first=Math.max(first,r);if(s>shape.angle*shape.bend-slack)last=Math.max(last,r);
  }else{
   const t=dot(d,shape.z),end=Math.sign(t);if(Math.abs(Math.abs(t)-shape.length/2)>slack)return null;
   r=length(along(along(d,shape.z,-t),shape.x,-end*(shape.shift||0)/2));if(end<0)first=Math.max(first,r);else last=Math.max(last,r);
  }
  radius=Math.max(radius,r);
 }
 return {radius,first,last};
}
/**
 * @param {{type:string, geometry:Object, attributes:Object}} source the part in the model, mm and Z up
 * @param {number[][]} points corners of its finished solid, in the same axes
 * @returns {?Object} a shape for rvm-file.js, or null when only its faces describe it
 */
export function exactShape({type,geometry:g={},attributes={}},points){
 if(g.equipmentJoint||g.equipmentJoints||!finite(g.ep1)||!finite(g.ep2)||!points.length)return null;
 const od=componentOutsideDiameter({geometry:g,attributes}),radius=od===null?0:od/2;let shape=null;
 if(type==='PIPE')shape=bar(list(g.ep1),list(g.ep2),radius);
 else if((type==='ELBOW'||type==='BEND')&&finite(g.cp))shape=bend(list(g.ep1),list(g.cp),list(g.ep2),radius);
 else if(/REDUCER/.test(type)){
  const r=reducerProfile({type,geometry:g,attributes});
  if(r){
   const a=list(modelPoint(r.a)),b=list(modelPoint(r.b)),z=unit(r.axis?list(modelDirection(r.axis)):sub(b,a)),off=along(sub(b,a),z,-r.axialLength*1000),shift=length(off)<1e-3?0:length(off);
   shape={kind:'cone',from:r.outerA*1000,to:r.outerB*1000,length:r.axialLength*1000,shift,at:along(a,sub(b,a),.5),x:shift?off.map(v=>v/shift):square(z),z};
  }
 }
 if(!shape)return null;
 // The solid's corners are single precision in the scene, so they are coarser far from the origin.
 const slack=.05+3e-7*Math.max(...points[0].map(Math.abs)),m=measure(shape,points,slack);if(!m)return null;
 if(shape.kind==='cone')return Math.abs(m.first-shape.from)<=slack&&Math.abs(m.last-shape.to)<=slack?shape:null;
 // Without an outside diameter in the model, the solid shows which one stands in for it.
 if(!shape.radius)shape.radius=m.radius;
 const fits=[m.first,m.last,m.radius].every(r=>Math.abs(r-shape.radius)<=slack);return fits&&(shape.kind!=='torus'||shape.bend>shape.radius)?shape:null;
}
