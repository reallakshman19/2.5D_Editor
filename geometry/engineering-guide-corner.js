// Exact finite XY corner solver. A guide is not a pressure fitting.
const sub=(a,b)=>({x:a.x-b.x,y:a.y-b.y,z:a.z-b.z}),add=(a,b)=>({x:a.x+b.x,y:a.y+b.y,z:a.z+b.z}),mul=(a,k)=>({x:a.x*k,y:a.y*k,z:a.z*k}),len=a=>Math.hypot(a.x,a.y,a.z),cross=(a,b)=>a.x*b.y-a.y*b.x,dot=(a,b)=>a.x*b.x+a.y*b.y+a.z*b.z;
const EPS=1e-6,TAU=2*Math.PI,norm=a=>((a%TAU)+TAU)%TAU;
export function solveGuideCorner(first,second,op){
 const pairs=first.flatMap((p,i)=>second.map((q,j)=>({i,j,p,q}))).filter(x=>len(sub(x.p,x.q))<=EPS);
 if(pairs.length!==1)throw Error('Select two lines sharing exactly one endpoint; no automatic gap closure');
 const {i,j,p}=pairs[0],a=first[1-i],b=second[1-j],va=sub(a,p),vb=sub(b,p),la=len(va),lb=len(vb);
 if(Math.abs(va.z)>EPS||Math.abs(vb.z)>EPS)throw Error('Corner needs two lines on the same XY plane');
 if(la<=EPS||lb<=EPS)throw Error('Corner line is too short');
 const u=mul(va,1/la),v=mul(vb,1/lb),theta=Math.acos(Math.max(-1,Math.min(1,dot(u,v))));
 if(theta<1e-8||Math.PI-theta<1e-8)throw Error('Parallel or overlapping lines do not define a corner');
 let d1,d2,conic=null;
 if(op.kind==='fillet'){const radius=op.radius;if(!Number.isFinite(radius)||radius<=0)throw Error('Enter a positive fillet radius');d1=d2=radius/Math.tan(theta/2);}
 else if(op.kind==='chamfer'){d1=op.distance1;d2=op.distance2;}
 else throw Error('Unknown corner operation');
 if(![d1,d2].every(d=>Number.isFinite(d)&&d>EPS)||d1>=la-EPS||d2>=lb-EPS)throw Error('Corner setback exceeds available finite line length');
 const t1=add(p,mul(u,d1)),t2=add(p,mul(v,d2));
 if(op.kind==='fillet'){
  const bis=add(u,v),center=add(p,mul(bis,op.radius/(Math.sin(theta/2)*len(bis)))),r1=sub(t1,center),r2=sub(t2,center),ccw=cross(r1,r2)>0,start=ccw?r1:r2;
  conic={kind:'ARC',center,normal:{x:0,y:0,z:1},radius:op.radius,startAngle:norm(Math.atan2(start.y,start.x)),sweep:Math.PI-theta};
 }
 const trim=(pts,k,t)=>pts.map((x,n)=>n===k?t:x);
 return {first:trim(first,i,t1),second:trim(second,j,t2),tangents:[t1,t2],conic};
}
