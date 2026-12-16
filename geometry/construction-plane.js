// Canonical engineering WCS mm; view is an initial plane suggestion only.
const axes=['x','y','z'],fixed={XY:'z',XZ:'y',YZ:'x'};
// E-05: Front/Back look along North (XZ plane); Left/Right look along East (YZ plane).
export const constructionPlaneForView=p=>['front','back'].includes(p)?'XZ':['left','right'].includes(p)?'YZ':'XY';
export function constructionFrame(plane,origin){
 if(!Object.hasOwn(fixed,plane)||!axes.every(k=>Number.isFinite(origin?.[k])))throw Error('Choose a finite construction plane');
 const u=plane==='YZ'?{x:0,y:1,z:0}:{x:1,y:0,z:0},v=plane==='XY'?{x:0,y:1,z:0}:{x:0,y:0,z:1};
 const n={x:u.y*v.z-u.z*v.y,y:u.z*v.x-u.x*v.z,z:u.x*v.y-u.y*v.x};
 return {plane,origin:{...origin},u,v,n,fixed:fixed[plane]};
}
const dot=(a,b)=>axes.reduce((s,k)=>s+a[k]*b[k],0),sub=(a,b)=>Object.fromEntries(axes.map(k=>[k,a[k]-b[k]]));
export function localDefinition(points,plane){
 const frame=constructionFrame(plane,points[0]);
 const local=points.map(p=>{if(!axes.every(k=>Number.isFinite(p?.[k])))throw Error('Enter finite WCS points');const d=sub(p,frame.origin);
  if(Math.abs(dot(d,frame.n))>Math.max(1e-9,16*Number.EPSILON*Math.max(1,...axes.map(k=>Math.abs(p[k])))))throw Error('Guide points must share the selected '+plane+' plane');
  return {x:dot(d,frame.u),y:dot(d,frame.v),z:0};
 });return {frame,local};
}
export const frameVector=(f,p)=>Object.fromEntries(axes.map(k=>[k,p.x*f.u[k]+p.y*f.v[k]+(p.z??0)*f.n[k]]));
export const framePoint=(f,p)=>{const v=frameVector(f,p);return Object.fromEntries(axes.map(k=>[k,f.origin[k]+v[k]]));};
export function intersectConstructionPlane(rayOrigin,rayDirection,plane,offset){
 if(!Number.isFinite(offset)||!axes.every(k=>Number.isFinite(rayOrigin?.[k])&&Number.isFinite(rayDirection?.[k])))return null;
 const k=fixed[plane],norm=Math.hypot(...axes.map(a=>rayDirection[a]));if(!k||!norm||Math.abs(rayDirection[k])/norm<1e-10)return null;
 const t=(offset-rayOrigin[k])/rayDirection[k];if(t<0||!Number.isFinite(t))return null;
 const p=Object.fromEntries(axes.map(a=>[a,a===k?offset:rayOrigin[a]+t*rayDirection[a]]));return axes.every(a=>Number.isFinite(p[a]))?p:null;
}
export function pointOnConstructionPlane(p,plane,offset){const k=fixed[plane];return Boolean(k&&p&&Number.isFinite(offset)&&Math.abs(p[k]-offset)<=1e-8);}
