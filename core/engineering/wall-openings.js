// Finding the wall under a point, and where an opening goes in it.
import {isWall,solidAxes,modelToLocal,wallEnds,openingProblem,OPENING_KINDS} from './shape-solid.js';
export const OPENING_SIZES=Object.freeze({DOOR:Object.freeze({widthMm:900,heightMm:2100,sillMm:0}),WINDOW:Object.freeze({widthMm:1500,heightMm:1250,sillMm:900}),OPENING:Object.freeze({widthMm:1000,heightMm:2100,sillMm:0})});
export function openingValues(kind,{alongMm,widthMm,sillMm,heightMm}){if(!OPENING_KINDS.includes(kind))throw Error('Choose a door, a window or an opening');return {kind,alongMm,widthMm,sillMm,heightMm};}
/** The nearest wall whose body is at this point in plan; with `to`, the wall both points lie on. */
export function wallAt(components,point,{to=null,reach=0}={}){
 let best=null;
 for(const c of components){
  if(!isWall(c))continue;const g=c.geometry,axes=solidAxes(g);if(!axes||Math.abs(axes.z.z-1)>1e-9)continue;
  const p=modelToLocal(g,axes,point),q=to&&modelToLocal(g,axes,to),half=g.thicknessMm/2+reach+1;
  const fits=[p,...(q?[q]:[])].every(l=>Math.abs(l[1])<=half&&l[0]>=-reach-1&&l[0]<=g.lengthMm+reach+1);if(!fits)continue;
  const off=Math.max(Math.abs(p[1]),q?Math.abs(q[1]):0);if(!best||off<best.off)best={component:c,axes,off,along:x=>modelToLocal(g,axes,x)[0]};
 }
 return best;
}
/** The place of an opening of this width around a point of the wall, moved inwards so that it fits. */
export function openingPlace(wall,along,widthMm,step=10){
 const g=wall.geometry,ends=wallEnds(g),lo=-Math.min(...ends.start)+1,hi=g.lengthMm+Math.min(...ends.end)-widthMm-1,want=Math.round((along-widthMm/2)/step)*step;
 return hi<lo?null:Math.min(hi,Math.max(lo,want));
}
export const openingFits=(wall,values)=>openingProblem({...wall.geometry,openings:[...(wall.geometry.openings||[]).filter(o=>o.id!==values.id),values]});
