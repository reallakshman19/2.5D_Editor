// The parts of the model as the scene that the DWF writer takes: one object for each part, with the shape it
// has in the 3D view, under its discipline and line, with its name, colour and properties. Runs in a worker.
import {weld} from '../rvm/faces.js';
// Points on a grid of thousandths of a millimetre; a lid is flat within 0.05 mm.
const GRID=1000,LID=50,AS_IS=[1,0,0,0,1,0,0,0,1];

/** The scene of the app is in metres with Y up; the file is in millimetres with Z up, as the model. */
const placed=(m,x,y,z)=>[(m[0]*x+m[4]*y+m[8]*z+m[12])*1000,-(m[2]*x+m[6]*y+m[10]*z+m[14])*1000,(m[1]*x+m[5]*y+m[9]*z+m[13])*1000];
/** Turns around X, then Y, then Z, in degrees, as a matrix by rows. */
export function turnBy(degrees=[0,0,0]){
 const [a,b,c]=degrees.map(v=>(Number(v)||0)*Math.PI/180),[sa,sb,sc]=[a,b,c].map(Math.sin),[ca,cb,cc]=[a,b,c].map(Math.cos);
 return [cc*cb,cc*sb*sa-sc*ca,cc*sb*ca+sc*sa,sc*cb,sc*sb*sa+cc*ca,sc*sb*ca-cc*sa,-sb,cb*sa,cb*ca].map(v=>Math.round(v*1e15)/1e15);
}
/** What points up in the file. Y up is a quarter turn around X. */
export const TURNS=Object.freeze({Z:AS_IS,Y:turnBy([-90,0,0])});

