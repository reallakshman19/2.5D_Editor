import {selectFacetBudget,validateChordBudget} from './geometry-tessellation-budget.js';
// Bounded analytic/section kernel. Exact polyhedral extrusion (holes included),
// placed-section sweep, and explicit tessellation. Not a general BREP Boolean solver.
import {Earcut} from '../../vendor/earcut-r160/earcut.js';
import {validateTransform,validateAsset,validateMesh,FRAME,IDENTITY_BASIS} from '../../vendor/geometry-contract/geometry-contract.mjs';
const I=IDENTITY_BASIS,fail=m=>{throw Error(m)}, finite=n=>typeof n==='number'&&Number.isFinite(n);
const sub=(a,b)=>a.map((x,k)=>x-b[k]),dot=(a,b)=>a.reduce((s,v,k)=>s+v*b[k],0);
const area=l=>l.reduce((s,p,i)=>{const q=l[(i+1)%l.length];return s+p[0]*q[1]-p[1]*q[0]},0)/2;
const orient=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
const on=(a,b,p)=>orient(a,b,p)===0&&[0,1].every(k=>p[k]>=Math.min(a[k],b[k])&&p[k]<=Math.max(a[k],b[k]));
const intersects=(a,b,c,d)=>on(a,b,c)||on(a,b,d)||on(c,d,a)||on(c,d,b)||(Math.sign(orient(a,b,c))*Math.sign(orient(a,b,d))<0&&Math.sign(orient(c,d,a))*Math.sign(orient(c,d,b))<0);
function inside(p,l){
 let hit=false;for(let i=0,j=l.length-1;i<l.length;j=i++){const a=l[i],b=l[j];if(on(a,b,p))return false;if((a[1]>p[1])!==(b[1]>p[1])&&p[0]<(b[0]-a[0])*(p[1]-a[1])/(b[1]-a[1])+a[0])hit=!hit;}return hit;
}
// Earcut may omit a collinear vertex on a cap edge. Split that edge at
// original input vertices so caps and side walls use identical edge incidence.
function conformingCap(tri,points){
 const queue=[];for(let i=0;i<tri.length;i+=3)queue.push(tri.slice(i,i+3));
 const result=[];
 while(queue.length){
  const t=queue.pop();let split=false;
  for(let e=0;e<3&&!split;e++){
   const a=t[e],b=t[(e+1)%3],c=t[(e+2)%3],A=points[a],B=points[b],v=sub(B,A),d=dot(v,v);
   const between=points.map((P,i)=>({i,t:dot(sub(P,A),v)/d})).filter(o=>!t.includes(o.i)&&o.t>0&&o.t<1&&on(A,B,points[o.i])).sort((x,y)=>x.t-y.t);
   if(between.length){const chain=[a,...between.map(x=>x.i),b];for(let j=0;j<chain.length-1;j++)queue.push([chain[j],chain[j+1],c]);split=true;}
  }
  if(!split)result.push(...t);
 }
 return result;
}
function profile(outer,holes=[]){
 if(!Array.isArray(holes)||!Array.isArray(outer))fail('Outer and hole loops required');
 const loops=[outer,...holes].map((l,i)=>{
  if(!Array.isArray(l)||l.length<3||l.some(p=>!Array.isArray(p)||p.length!==2||!p.every(finite)))fail('Invalid planar loop');
  const A=area(l);if(!finite(A)||!A)fail('Zero-area loop');
  for(let a=0;a<l.length;a++){
   if(l[a].every((v,k)=>v===l[(a+1)%l.length][k]))fail('Repeated loop vertex');
   for(let b=a+1;b<l.length;b++)if(b!==a+1&&!(a===0&&b===l.length-1)&&intersects(l[a],l[(a+1)%l.length],l[b],l[(b+1)%l.length]))fail('Self-intersecting loop');
  }
  return (A>0)===(i===0)?l.map(p=>[...p]):[...l].reverse().map(p=>[...p]);
 });
 for(let i=1;i<loops.length;i++){
  if(!inside(loops[i][0],loops[0]))fail('Hole is not strictly inside outer loop');
  for(let j=0;j<i;j++){
   if(j&& (inside(loops[i][0],loops[j])||inside(loops[j][0],loops[i])))fail('Nested or overlapping holes');
   const a=loops[i],b=loops[j];for(let k=0;k<a.length;k++)for(let m=0;m<b.length;m++)if(intersects(a[k],a[(k+1)%a.length],b[m],b[(m+1)%b.length]))fail('Touching/intersecting loops');
  }
 }
 const points=loops.flat(),cuts=loops.slice(1).map((_,i)=>loops.slice(0,i+1).reduce((s,l)=>s+l.length,0)),tri=conformingCap(Earcut.triangulate(points.flat(),cuts,2),points);
 const expected=loops.reduce((s,l)=>s+area(l),0),observed=tri.reduce((s,n,i)=>i%3?s:s+Math.abs(orient(points[n],points[tri[i+1]],points[tri[i+2]]))/2,0);
 if(!(expected>0)||Math.abs(expected-observed)>1e-9*Math.max(1,expected))fail('Cap triangulation does not cover requested profile area');
 return {loops,points,tri};
}
function section(frame,p){return frame.originMm.map((x,k)=>x+frame.basis.x[k]*p[0]+frame.basis.y[k]*p[1]);}
function mesh(positionsMm,indices){const m={positionsMm,indices,topology:'closed'};validateMesh(m);return m;}
function caps(indices,p,offset,positive){
 for(let i=0;i<p.tri.length;i+=3){let [a,b,c]=p.tri.slice(i,i+3);if((orient(p.points[a],p.points[b],p.points[c])>0)!==positive)[b,c]=[c,b];indices.push(offset+a,offset+b,offset+c);}
}
function connect(indices,p,a,b){
 let k=0;for(const loop of p.loops){for(let i=0;i<loop.length;i++){const j=k+(i+1)%loop.length,h=k+i;indices.push(a+h,a+j,b+h,a+j,b+j,b+h);}k+=loop.length;}
}
const frame=(z,x=0,y=0)=>({originMm:[x,y,z],basis:I});
export function sweepProfile({outer,holes=[],sections,closed=false}){
 if(!Array.isArray(sections)||sections.length<(closed?3:2))fail('At least two ordered section frames required');
 const p=profile(outer,holes),frames=sections.map(validateTransform),n=p.points.length,positions=[],indices=[];
 for(const f of frames)for(const pt of p.points)positions.push(...section(f,pt));
 for(let i=0;i<(closed?frames.length:frames.length-1);i++){
  const j=(i+1)%frames.length,d=sub(frames[j].originMm,frames[i].originMm);
  if(!(dot(d,frames[i].basis.z)>0&&dot(d,frames[j].basis.z)>0))fail('Section sequence reverses, is coincident, or is not forward of both planes');
  connect(indices,p,i*n,j*n);
 }
 if(!closed){caps(indices,p,0,false);caps(indices,p,(frames.length-1)*n,true);}
 return mesh(positions,indices);
}
export function extrudeProfile({outer,holes=[],heightMm}){
 if(!finite(heightMm)||heightMm<=0)fail('Positive extrusion height required');
 return sweepProfile({outer,holes,sections:[frame(-heightMm/2),frame(heightMm/2)]});
}
// User-authored differently sized end profiles with equal vertex topology.
function taper(lo,hi,height,offset){
 const a=profile(lo),b=profile(hi);if(a.points.length!==b.points.length)fail('Taper section size mismatch');
 const n=a.points.length,positions=[...a.points.flatMap(p=>[p[0],p[1],-height/2]),...b.points.flatMap(p=>[p[0]+offset[0],p[1]+offset[1],height/2])],indices=[];
 connect(indices,a,0,n);caps(indices,a,0,false);caps(indices,b,n,true);return mesh(positions,indices);
}
const circle=(r,n)=>Array.from({length:n},(_,i)=>[r*Math.cos(i*2*Math.PI/n),r*Math.sin(i*2*Math.PI/n)]);
const rect=(x,y)=>[[-x/2,-y/2],[x/2,-y/2],[x/2,y/2],[-x/2,y/2]];
function cone(p,n){
 const bottom=p.radiusBottom>0,r=bottom?p.radiusBottom:p.radiusTop,loop=profile(circle(r,n)),positions=loop.points.flatMap(v=>[v[0]+(bottom?0:p.offsetX),v[1]+(bottom?0:p.offsetY),bottom?-p.height/2:p.height/2]),indices=[];
 positions.push(bottom?p.offsetX:0,bottom?p.offsetY:0,bottom?p.height/2:-p.height/2);
 caps(indices,loop,0,!bottom);
 for(let i=0;i<n;i++){const j=(i+1)%n;indices.push(...(bottom?[i,j,n]:[j,i,n]));}
 return mesh(positions,indices);
}
function sphere(radius,n,m){
 const positions=[0,0,-radius],indices=[];
 for(let i=1;i<m;i++){const t=-Math.PI/2+Math.PI*i/m;for(const p of circle(radius*Math.cos(t),n))positions.push(...p,radius*Math.sin(t));}
 const top=positions.length/3;positions.push(0,0,radius);
 for(let j=0;j<n;j++)indices.push(0,1+(j+1)%n,1+j);
 for(let i=1;i<m-1;i++)for(let j=0;j<n;j++){const a=1+(i-1)*n+j,b=1+(i-1)*n+(j+1)%n,c=a+n,d=b+n;indices.push(a,b,c,b,d,c);}
 for(let j=0;j<n;j++)indices.push(top,1+(m-2)*n+j,1+(m-2)*n+(j+1)%n);
 return mesh(positions,indices);
}
function torus(p,n,m){
 const closed=Math.abs(p.sweepAngleRad-2*Math.PI)<1e-12,sections=Array.from({length:closed?m:m+1},(_,i)=>{
  const t=p.sweepAngleRad*i/m,c=Math.cos(t),s=Math.sin(t);
  return {originMm:[p.bendRadius*c,p.bendRadius*s,0],basis:{x:[c,s,0],y:[0,0,-1],z:[-s,c,0]}};
 });
 return sweepProfile({outer:circle(p.tubeRadius,n),sections,closed});
}
export function validateTessellation(config){
 const n=config?.radialSegments,m=config?.longitudinalSegments;
 if(!Number.isInteger(n)||n<8||n>256||!Number.isInteger(m)||m<4||m>512)fail('Explicit tessellation: radial 8–256, longitudinal 4–512');
 const chordErrorMm=validateChordBudget(config?.chordErrorMm);
 return {radialSegments:n,longitudinalSegments:m,...(chordErrorMm!=null?{chordErrorMm}:{})};
}
export function tessellateAsset(asset,config){
 validateAsset(asset);
 if(asset.kind==='mesh')return asset.parameters;
 const {radialSegments:n,longitudinalSegments:m}=selectFacetBudget(asset,validateTessellation(config)),p=asset.parameters;
 let result;
 switch(asset.kind){
 case 'box':result=extrudeProfile({outer:rect(...p.lengths.slice(0,2)),heightMm:p.lengths[2]});break;
 case 'cylinder':result=extrudeProfile({outer:circle(p.radius,n),heightMm:p.length});break;
 case 'sphere':result=sphere(p.diameter/2,n,m);break;
 case 'pyramid':{const [x,y]=p.offset;result=taper(rect(...p.bottom),rect(...p.top),p.height,p.offset);for(let i=0;i<result.positionsMm.length;i+=3){result.positionsMm[i]-=x/2;result.positionsMm[i+1]-=y/2;}break;}
 case 'snout':result=p.radiusBottom&&p.radiusTop?taper(circle(p.radiusBottom,n),circle(p.radiusTop,n),p.height,[p.offsetX,p.offsetY]):cone(p,n);break;
 case 'elbow':result=torus(p,n,m);break;
 default:fail('No tessellation for asset kind '+asset.kind);
 }
 return result;
}
export function authoredAsset(kind,parameters,config){
 if(kind==='extrusion'||kind==='sweep'){
  const p=kind==='extrusion'?extrudeProfile(parameters):sweepProfile(parameters);
  return {kind:'mesh',frame:FRAME,parameters:p,resolution:{method:kind,source:parameters,scope:'planar through-holes or explicit section frames; no general self-intersection/Boolean proof'}};
 }
 // Torus asset stays analytic in exchange, tessellated by the selected RVM profile.
 if(kind==='elbow'){const asset={kind,frame:FRAME,parameters};validateAsset(asset);validateTessellation(config);return asset;}
 return validateAsset({kind,frame:FRAME,parameters});
}
