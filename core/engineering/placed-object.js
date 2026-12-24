// A placed object: one GLB file of the project, standing at a point with a direction and a scale.
// The record holds the size of the file's content, so the plan, the clash box and the selection
// work before the file itself is read.
import {solidAxes,localToModel} from './shape-solid.js';
export const PLACED_OBJECT='PLACED-OBJECT';
export const isPlaced=c=>c?.type===PLACED_OBJECT;
const triple=v=>Array.isArray(v)&&v.length===3&&v.every(Number.isFinite);
/** Content box in the object's own directions (mm at scale 1); the origin is the middle of its foot. */
export function placedBox(g){return triple(g?.sizeMm)&&g.sizeMm.every(v=>v>=0)?{min:[-g.sizeMm[0]/2,-g.sizeMm[1]/2,0],max:[g.sizeMm[0]/2,g.sizeMm[1]/2,g.sizeMm[2]]}:null;}
export const placedScale=g=>triple(g?.scale)&&g.scale.every(v=>v>0)?g.scale:[1,1,1];
export function placedProblem(c){const g=c?.geometry||{};return !isPlaced(c)?'Unknown object':!solidAxes(g)?'Position or direction missing':typeof g.fileId!=='string'||!g.fileId?'File missing':!placedBox(g)||!triple(g.footMm)?'Size missing':'';}
export function placedCorners(c){
 const g=c?.geometry||{},axes=isPlaced(c)&&solidAxes(g),b=axes&&placedBox(g);if(!b)return null;const s=placedScale(g),out=[];
 for(const z of [b.min[2],b.max[2]])for(const [x,y] of [[b.min[0],b.min[1]],[b.max[0],b.min[1]],[b.max[0],b.max[1]],[b.min[0],b.max[1]]])out.push(localToModel(g,axes,[x*s[0],y*s[1],z*s[2]]));
 return out;
}
/** `file` carries what was measured when it was added: the size and the middle of the foot of its content. */
export const placedRecord=(id,file,origin,{name,group='Objects',scale=null,xAxis={x:1,y:0,z:0}}={})=>({id,type:PLACED_OBJECT,label:name||file.title,geometry:{origin:{...origin},xAxis,zAxis:{x:0,y:0,z:1},fileId:file.id,sizeMm:[...file.sizeMm],footMm:[...file.footMm],...(scale?{scale:[scale,scale,scale]}:{})},attributes:{NAME:name||file.title,GROUP:group},metadata:{}});
