// Triangles of a finished solid -> the flat faces a person sees, with their holes, and normals that run
// smoothly over gentle bends. A beam becomes 2 ends and its sides instead of some 200 triangles, so the
// file is smaller and the review program shows clean edges and round pipes.
const MM=1000,MICRON=.001;

/** Points on a grid of thousandths of a millimetre; equal ones get one number. `grid` is packed in place. */
export function weld(grid,count){
 let size=16;while(size<count*2)size*=2;
 const mask=size-1,table=new Int32Array(size).fill(-1),ids=new Int32Array(count);let kept=0;
 for(let i=0;i<count;i++){
  const x=grid[3*i],y=grid[3*i+1],z=grid[3*i+2];let slot=(Math.imul(x|0,73856093)^Math.imul(y|0,19349663)^Math.imul(z|0,83492791));slot=(slot^slot>>>15)&mask;
  for(let id;;slot=slot+1&mask){
   id=table[slot];if(id<0){table[slot]=ids[i]=kept;grid[3*kept]=x;grid[3*kept+1]=y;grid[3*kept+2]=z;kept++;break;}
   if(grid[3*id]===x&&grid[3*id+1]===y&&grid[3*id+2]===z){ids[i]=id;break;}
  }
 }
 return {ids,kept};
}
/** For every point, the triangles around it: those of point p are list[from[p]] … list[from[p+1]-1]. */
function around(corners,points){
 const from=new Int32Array(points+1);for(const p of corners)from[p+1]++;for(let p=0;p<points;p++)from[p+1]+=from[p];
 const next=from.slice(),list=new Int32Array(corners.length);for(let i=0;i<corners.length;i++)list[next[corners[i]]++]=(i/3)|0;
 return {from,list};
}
/** Large triangles first, roughly: a face takes its plane from the first one. */
function largestFirst(area){
 const rank=Uint8Array.from(area,a=>Math.min(127,Math.max(0,64-Math.floor(Math.log2(a))))),start=new Int32Array(129);for(const r of rank)start[r+1]++;for(let r=0;r<128;r++)start[r+1]+=start[r];
 const order=new Int32Array(area.length);for(let t=0;t<area.length;t++)order[start[rank[t]]++]=t;return order;
}
/**
 * @param {{positions:ArrayLike<number>, indices:?ArrayLike<number>}} geometry in metres
 * @param {number[]} stretch 3x3 by columns: the part of the placement that is not a turn (scale, mirror)
 * @returns {?{at:number[], box:number[], data:Uint8Array, closed:boolean}} mm around `at`; null without a surface
 */
