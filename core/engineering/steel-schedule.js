// Steel take-off: one record per member, grouped by section and grade.
// Weight is the catalogue kg/m times the length between the two member ends, never the drawn volume.
// Unknown is null, never zero, so a total always comes with the number of members it covers.
import {STEEL_MEMBER,readSteelMember} from './steel-member.js';
const finite=p=>p&&[p.x,p.y,p.z].every(Number.isFinite);
const point=p=>finite(p)?{x:p.x,y:p.y,z:p.z}:null;
const natural=(a,b)=>String(a??'').localeCompare(String(b??''),'en',{numeric:true});
export const isSteelComponent=c=>c?.type===STEEL_MEMBER;

export function steelMemberRecord(c){
 const a=c.attributes||{},m=readSteelMember(a),start=point(c.geometry?.ep1),end=point(c.geometry?.ep2);
 const lengthMm=start&&end?Math.hypot(end.x-start.x,end.y-start.y,end.z-start.z):null,kgPerM=m.section?.massKgM>0?m.section.massKgM:null;
 const warnings=[...m.problems,...m.warnings,...(lengthMm===null?['Member ends are not known']:[]),...(m.grade===null?['No steel grade']:[])];
 return {id:String(c.id),routeId:a.ROUTE_ID??'',pipeline:a['PIPELINE-REFERENCE']??'',mark:m.mark??'',family:m.section?.family??'',section:m.section?.id??m.sectionId??'',grade:m.grade??'',
  kgPerM,lengthMm,massKg:kgPerM!==null&&lengthMm!==null?kgPerM*lengthMm/1000:null,rollDeg:m.rollDeg,insertionPoint:m.insertionPoint,start,end,catalogue:m.catalogue??'',warningText:warnings.join('; ')};
}
const total=()=>({count:0,lengthMm:0,lengthKnown:0,massKg:0,massKnown:0,warnings:0});
function add(t,m){
 t.count++;if(m.warningText)t.warnings++;
 if(m.lengthMm!==null){t.lengthMm+=m.lengthMm;t.lengthKnown++;}
 if(m.massKg!==null){t.massKg+=m.massKg;t.massKnown++;}
}
const settle=t=>({...t,lengthMm:t.lengthKnown?t.lengthMm:null,massKg:t.massKnown?t.massKg:null});

/** null when the model has no steel. `rows` are per section and grade, `members` one per member. */
export function steelSchedule(components){
 const members=[],groups=new Map(),all=total();
 for(const c of components){
  if(!isSteelComponent(c))continue;
  const m=steelMemberRecord(c),key=JSON.stringify([m.section,m.grade]);members.push(m);add(all,m);
  if(!groups.has(key))groups.set(key,{family:m.family,section:m.section,grade:m.grade,kgPerM:m.kgPerM,...total()});
  add(groups.get(key),m);
 }
 if(!members.length)return null;
 return {rows:[...groups.values()].map(settle).sort((a,b)=>natural(a.section,b.section)||natural(a.grade,b.grade)),
  members:members.sort((a,b)=>natural(a.section,b.section)||natural(a.grade,b.grade)||natural(a.mark,b.mark)||natural(a.id,b.id)),totals:settle(all)};
}
