// RVM and ATT files from the finished solids of the model and the marks of its overlays. Runs in a worker.
//
// Pipes, bends and reducers are written as the round shapes of the format; every other part keeps the faces
// of its finished solid, whatever made it. So a new kind of part needs nothing here.
import {OVERLAYS} from '../../core/overlays/index.js';
import {cross,exactShape} from './exact-shapes.js';
import {wholeFaces} from './faces.js';
import {bodyShapes,markShapes} from './mark-shapes.js';
import {writeAtt} from './att-file.js';
import {writeRvm} from './rvm-file.js';
import {standardColour} from './standard-colours.js';
const PROGRAM='3D Solid Plan',WORTH_SAYING_MM=.5;

// The scene is in metres with Y up; the files are in millimetres with Z up.
const direction=v=>[v[0],-v[2]+0,v[1]],place=(m,x,y,z)=>[(m[0]*x+m[4]*y+m[8]*z+m[12])*1000,-(m[2]*x+m[6]*y+m[10]*z+m[14])*1000+0,(m[1]*x+m[5]*y+m[9]*z+m[13])*1000];
/** Splits a placement into a turn, which the file can hold, and the rest: scale, mirror, shear. */
function turnAndStretch(m){
 const columns=[0,4,8].map(i=>[m[i],m[i+1],m[i+2]]),size=columns.map(c=>Math.hypot(...c)),square=[[0,1],[1,2],[0,2]].every(([a,b])=>Math.abs(columns[a].reduce((s,v,k)=>s+v*columns[b][k],0))<=1e-9*size[a]*size[b]);
 if(!square||!size.every(s=>s>0))return {turn:[[1,0,0],[0,1,0],[0,0,1]],stretch:columns.flat()};
 const turn=columns.map((c,i)=>c.map(v=>v/size[i])),mirrored=cross(turn[0],turn[1]).reduce((s,v,k)=>s+v*turn[2][k],0)<0;if(mirrored){turn[0]=turn[0].map(v=>-v);size[0]=-size[0];}
 return {turn,stretch:[size[0],0,0,0,size[1],0,0,0,size[2]]};
}
/** Gives each name once: review programs find a part and its properties by name. */
function namesOnce(){
 const used=new Set(),last=new Map();
 return text=>{const name=String(text).replace(/\s+/g,' ').trim()||'Part';let n=last.get(name)||1,label=name;while(used.has(label))label=`${name} (${++n})`;last.set(name,n);used.add(label);return label;};
}

/** The shapes of one part. `faces` turns a geometry and its stretch into whole faces. */
function shapesOf(entity,geometries,source,faces){
 const body=bodyShapes(entity.primitives);if(body?.length)return {shapes:body,closed:true};
 if(source){
  const points=entity.parts.flatMap(({geometry,matrix})=>{const p=geometries[geometry].positions,out=[];for(let i=0;i<p.length;i+=3)out.push(place(matrix,p[i],p[i+1],p[i+2]));return out;}),exact=exactShape(source,points);
  if(exact)return {shapes:[exact],closed:true};
 }
 const shapes=[];let closed=true;
 for(const {geometry,matrix} of entity.parts){
  const {turn,stretch}=turnAndStretch(matrix),f=faces(geometry,stretch);if(!f)continue;
  const offset=direction([0,1,2].map(k=>turn[0][k]*f.at[0]+turn[1][k]*f.at[1]+turn[2][k]*f.at[2]));
  shapes.push({kind:'faces',box:f.box,data:f.data,at:place(matrix,0,0,0).map((v,k)=>v+offset[k]),x:direction(turn[0]),z:direction(turn[2])});closed&&=f.closed;
 }
 if(!shapes.length)throw Error('no surface');return {shapes,closed};
}
/** Faces of each geometry, worked out once when several parts share it. */
function sharedFaces(geometries,parts){
 const uses=new Map(),kept=new Map();for(const {entity} of parts)for(const p of entity.parts)uses.set(p.geometry,(uses.get(p.geometry)||0)+1);
 return (index,stretch)=>{
  const g=geometries[index];if(!g)return null;if(uses.get(index)===1)return wholeFaces(g,stretch);
  const key=index+' '+stretch.map(v=>v.toPrecision(10)).join(' ');if(!kept.has(key))kept.set(key,wholeFaces(g,stretch));return kept.get(key);
 };
}
/**
 * @param {Object} input {name, geometries, files:[{name, parts:[{entity, review, source}], overlays:[{id, parts:[{c, review}]}]}]}
 *  `source` is the part in the model, for kinds that can be round shapes; `c` is the part a mark explains. An entity with
 *  `primitives` is a fitting without complete dimensions, drawn from general shapes as in the 3D view.
 * @returns {Promise<{files:Object[], left:string[], open:number, coarseMm:number, marked:string[]}>} `left` names parts without a
 *  shape, `open` counts parts whose surface is not closed, `coarseMm` is the largest rounding of a position when it is worth
 *  a warning, `marked` lists the IDs of parts that have marks.
 */
export async function writeReviewFiles({name,geometries,files,date=new Date()}){
 const left=[],out=[],marked=new Set();let open=0,farthest=0;
 for(const file of files){
  const unique=namesOnce(),root={name:unique(file.name),attributes:{Type:'MODEL'},children:[]},groups=new Map(),faces=sharedFaces(geometries,file.parts);let parts=0,marks=0;
  const group=(path,colour)=>{let parent=root,key='';for(const label of path){key+='\u0000'+label;let g=groups.get(key);if(!g){groups.set(key,g={name:unique(label),colour,attributes:{Type:'GROUP'},children:[]});parent.children.push(g);}parent=g;}return parent;};
  const add=(path,label,color,{TYPE,...attributes},shapes)=>{for(const s of shapes)for(const v of s.at)farthest=Math.max(farthest,Math.abs(v)/1000);const colour=standardColour(color);group(path,colour).children.push({name:unique(label),colour,attributes:{Type:TYPE,...attributes},shapes});};
  for(const {entity,review,source} of file.parts){
   try{
    const {shapes,closed}=shapesOf(entity,geometries,source,faces);if(!closed)open++;parts++;
    add(review.groups,review.name,review.color,{...review.attributes,SOURCE_UID:entity.id},shapes);
   }catch(e){left.push(review.name+' ('+e.message+')');}
  }
  for(const {id,parts:wanted} of file.overlays||[]){
   const overlay=OVERLAYS.find(o=>o.id===id),marksOf=await overlay.load();
   for(const {c,review} of wanted)for(const mark of marksOf(c)){
    const shapes=markShapes(mark.primitives);if(!shapes.length)continue;marks++;marked.add(c.id);
    add(['Overlays',overlay.title,mark.kind],review.name+' '+mark.kind.toLowerCase(),mark.color,{...review.attributes,TYPE:'MARK',...mark.attributes,PART:review.name,SOURCE_UID:c.id},shapes);
   }
  }
  if(!parts&&!marks)continue;
  const content={program:PROGRAM,project:name,name:file.name,root,date};out.push({name:file.name,rvm:writeRvm(content),att:writeAtt(content),parts,marks});
 }
 // Places are single precision numbers in metres: the farther out, the coarser.
 const coarseMm=farthest?2**(Math.floor(Math.log2(farthest))-24)*1000:0;
 return {files:out,left,open,coarseMm:coarseMm>WORTH_SAYING_MM?coarseMm:0,marked:[...marked]};
}
