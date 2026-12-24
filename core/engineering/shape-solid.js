// Walls, slabs and extrusions: one record each, and the closed solid it stands for. A wall is a line
// with height, thickness and openings; a slab or extrusion is a flat outline with holes and a height.
// Everything is in model millimetres; the record keeps its own axes, so it can stand at any angle.
import {perforatedPolygonSection} from '../../geometry/support-polygon-prism.js';
export const SHAPE='SHAPE';
export const SHAPE_KINDS=Object.freeze(['WALL','SLAB','EXTRUSION']);
export const SHAPE_WORDS=Object.freeze({WALL:'Wall',SLAB:'Slab',EXTRUSION:'Extrusion'});
export const OPENING_KINDS=Object.freeze(['DOOR','WINDOW','OPENING']);
export const OPENING_WORDS=Object.freeze({DOOR:'Door',WINDOW:'Window',OPENING:'Opening'});
export const MIN_MM=1;
const finite=p=>p&&[p.x,p.y,p.z].every(Number.isFinite),positive=v=>Number.isFinite(v)&&v>=MIN_MM;
const dot=(a,b)=>a.x*b.x+a.y*b.y+a.z*b.z,length=a=>Math.sqrt(dot(a,a)),cross=(a,b)=>({x:a.y*b.z-a.z*b.y,y:a.z*b.x-a.x*b.z,z:a.x*b.y-a.y*b.x});
const mm=v=>Math.round(v*10)/10+' mm';
export const isShape=c=>c?.type===SHAPE;
/** Parts that are a solid by themselves: no pipe ports, no bore, no place in piping counts. */
export const SOLID_TYPES=Object.freeze(['DERIVED-SOLID',SHAPE,'PLACED-OBJECT']),isSolidType=type=>SOLID_TYPES.includes(type);
/** Walls, slabs, extrusions and placed objects: edited together, with one command. */
export const isRoomPart=c=>isShape(c)||c?.type==='PLACED-OBJECT';
export const isWall=c=>isShape(c)&&c.geometry?.kind==='WALL';

/** The three directions of a record: along, across (to the left) and up. */
export function solidAxes(g){
 const x=g?.xAxis??{x:1,y:0,z:0},z=g?.zAxis??{x:0,y:0,z:1};
 if(!finite(g?.origin)||!finite(x)||!finite(z)||Math.abs(length(x)-1)>1e-6||Math.abs(length(z)-1)>1e-6||Math.abs(dot(x,z))>1e-6)return null;
 return {x,y:cross(z,x),z};
}
export const localToModel=(g,axes,p)=>({x:g.origin.x+p[0]*axes.x.x+p[1]*axes.y.x+p[2]*axes.z.x,y:g.origin.y+p[0]*axes.x.y+p[1]*axes.y.y+p[2]*axes.z.y,z:g.origin.z+p[0]*axes.x.z+p[1]*axes.y.z+p[2]*axes.z.z});
export function modelToLocal(g,axes,p){const d={x:p.x-g.origin.x,y:p.y-g.origin.y,z:p.z-g.origin.z};return [dot(d,axes.x),dot(d,axes.y),dot(d,axes.z)];}

