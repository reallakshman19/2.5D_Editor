// Selected walls, slabs, extrusions and placed objects, in the form the selection bar works with.
// Walls that meet a changed wall follow it; the planner of the engine command decides which.
import {createCommand,CommandTypes} from '../../editor/command-types.js';
import {planSolidEdit,isSolidRecord,solidName} from '../../core/engineering/solid-edit.js';
import {isWall,wallLine} from '../../core/engineering/shape-solid.js';
import {isPlaced} from '../../core/engineering/placed-object.js';
import {solidOutline,solidPoints} from '../../core/engineering/solid-outline.js';
import {createModelGhost} from './model-ghost.js';
import {add} from './view-frame.js';
const KEYS=['x','y','z'];
export function createSolidSubject({engine,parts,components,renderer,pickId}){
 const model=engine.getState().model,all=model.components,ids=parts.map(c=>c.id),chosen=new Set(ids),one=parts.length===1,part=parts.at(-1),ghost=createModelGhost(renderer);
 const outlines=parts.map(solidOutline).filter(Boolean),extent=outlines.flatMap(o=>o.corners);if(!extent.length)return null;
 const min={},max={};for(const k of KEYS){min[k]=Math.min(...extent.map(p=>p[k]));max[k]=Math.max(...extent.map(p=>p[k]));}
 const ends=one&&isWall(part)&&Math.abs((part.geometry.zAxis?.z??1)-1)<1e-9?wallLine(part):null,foot=one&&isPlaced(part)?{...part.geometry.origin}:{x:(min.x+max.x)/2,y:(min.y+max.y)/2,z:min.z};
 const anchor=ends?{x:(ends[0].x+ends[1].x)/2,y:(ends[0].y+ends[1].y)/2,z:(min.z+max.z)/2}:foot,own=[foot,...parts.flatMap(c=>{const p=solidPoints(c);return [...p.centres,...p.ends];})].slice(0,60);let copyId=null,note='',cost=0,last=0;
 function payload({kind,delta,axis,angle,end,factor}){
  if(kind==='rotate')return {operation:'rotate',ids,pivot:anchor,axis,angle};if(kind==='scale')return {operation:'scale',ids,pivot:foot,factor};if(kind==='delete')return {operation:'delete',ids};
  if(kind==='copy')return {operation:'copy',ids,delta,count:1,copyId:copyId??=globalThis.crypto.randomUUID()};return kind==='stretch'?{operation:'stretch',ids,end:end?'end':'start',delta}:{operation:'translate',ids,delta};
 }
 const plan=intent=>planSolidEdit(all,payload(intent));
 return {native:false,name:one?solidName(part):parts.length+' parts',min,max,anchor,points:own,ends,part,kind:'solid',can:{move:true,rotate:true,copy:true,stretch:Boolean(ends),scale:true,delete:true},why:'',get note(){return note;},
  hit(ev){const id=pickId(ev);return id&&chosen.has(id)?id:null;},
  *targets(){
   for(const c of components){
    if(chosen.has(c.id))continue;const p=isSolidRecord(c)?solidPoints(c):null;
    if(p){for(const point of p.ends)yield {point,kind:'END'};for(const point of [...p.middles,...p.centres])yield {point,kind:'MID'};}
    else for(const point of [c.geometry?.ep1,c.geometry?.ep2,c.geometry?.origin,...(c.type==='GUIDE'?c.geometry?.points||[]:[])])if(point&&KEYS.every(k=>Number.isFinite(point[k])))yield {point,kind:'END'};
   }
  },
  start(){},
  preview(intent){
   if(intent.kind==='stretch')ghost.line([ends[1-intent.end],add(ends[intent.end],{...intent.delta,z:0})]);else ghost.show(parts,intent,intent.kind==='scale'?foot:anchor);
   const now=performance.now();if(intent.kind==='copy'||intent.kind==='scale'||cost>20&&now-last<cost*8)return;
   try{const p=plan(intent),along=p.changed.filter(c=>intent.kind==='stretch'||!chosen.has(c.id));ghost.follow(along);note=p.followed?p.followed+(p.followed===1?' joined wall follows':' joined walls follow'):'';}catch{ghost.follow([]);}
   last=performance.now();cost=last-now;
  },
  clear(){ghost.clear();},
  async commit(intent){
   const command=payload(intent),{text}=planSolidEdit(all,command);copyId=null;
   if(!await engine.executeAsync(createCommand(CommandTypes.EDIT_SOLIDS,command,{source:'selection-bar'}),{isCurrent:()=>engine.getState().model===model}))throw Error('Not changed: the model changed meanwhile');return text;
  },
  destroy(){ghost.clear();},
 };
}
