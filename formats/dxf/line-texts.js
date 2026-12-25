// The text beside the line of a pipe, a steel member or a cable tray in the drawing.
import {TextWriter} from './writer/entity-writers/text-writer.js';
const TEXT_MM=100,SMALLEST_MM=10,ROW=1.3;
/**
 * The text lies in plan and reads from left to right, from 30 % of the line on, so the texts of two crossing braces stay
 * apart. Pipes and members above each other share one line in plan: their texts form rows.
 * @returns {(lines:string[],text:string,a:Object,b:Object,layer:string,beside?:number)=>void} beside: half the width that the solid takes in plan
 */
export function lineTexts(){
 const rows=new Map();
 return (lines,text,a,b,layer,beside=0)=>{
  const length=Math.hypot(b.x-a.x,b.y-a.y,b.z-a.z),plumb=Math.hypot(b.x-a.x,b.y-a.y)<length*1e-3,level=Math.abs(b.x-a.x)<=1e-9*length;
  const [from,to]=!plumb&&(level?b.y<a.y:b.x<a.x)?[b,a]:[a,b],angle=plumb?0:Math.atan2(to.y-from.y,to.x-from.x),c=Math.cos(angle),s=Math.sin(angle),t=plumb?.5:.3;
  const height=Math.max(SMALLEST_MM,Math.min(TEXT_MM,Math.floor(.7*length/text.length))),off=beside+.4*height;
  // Along and across the text, seen from above.
  const p={x:from.x+(to.x-from.x)*t,y:from.y+(to.y-from.y)*t},along=p.x*c+p.y*s+(plumb?off:0),line=p.y*c-p.x*s,key=Math.round(angle*1e4)+'|'+Math.round(line),there=rows.get(key)||rows.set(key,[]).get(key),end=along+text.length*height;
  let across=off;for(let hit;hit=there.find(r=>r.along<end&&along<r.end&&r.across<across+ROW*height&&across<r.across+ROW*r.height);)across=hit.across+ROW*hit.height;
  there.push({along,end,across,height});
  const at={x:along*c-(line+across)*s,y:along*s+(line+across)*c,z:from.z+(to.z-from.z)*t};
  TextWriter.write({layerId:layer,geometry:{insertionPoint:at},attributes:{height,text,rotation:Math.round(angle*180/Math.PI*1e6)/1e6}},lines);
 };
}