/** Points in place, in mm, and triangles by point number. */
function bodyOf({positions,indices},matrix,turn){
 const count=positions.length/3,points=new Float64Array(3*count),t=turn===AS_IS?null:turn;
 for(let i=0;i<count;i++){
  let p=matrix?placed(matrix,positions[3*i],positions[3*i+1],positions[3*i+2]):[positions[3*i],positions[3*i+1],positions[3*i+2]];
  if(t)p=[0,3,6].map(r=>t[r]*p[0]+t[r+1]*p[1]+t[r+2]*p[2]);
  points[3*i]=p[0];points[3*i+1]=p[1];points[3*i+2]=p[2];
 }
 return {points,indices:indices||Uint32Array.from({length:count-count%3},(_,i)=>i)};
}
/** Flat lids for round openings, such as the ends of an elbow, which the pipes cover on the screen. Null: some opening has another form. */
function lids(grid,edges,kept){
 const next=new Map(),points=[],corners=[];
 for(const [key,n] of edges){if(!n)continue;if(Math.abs(n)>1)return null;const low=Math.floor(key/kept),high=key%kept,[a,b]=n>0?[low,high]:[high,low];if(next.has(a))return null;next.set(a,b);}
 while(next.size){
  const loop=[],[start]=next.keys();for(let p=start;;){const q=next.get(p);if(q===undefined)return null;next.delete(p);loop.push(p);p=q;if(p===start)break;}
  const middle=[0,1,2].map(k=>Math.round(loop.reduce((s,p)=>s+grid[3*p+k],0)/loop.length)),arms=loop.map(p=>[0,1,2].map(k=>grid[3*p+k]-middle[k])),sides=arms.map((u,i)=>{const v=arms[(i+1)%arms.length];return [v[1]*u[2]-v[2]*u[1],v[2]*u[0]-v[0]*u[2],v[0]*u[1]-v[1]*u[0]];}),sum=[0,1,2].map(k=>sides.reduce((s,n)=>s+n[k],0)),size=Math.hypot(...sum)||1;
  if(loop.length<3||!sides.every(n=>n[0]*sum[0]+n[1]*sum[1]+n[2]*sum[2]>0)||arms.some(u=>Math.abs(u[0]*sum[0]+u[1]*sum[1]+u[2]*sum[2])/size>LID))return null;
  const centre=kept+points.length;points.push(middle);loop.forEach((p,i)=>corners.push(centre,loop[(i+1)%loop.length],p));
 }
 return {points,corners};
}
/** Joins points that touch, so that a viewer sees one surface, closes round ends, and turns a mirrored body the right way out. */
function clean({points,indices},from){
 const count=points.length/3,all=new Float64Array(points.length);for(let i=0;i<all.length;i++)all[i]=Math.round((points[i]-from[i%3])*GRID)+0;
 if(!all.every(Number.isFinite))return null;
 const {ids,kept}=weld(all,count),corners=[],edges=new Map();let grid=all.subarray(0,3*kept),closed=true;
 for(let i=0;i+2<indices.length;i+=3){
  const a=ids[indices[i]],b=ids[indices[i+1]],c=ids[indices[i+2]];if(a===b||b===c||a===c)continue;corners.push(a,b,c);
  for(const [p,q] of [[a,b],[b,c],[c,a]]){const key=p<q?p*kept+q:q*kept+p;edges.set(key,(edges.get(key)||0)+(p<q?1:-1));}
 }
 if(!corners.length)return null;
 for(const n of edges.values())if(n){closed=false;break;}
 if(!closed){const ends=lids(grid,edges,kept);if(ends){grid=Float64Array.from([...grid,...ends.points.flat()]);for(const v of ends.corners)corners.push(v);closed=true;}}
 if(closed){
  let volume=0;for(let i=0;i<corners.length;i+=3){const [A,B,C]=[3*corners[i],3*corners[i+1],3*corners[i+2]];volume+=grid[A]*(grid[B+1]*grid[C+2]-grid[B+2]*grid[C+1])+grid[A+1]*(grid[B+2]*grid[C]-grid[B]*grid[C+2])+grid[A+2]*(grid[B]*grid[C+1]-grid[B+1]*grid[C]);}
  if(volume<0)for(let i=0;i<corners.length;i+=3){const b=corners[i+1];corners[i+1]=corners[i+2];corners[i+2]=b;}
 }
 return {grid,corners,closed};
}
/** All bodies of a part as one shape around its first point: parts that are alike and lie alike then share it. */
function shapeOf(row,geometries,turn){
 const bodies=(row.mesh?[bodyOf(row.mesh,null,turn)]:row.bodies.map(b=>bodyOf(geometries[b.geometry],b.matrix,turn))).filter(b=>b.points.length);if(!bodies.length)return null;
 const at=[...bodies[0].points.subarray(0,3)];if(!at.every(Number.isFinite))return null;
 const parts=bodies.map(b=>clean(b,at)).filter(Boolean);if(!parts.length)return null;
 const grid=new Int32Array(parts.reduce((n,p)=>n+p.grid.length,0)),corners=new Uint32Array(parts.reduce((n,p)=>n+p.corners.length,0));let g=0,c=0;
 for(const p of parts){const first=g/3;grid.set(p.grid,g);g+=p.grid.length;for(const v of p.corners)corners[c++]=v+first;}
 return {at,grid,corners,closed:parts.every(p=>p.closed)};
}
const same=(a,b)=>a.length===b.length&&a.every((v,i)=>v===b[i]);
function sharedShapes(){
 const prototypes=new Map(),known=new Map();
 return {prototypes,idOf({grid,corners,closed}){
  let hash=2166136261;for(const list of [grid,corners])for(let i=0;i<list.length;i++)hash=Math.imul(hash^list[i],16777619);
  const key=hash+' '+grid.length+' '+corners.length,like=known.get(key)||[],found=like.find(k=>same(k.grid,grid)&&same(k.corners,corners));if(found)return found.id;
  const id='S'+(prototypes.size+1);known.set(key,[...like,{id,grid,corners}]);
  // The writer looks at normals only for their number.
  prototypes.set(id,{prototypeId:id,mesh:{positions:Float64Array.from(grid,v=>v/GRID),indices:corners,normals:new Float32Array(grid.length)},audit:{vertexCount:grid.length/3,triangleCount:corners.length/3,isWatertight:closed}});return id;
 }};
}
/** Two objects of one group with the same name are one object for a viewer: the second gets a number. */
export function namesOnce(node){
 const used=new Set(),last=new Map(),plain=s=>s.replace(/[/?\\]/g,'_').toLowerCase();
 for(const child of node.children||[]){
  const name=String(child.name??'').replace(/\s+/g,' ').trim()||'Part';let label=name,n=last.get(name)||1;while(used.has(plain(label)))label=name+' #'+(++n);
  last.set(name,n);used.add(plain(label));child.name=label;namesOnce(child);
 }
 return node;
}
const entries=o=>Object.entries(o||{}).filter(([,v])=>v!==''&&v!=null&&(typeof v!=='number'||Number.isFinite(v))).map(([key,v])=>({key,value:String(v)})),rgb=hex=>/^#[0-9a-f]{6}$/i.test(hex)?[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255):[.6,.6,.6];
/**
 * @param {Object} input {title, up:'Z'|'Y', angles, geometries, rows}. `angles` turn the model
 *  about X, Y and Z instead of `up`. A row is a part: {id, groups:[…], name, color:'#rrggbb',
 *  part:{…}, properties:{…}, bodies:[{geometry, matrix}]}, with bodies in metres and Y up, or with `mesh` in mm and Z up.
 * @returns {{scene:Object, left:string[], open:number, parts:number}} `left` names parts without a shape, `open` counts
 *  parts whose surface is not closed
 */
export function solidScene({title,up='Z',angles=null,geometries=[],rows}){
 const matrix=angles?turnBy(angles):TURNS[up]||AS_IS,shapes=sharedShapes(),left=[],groups=new Map(),root={id:'model',name:title,children:[],properties:[{category:'Model',entries:entries({Program:'3D Solid Plan',Units:'mm',UpAxis:angles?'':up})}]};let open=0,parts=0;
 const groupOf=path=>{let parent=root,key='';for(const label of path){key+='\u0000'+label;let g=groups.get(key);if(!g){groups.set(key,g={id:'group '+(groups.size+1),name:label,children:[]});parent.children.push(g);}parent=g;}return parent;};
 for(const row of rows){
  const shape=shapeOf(row,geometries,matrix);if(!shape){left.push(row.name);continue;}
  if(!shape.closed)open++;parts++;const [x,y,z]=shape.at,color=rgb(row.color);
  groupOf(row.groups).children.push({id:'part '+parts,name:row.name,layer:row.groups[0],prototypeId:shapes.idOf(shape),transform:new Float64Array([1,0,0,0,0,1,0,0,0,0,1,0,x,y,z,1]),material:{color,opacity:1},
   properties:[{category:'Identity',entries:entries({Name:row.name,...row.part})},{category:'Engineering',entries:entries(row.properties)}].filter(p=>p.entries.length)});
 }
 return {scene:{schemaVersion:'scene-ir-v2',title,author:'3D Solid Plan',units:'millimeters',prototypes:shapes.prototypes,root:namesOnce(root),diagnostics:[]},left,open,parts};
}