const square=Object.freeze([0,0]);
/** How far each face of a wall runs past its line at both ends: [right face, left face]. */
export const wallEnds=g=>({start:g.ends?.start??square,end:g.ends?.end??square});
/** What is wrong with the openings of a wall, in words, or '' when all of them fit. */
export function openingProblem(g){
 const ends=wallEnds(g),from=-Math.min(...ends.start),to=g.lengthMm+Math.min(...ends.end),list=g.openings||[];
 for(const o of list){
  const word=OPENING_WORDS[o.kind]||'Opening';
  if(![o.alongMm,o.widthMm,o.sillMm,o.heightMm].every(Number.isFinite)||!positive(o.widthMm)||!positive(o.heightMm)||o.sillMm<0)return word+': enter a width and a height above 0, and a sill of 0 or more';
  if(o.alongMm<from+MIN_MM||o.alongMm+o.widthMm>to-MIN_MM)return word+' '+mm(o.widthMm)+' wide does not fit between the ends of the wall';
  if(o.sillMm+o.heightMm>g.heightMm-MIN_MM)return word+' reaches '+mm(o.sillMm+o.heightMm)+' and the wall is '+mm(g.heightMm)+' high';
 }
 for(let i=0;i<list.length;i++)for(let j=0;j<i;j++){const a=list[i],b=list[j];if(a.alongMm<b.alongMm+b.widthMm+MIN_MM&&b.alongMm<a.alongMm+a.widthMm+MIN_MM&&a.sillMm<b.sillMm+b.heightMm+MIN_MM&&b.sillMm<a.sillMm+a.heightMm+MIN_MM)return (OPENING_WORDS[a.kind]||'Opening')+' and '+(OPENING_WORDS[b.kind]||'opening').toLowerCase()+' overlap';}
 return '';
}
const text=ring=>ring.map(p=>p.join(',')).join(';');
const cache=new WeakMap();
/** The faces of the solid in its own axes, or null when the record can't be built. */
function sections(g){
 if(cache.has(g))return cache.get(g);let out=null;
 if(g.kind==='WALL'&&[g.lengthMm,g.heightMm,g.thicknessMm].every(positive)&&!openingProblem(g)){
  const H=g.heightMm,ends=wallEnds(g),floor=(g.openings||[]).filter(o=>o.sillMm<=0).sort((a,b)=>a.alongMm-b.alongMm),holes=(g.openings||[]).filter(o=>o.sillMm>0).map(o=>{const a=o.alongMm,b=a+o.widthMm,c=o.sillMm,d=c+o.heightMm;return [[a,c],[b,c],[b,d],[a,d]];});
  const cap=k=>{const a=-ends.start[k],b=g.lengthMm+ends.end[k];return perforatedPolygonSection(text([[a,0],...floor.flatMap(o=>[[o.alongMm,0],[o.alongMm,o.heightMm],[o.alongMm+o.widthMm,o.heightMm],[o.alongMm+o.widthMm,0]]),[b,0],[b,H],[a,H]]),holes.map(text).join('|'));};
  const right=cap(0),left=ends.start[0]===ends.start[1]&&ends.end[0]===ends.end[1]?right:cap(1);
  // Right is at minus half the thickness; length × height looks to the right.
  if(right&&left&&right.points.length===left.points.length)out={caps:[right,left],depths:[-g.thicknessMm/2,g.thicknessMm/2],at:([u,v],w)=>[u,w,v],turned:true};
 }else if((g.kind==='SLAB'||g.kind==='EXTRUSION')&&positive(g.heightMm)&&Array.isArray(g.outline)){
  const cap=perforatedPolygonSection(text(g.outline),(g.holes||[]).map(text).join('|'));
  // A slab hangs below its level, so that walls and furniture stand on it.
  if(cap)out={caps:[cap,cap],depths:g.kind==='SLAB'?[-g.heightMm,0]:[0,g.heightMm],at:([u,v],w)=>[u,v,w],turned:false};
 }
 cache.set(g,out);return out;
}
export const shapeProblem=c=>{
 const g=c?.geometry||{};if(!isShape(c)||!SHAPE_KINDS.includes(g.kind))return 'Unknown shape';if(!solidAxes(g))return 'Position or direction missing';
 if(g.kind==='WALL'){for(const [k,w] of [['lengthMm','length'],['heightMm','height'],['thicknessMm','thickness']])if(!positive(g[k]))return 'Enter a wall '+w+' of 1 mm or more';const p=openingProblem(g);if(p)return p;}
 else if(!positive(g.heightMm))return 'Enter a height of 1 mm or more';
 return sections(g)?'':g.kind==='WALL'?'The wall can not be built with these sizes':'The outline crosses itself, or a hole is not inside it';
};
/** Vertices (model directions, relative to the origin, mm) and triangles, with the exact volume and surface. */
export function shapeSolid(c){
 const g=c?.geometry||{},axes=isShape(c)&&solidAxes(g),s=axes&&sections(g);if(!s)return null;
 const [a,b]=s.caps,N=a.points.length,positions=new Float64Array(N*6),indices=[],box=[Infinity,Infinity,Infinity,-Infinity,-Infinity,-Infinity];
 s.caps.forEach((cap,k)=>cap.points.forEach((p,i)=>{const l=s.at(p,s.depths[k]);for(let j=0;j<3;j++){box[j]=Math.min(box[j],l[j]);box[j+3]=Math.max(box[j+3],l[j]);}const q=(k*N+i)*3;for(const [n,m] of [[0,'x'],[1,'y'],[2,'z']])positions[q+n]=l[0]*axes.x[m]+l[1]*axes.y[m]+l[2]*axes.z[m];}));
 const put=(i,j,k)=>s.turned?indices.push(i,k,j):indices.push(i,j,k);
 for(const [i,j,k] of a.faces)put(i,k,j);for(const [i,j,k] of b.faces)put(i+N,j+N,k+N);
 const depth=s.depths[1]-s.depths[0];let area=a.area+b.area;
 for(const ring of a.rings||[a.points.map((_,i)=>i)])for(let k=0;k<ring.length;k++){const i=ring[k],j=ring[(k+1)%ring.length];put(i,j,j+N);put(i,j+N,i+N);const A=a.points[i],B=a.points[j],C=b.points[i],wide=Math.hypot(B[0]-A[0],B[1]-A[1]),wide2=Math.hypot(b.points[j][0]-C[0],b.points[j][1]-C[1]),slant=((C[0]-A[0])*(B[1]-A[1])-(C[1]-A[1])*(B[0]-A[0]))/(wide||1);area+=(wide+wide2)/2*Math.hypot(depth,slant);}
 return {origin:g.origin,axes,positions,indices:new Uint32Array(indices),box:{min:box.slice(0,3),max:box.slice(3)},volumeMm3:(a.area+b.area)/2*depth,areaMm2:area};
}
/** Box and corners of any solid record in model millimetres, for snapping, selecting and measuring. */
export function shapeCorners(c){
 const g=c?.geometry||{},axes=isShape(c)&&solidAxes(g),s=axes&&sections(g);if(!s)return null;
 return s.caps.flatMap((cap,k)=>(cap.rings?cap.rings[0]:cap.points.map((_,i)=>i)).map(i=>localToModel(g,axes,s.at(cap.points[i],s.depths[k]))));
}
/** The two ends of the line a wall stands on. */
export function wallLine(c){const g=c.geometry,a=solidAxes(g);return a&&positive(g.lengthMm)?[{...g.origin},localToModel(g,a,[g.lengthMm,0,0])]:null;}
export function wallGeometry(start,end,{heightMm,thicknessMm,openings=[]}){
 const d={x:end.x-start.x,y:end.y-start.y},l=Math.hypot(d.x,d.y);if(!(l>=MIN_MM))throw Error('The wall is shorter than 1 mm');
 return {kind:'WALL',origin:{x:start.x,y:start.y,z:start.z},xAxis:{x:d.x/l,y:d.y/l,z:0},zAxis:{x:0,y:0,z:1},lengthMm:l,heightMm,thicknessMm,openings};
}
/** Outline points in the model become local; the first point is the origin. */
export function outlineGeometry(kind,points,heightMm,holes=[]){
 const o=points[0],local=ring=>ring.map(p=>[p.x-o.x,p.y-o.y]);
 return {kind,origin:{x:o.x,y:o.y,z:o.z},xAxis:{x:1,y:0,z:0},zAxis:{x:0,y:0,z:1},heightMm,outline:local(points),...(holes.length?{holes:holes.map(local)}:{})};
}
export const shapeRecord=(id,geometry,{name,group,material}={})=>({id,type:SHAPE,label:name||SHAPE_WORDS[geometry.kind],geometry,attributes:{NAME:name||SHAPE_WORDS[geometry.kind],GROUP:group||{WALL:'Walls',SLAB:'Slabs',EXTRUSION:'Objects'}[geometry.kind],...(material?{MATERIAL:material}:{})},metadata:{}});
