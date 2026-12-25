// Where a part is on the screen, for picking with a rectangle: its centreline with its real width.
import {steelSection} from '../../data/catalogue/steel-catalogue.js';
import {solidOutline} from '../../core/engineering/solid-outline.js';
import {isSolidRecord} from '../../core/engineering/solid-edit.js';
import {componentBounds} from '../ui/three-edit-view-tools.js';
import {modelPoint} from '../../core/engineering/scene-axes.js';
const finite=p=>p&&[p.x,p.y,p.z].every(Number.isFinite),widest=(...v)=>Math.max(0,...v.filter(x=>Number.isFinite(x)));
const minus=(a,b)=>({x:a.x-b.x,y:a.y-b.y,z:a.z-b.z}),middle=(a,b,c)=>({x:(a.x+2*b.x+c.x)/4,y:(a.y+2*b.y+c.y)/4,z:(a.z+2*b.z+c.z)/4});

/** The lines of a part in model millimetres with half its width, or the corners of its box. */
export function partOutline(c,renderer){
 const g=c.geometry||{};
 if(isSolidRecord(c)){const o=solidOutline(c);return o?.corners?.length?{corners:o.corners}:null;}
 if(c.type==='GUIDE'){const points=(g.points||[]).filter(finite);return points.length?{lines:[{points,half:0}],light:true}:null;}
 if(c.type==='STEEL-MEMBER'){const s=steelSection(c.attributes?.['STEEL-SECTION'])||{};return finite(g.ep1)&&finite(g.ep2)?{lines:[{points:[g.ep1,g.ep2],half:widest(s.D,s.B,s.b,s.od)/2}]}:null;}
 const half=widest(g.odMm,g.flangeOdMm,g.gasketOdMm,Number(g.bore))/2;
 if(c.type!=='EQUIPMENT-SHELL'&&finite(g.ep1)&&finite(g.ep2)){
  const run=c.type==='ELBOW'&&finite(g.cp)?[g.ep1,middle(g.ep1,g.cp,g.ep2),g.ep2]:[g.ep1,g.ep2],lines=[{points:run,half}];
  if(finite(g.bp)&&finite(g.cp))lines.push({points:[g.cp,g.bp],half:widest(g.branchOdMm,g.outletOdMm)/2});
  return {lines};
 }
 const box=componentBounds(renderer,[c],false);
 if(box){const corners=[];for(let i=0;i<8;i++)corners.push(modelPoint({x:i&1?box.max.x:box.min.x,y:i&2?box.max.y:box.min.y,z:i&4?box.max.z:box.min.z}));return {corners};}
 return finite(g.origin)?{lines:[{points:[g.origin],half}]}:null;
}
/** The same outline in screen pixels. Parts behind the viewer have none. */
export function onScreen(outline,frame,rect=frame.rect()){
 if(!outline)return null;
 if(outline.corners){const p=outline.corners.map(q=>frame.screen(q,rect));return p.some(q=>!q)?null:{box:around(p),light:outline.light};}
 const lines=[];
 for(const {points,half} of outline.lines){
  const p=points.map(q=>frame.screen(q,rect));if(p.some(q=>!q))return null;const r=half?half/frame.perPixel(points[0]):0;
  if(p.length===1)lines.push({a:p[0],b:p[0],r,ex:r,ey:r});
  for(let i=1;i<p.length;i++){
   // The ends are flat: along the part the width adds nothing to its extent.
   const a=p[i-1],b=p[i],d=minus(points[i],points[i-1]),full=Math.hypot(d.x,d.y,d.z)/frame.perPixel(points[i-1])||1,side=v=>r*Math.sqrt(Math.max(0,1-Math.min(1,Math.abs(v)/full)**2));
   lines.push({a,b,r,ex:side(b.x-a.x),ey:side(b.y-a.y)});
  }
 }
 const box=lines.reduce((m,l)=>({left:Math.min(m.left,l.a.x-l.ex,l.b.x-l.ex),right:Math.max(m.right,l.a.x+l.ex,l.b.x+l.ex),top:Math.min(m.top,l.a.y-l.ey,l.b.y-l.ey),bottom:Math.max(m.bottom,l.a.y+l.ey,l.b.y+l.ey)}),{left:Infinity,right:-Infinity,top:Infinity,bottom:-Infinity});
 return {lines,box,light:outline.light};
}
const around=p=>({left:Math.min(...p.map(q=>q.x)),right:Math.max(...p.map(q=>q.x)),top:Math.min(...p.map(q=>q.y)),bottom:Math.max(...p.map(q=>q.y))});
const overlap=(a,b)=>a.left<=b.right&&a.right>=b.left&&a.top<=b.bottom&&a.bottom>=b.top;
/** Fully inside the rectangle, or touched by it. */
export function inRectangle(shape,rect,inside){
 if(!shape)return false;const {box}=shape;
 if(inside)return box.left>=rect.left&&box.right<=rect.right&&box.top>=rect.top&&box.bottom<=rect.bottom;
 return overlap(box,rect)&&(!shape.lines||shape.lines.some(l=>crosses(l,{left:rect.left-l.r,right:rect.right+l.r,top:rect.top-l.r,bottom:rect.bottom+l.r})));
}
/** A line against a rectangle, cut side by side. */
function crosses({a,b},r){
 let from=0,to=1;const dx=b.x-a.x,dy=b.y-a.y;
 for(const [p,q] of [[-dx,a.x-r.left],[dx,r.right-a.x],[-dy,a.y-r.top],[dy,r.bottom-a.y]]){
  if(p===0){if(q<0)return false;continue;}const t=q/p;if(p<0){if(t>to)return false;from=Math.max(from,t);}else{if(t<from)return false;to=Math.min(to,t);}
 }
 return from<=to;
}
