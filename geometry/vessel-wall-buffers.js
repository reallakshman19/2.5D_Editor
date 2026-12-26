import {sceneXYZ} from '../core/engineering/scene-axes.js';
import {meridianAtRadius,meridianPoint,vesselFrame,vAdd,vCross,vScale,vSub} from '../core/engineering/vessel-profile.js';

const halfPi=Math.PI/2,axes=['START','END'];
const angleRows=n=>Array.from({length:n},(_,i)=>2*Math.PI*i/n);
function computedHead(head,R,I){
 const {profile,depthMm,wallMm,boreRadiusMm=0}=head||{};
 if(!['FLAT','ELLIPSOIDAL'].includes(profile)||!(depthMm>0&&wallMm>0&&wallMm<R)||
  !(boreRadiusMm>=0&&boreRadiusMm<Math.min(I,R-wallMm))||
  profile==='ELLIPSOIDAL'&&wallMm>=Math.min(depthMm*depthMm/R,R*R/depthMm))return null;
 return {profile,depthMm,wallMm,boreRadiusMm};
}

// Both cylindrical-wall kernels hand off their actual seam rings here. The
// head surfaces share those vertices, including for a shell with radial holes.
export function appendVesselEnd(g,side,{outer,inner,phiOuter,phiInner,lengthMm,vertex,strip}){
 const R=g.odMm/2,I=R-g.wallThicknessMm,head=computedHead(g.vesselHeads?.[side],R,I);
 const start=side==='START',base=start?0:lengthMm,direction=start?-1:1;
 if(!head){
  if(start)strip(inner,outer);else strip(outer,inner);
  return;
 }
 const cut=head.boreRadiusMm;
 const ring=(r,z,phis)=>{
  const axial=base+direction*z;
  if(r===0)return new Array(phis.length).fill(vertex(axial,0,0));
  return phis.map(phi=>vertex(axial,r,phi));
 };
 let current=outer;
 if(head.profile==='FLAT'){
  const face=ring(R,head.depthMm,phiOuter),outerCut=ring(cut,head.depthMm,phiOuter),innerCut=ring(cut,0,phiInner);
  strip(current,face,start);strip(face,outerCut,start);
  if(cut>0)strip(outerCut,innerCut,start);
  strip(innerCut,inner,start);
  return;
 }
 function surface(baseRing,inside,phis){
  let prior=baseRing;
  if(inside&&Math.abs(I-(R-head.wallMm))>1e-6){
   const rim=ring(R-head.wallMm,0,phis);strip(rim,prior,start);prior=rim;
  }
  const endAngle=meridianAtRadius(head,R,cut,inside).angle,slices=24;
  for(let j=1;j<=slices;j++){
   const angle=halfPi+(endAngle-halfPi)*j/slices,p=meridianPoint(head,R,angle,inside);
   const next=ring(j===slices?cut:p.r,p.z,phis);
   if(inside)strip(next,prior,start);else strip(prior,next,start);
   prior=next;
  }
  return prior;
 }
 const hi=surface(current,false,phiOuter),lo=surface(inner,true,phiInner);
 if(cut>0)strip(hi,lo,start);
}

export function vesselWallBuffers(component,segments,{precision=Float32Array}={}){
 const g=component.geometry||{},wall=g.wallThicknessMm;
 if(!g.vesselHeads||!Number.isInteger(segments)||segments<8||!(wall>0&&wall<g.odMm/2))return null;
 let f;try{f=vesselFrame(g);}catch{return null;}
 const angles=angleRows(segments),vertices=[],faces=[];
 function vertex(distance,r,angle){
  const p=vAdd(vScale(f.axis,distance),vAdd(vScale(f.zero,r*Math.cos(angle)),vScale(f.quarter,r*Math.sin(angle))));
  const i=vertices.length/3;vertices.push(...sceneXYZ(p.x,p.y,p.z));return i;
 }
 function strip(a,b,reverse=false){
  function face(i,j,k){if(i!==j&&j!==k&&i!==k)faces.push(...(reverse?[i,k,j]:[i,j,k]));}
  for(let i=0;i<segments;i++){const k=(i+1)%segments;face(a[i],a[k],b[i]);face(a[k],b[k],b[i]);}
 }
 const rings=axes.map((side,i)=>{
  const at=i*f.lengthMm,outer=angles.map(a=>vertex(at,f.radiusMm,a)),inner=angles.map(a=>vertex(at,f.radiusMm-wall,a));
  appendVesselEnd(g,side,{outer,inner,phiOuter:angles,phiInner:angles,lengthMm:f.lengthMm,vertex,strip});
  return {outer,inner};
 });
 strip(rings[0].outer,rings[1].outer);strip(rings[0].inner,rings[1].inner,true);
 return {positions:new precision(vertices),indices:new Uint32Array(faces),origin:f.origin,basis:'Dimensioned cylinder and authored vessel heads'};
}

export function vesselSaddleBuffers(component,segments,{precision=Float32Array}={}){
 const g=component.geometry?.vesselSaddle;
 if(!g||!Number.isInteger(segments)||segments<8)return null;
 const {widthMm,thicknessMm,wrapDeg,radiusMm,axis,radial,origin,center}=g;
 if(![widthMm,thicknessMm,wrapDeg,radiusMm].every(v=>Number.isFinite(v)&&v>0)||wrapDeg>180)return null;
 const side=vCross(axis,radial),vertices=[],indices=[],a=wrapDeg*Math.PI/180/2,n=Math.max(4,Math.round(segments*wrapDeg/360));
 for(let i=0;i<=n;i++){
  const phi=-a+i*2*a/n,normal=vAdd(vScale(radial,Math.cos(phi)),vScale(side,Math.sin(phi)));
  const half=widthMm/2,R=radiusMm+thicknessMm;
  for(const [x,r] of [[-half,R],[half,R],[half,radiusMm],[-half,radiusMm]]){
   const p=vAdd(vSub(center,origin),vAdd(vScale(axis,x),vScale(normal,r)));
   vertices.push(...sceneXYZ(p.x,p.y,p.z));
  }
 }
 for(let i=0;i<n;i++)for(let edge=0;edge<4;edge++){
  const a=i*4+edge,b=i*4+(edge+1)%4,c=a+4,d=b+4;
  indices.push(a,c,b,b,c,d);
 }
 indices.push(0,1,2,0,2,3);
 const end=n*4;indices.push(end,end+2,end+1,end,end+3,end+2);
 return {positions:new precision(vertices),indices:new Uint32Array(indices),origin,basis:'Dimensioned annular saddle plate'};
}