export function wholeFaces({positions,indices},stretch,{flatMm=.002,smoothDeg=32}={}){
 const count=positions.length/3,grid=new Float64Array(3*count),lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity];
 for(let i=0;i<count;i++){const x=positions[3*i]*MM,y=positions[3*i+1]*MM,z=positions[3*i+2]*MM;for(let k=0;k<3;k++){const v=stretch[k]*x+stretch[3+k]*y+stretch[6+k]*z;grid[3*i+k]=v;if(v<lo[k])lo[k]=v;if(v>hi[k])hi[k]=v;}}
 const at=lo.map((v,k)=>Math.round((v+hi[k])/2));for(let i=0;i<grid.length;i++)grid[i]=Math.round((grid[i]-at[i%3])/MICRON)+0;
 const {ids,kept}=weld(grid,count),P=grid.subarray(0,3*kept).map(v=>v*MICRON);

 // Triangles with an area, their normals, and the triangle across each edge.
 const corners=[],normal=[],area=[],size=indices?indices.length:count;
 for(let i=0;i<size;i+=3){
  const a=ids[indices?indices[i]:i],b=ids[indices?indices[i+1]:i+1],c=ids[indices?indices[i+2]:i+2];if(a===b||b===c||a===c)continue;
  const ux=P[3*b]-P[3*a],uy=P[3*b+1]-P[3*a+1],uz=P[3*b+2]-P[3*a+2],vx=P[3*c]-P[3*a],vy=P[3*c+1]-P[3*a+1],vz=P[3*c+2]-P[3*a+2],x=uy*vz-uz*vy,y=uz*vx-ux*vz,z=ux*vy-uy*vx,l=Math.sqrt(x*x+y*y+z*z);
  if(l>1e-6){corners.push(a,b,c);normal.push(x/l,y/l,z/l);area.push(l/2);}
 }
 const T=area.length;if(!T)return null;
 const {from,list}=around(corners,kept),across=new Int32Array(3*T).fill(-1);let closed=true;
 for(let t=0;t<T;t++)for(let e=0;e<3;e++){
  const a=corners[3*t+e],b=corners[3*t+(e+1)%3],p=from[a+1]-from[a]<from[b+1]-from[b]?a:b;let same=0,opposite=0,other=-1;
  for(let i=from[p];i<from[p+1];i++){const s=list[i];for(let k=0;k<3;k++){const c=corners[3*s+k],d=corners[3*s+(k+1)%3];if(c===a&&d===b)same++;else if(c===b&&d===a){opposite++;other=s;}}}
  if(same!==opposite)closed=false;if(same===1&&opposite===1)across[3*t+e]=other;
 }
 // Seen from outside, faces turn left. A mirrored part would be inside out.
 let turned=false;
 if(closed){let volume=0;for(let t=0;t<T;t++){const [a,b,c]=[corners[3*t],corners[3*t+1],corners[3*t+2]];volume+=P[3*a]*(P[3*b+1]*P[3*c+2]-P[3*b+2]*P[3*c+1])+P[3*a+1]*(P[3*b+2]*P[3*c]-P[3*b]*P[3*c+2])+P[3*a+2]*(P[3*b]*P[3*c+1]-P[3*b+1]*P[3*c]);}turned=volume<0;}

 // Flat faces: from a triangle to its neighbours while they stay in its plane.
 const face=new Int32Array(T).fill(-1),faces=[];
 for(const seed of largestFirst(area)){
  if(face[seed]>=0)continue;const f=faces.length,members=[seed],x=normal[3*seed],y=normal[3*seed+1],z=normal[3*seed+2],o=3*corners[3*seed],d=x*P[o]+y*P[o+1]+z*P[o+2];face[seed]=f;
  for(let m=0;m<members.length;m++)for(let e=0;e<3;e++){
   const n=across[3*members[m]+e];if(n<0||face[n]>=0||normal[3*n]*x+normal[3*n+1]*y+normal[3*n+2]*z<.9999)continue;
   let flat=true;for(let k=0;k<3&&flat;k++){const p=3*corners[3*n+k];flat=Math.abs(x*P[p]+y*P[p+1]+z*P[p+2]-d)<=flatMm;}
   if(flat){face[n]=f;members.push(n);}
  }
  faces.push({members,n:[x,y,z]});
 }
 // The outline of each face and of its holes. A face without a clean outline stays in triangles.
 const next=new Int32Array(kept),mark=new Int32Array(kept).fill(-1),polygons=[];
 faces.forEach(({members,n},f)=>{
  let loops=null;
  if(members.length>1){
   const starts=[];let clean=true;
   for(const t of members)for(let e=0;e<3;e++){const s=across[3*t+e];if(s>=0&&face[s]===f)continue;const a=corners[3*t+e];if(mark[a]===f)clean=false;mark[a]=f;next[a]=corners[3*t+(e+1)%3];starts.push(a);}
   if(clean){
    loops=[];
    for(const start of starts){if(mark[start]!==f)continue;const loop=[];let p=start;do{loop.push(p);mark[p]=-1;p=next[p];}while(p!==start&&mark[p]===f);if(p!==start){loops=null;break;}loops.push(loop);}
   }
   if(loops){
    const sized=loops.map(loop=>{let s=0;for(let i=0;i<loop.length;i++){const a=3*loop[i],b=3*loop[(i+1)%loop.length];s+=n[0]*(P[a+1]*P[b+2]-P[a+2]*P[b+1])+n[1]*(P[a+2]*P[b]-P[a]*P[b+2])+n[2]*(P[a]*P[b+1]-P[a+1]*P[b]);}return {loop,s:s/2};}).sort((a,b)=>b.s-a.s),whole=members.reduce((s,t)=>s+area[t],0);
    // One outline, everything else a hole in it, and nothing lost.
    loops=sized.filter(l=>l.s>0).length===1&&sized.every(l=>l.loop.length>2)&&Math.abs(sized.reduce((s,l)=>s+l.s,0)-whole)<=1e-4*whole?sized.map(l=>l.loop):null;
   }
  }
  if(loops)polygons.push({n,loops});else for(const t of members)polygons.push({n,loops:[[corners[3*t],corners[3*t+1],corners[3*t+2]]]});
 });

 // Contours with a point and a normal for each corner, as the file holds them.
 let bytes=4;for(const {loops} of polygons){bytes+=4;for(const l of loops)bytes+=4+24*l.length;}
 const data=new Uint8Array(bytes),view=new DataView(data.buffer),limit=Math.cos(smoothDeg*Math.PI/180),sign=turned?-1:1;let q=0;const number=v=>{view.setUint32(q,v);q+=4;},real=v=>{view.setFloat32(q,v);q+=4;};
 number(polygons.length);
 for(const {n,loops} of polygons){
  number(loops.length);
  for(const loop of loops){
   number(loop.length);
   for(let i=0;i<loop.length;i++){
    const p=loop[turned?loop.length-1-i:i];let x=0,y=0,z=0;
    // Every triangle here that turns away only gently has a say, as much as its corner is wide.
    for(let j=from[p];j<from[p+1];j++){
     const t=list[j],nx=normal[3*t],ny=normal[3*t+1],nz=normal[3*t+2];if(nx*n[0]+ny*n[1]+nz*n[2]<limit)continue;
     const k=corners[3*t]===p?0:corners[3*t+1]===p?1:2,b=3*corners[3*t+(k+1)%3],c=3*corners[3*t+(k+2)%3],o=3*p,ux=P[b]-P[o],uy=P[b+1]-P[o+1],uz=P[b+2]-P[o+2],vx=P[c]-P[o],vy=P[c+1]-P[o+1],vz=P[c+2]-P[o+2];
     const w=Math.acos(Math.min(1,Math.max(-1,(ux*vx+uy*vy+uz*vz)/Math.sqrt((ux*ux+uy*uy+uz*uz)*(vx*vx+vy*vy+vz*vz)))));x+=w*nx;y+=w*ny;z+=w*nz;
    }
    const l=sign*Math.sqrt(x*x+y*y+z*z)||1;real(P[3*p]);real(P[3*p+1]);real(P[3*p+2]);real(x/l);real(y/l);real(z/l);
   }
  }
 }
 return {at,box:[...lo,...hi].map((v,k)=>v-at[k%3]),data,closed};
}
