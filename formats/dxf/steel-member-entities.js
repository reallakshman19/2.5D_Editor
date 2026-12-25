// A steel member or cable tray in the drawing: its line, unless the solid is drawn, and mark and section beside it.
import {appendNativeLine} from './ceg-native-entities.js';
import {TextWriter} from './writer/entity-writers/text-writer.js';
import {readSteelMember} from '../../core/engineering/steel-member.js';
const TEXT_MM=100,SMALLEST_MM=10,ROW=1.3;
/**
 * The line joins the two ends of the member, as in the line diagram; cut-backs shorten the solid only. The text lies in
 * plan and reads from left to right, from 30 % of the member on, so the texts of two crossing braces stay apart. Members
 * above each other share one line in plan: their texts form rows.
 */
export function steelMemberWriter(){
 const rows=new Map();
 return (lines,comp,a,b,layer,solid)=>{
  if(!solid&&!appendNativeLine(lines,a,b,layer))return false;
  const {mark,sectionId,section}=readSteelMember(comp.attributes),text=[mark,sectionId].filter(Boolean).join(' ');if(!text)return true;
  const length=Math.hypot(b.x-a.x,b.y-a.y,b.z-a.z),plumb=Math.hypot(b.x-a.x,b.y-a.y)<length*1e-3,level=Math.abs(b.x-a.x)<=1e-9*length;
  const [from,to]=!plumb&&(level?b.y<a.y:b.x<a.x)?[b,a]:[a,b],angle=plumb?0:Math.atan2(to.y-from.y,to.x-from.x),c=Math.cos(angle),s=Math.sin(angle),t=plumb?.5:.3;
  const height=Math.max(SMALLEST_MM,Math.min(TEXT_MM,Math.floor(.7*length/text.length))),off=(solid&&section?Math.max(section.D,section.B||0)/2:0)+.4*height;
  // Along and across the text, seen from above.
  const p={x:from.x+(to.x-from.x)*t,y:from.y+(to.y-from.y)*t},along=p.x*c+p.y*s+(plumb?off:0),line=p.y*c-p.x*s,key=Math.round(angle*1e4)+'|'+Math.round(line),there=rows.get(key)||rows.set(key,[]).get(key),end=along+text.length*height;
  let across=off;for(let hit;hit=there.find(r=>r.along<end&&along<r.end&&r.across<across+ROW*height&&across<r.across+ROW*r.height);)across=hit.across+ROW*hit.height;
  there.push({along,end,across,height});
  const at={x:along*c-(line+across)*s,y:along*s+(line+across)*c,z:from.z+(to.z-from.z)*t};
  TextWriter.write({layerId:layer,geometry:{insertionPoint:at},attributes:{height,text,rotation:Math.round(angle*180/Math.PI*1e6)/1e6}},lines);
  return true;
 };
}
/** Why a member has no solid. */
export const steelWithoutSolid=attributes=>{const {problems}=readSteelMember(attributes);return [...(problems.length?problems:['the cut-backs leave no steel']),'only the member line is drawn'].join('; ');};
