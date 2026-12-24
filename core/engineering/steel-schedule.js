// Steel take-off: one record per member, grouped by section and grade.
// Weight is the catalogue kg/m times the cut length (between the member ends, less the end cut-backs),
// never the drawn volume.
// Unknown is null, never zero, so a total always comes with the number of members it covers.
import {STEEL_MEMBER,isTrayMember,readSteelMember,steelBody} from './steel-member.js';
const finite=p=>p&&[p.x,p.y,p.z].every(Number.isFinite);
const point=p=>finite(p)?{x:p.x,y:p.y,z:p.z}:null;
const natural=(a,b)=>String(a??'').localeCompare(String(b??''),'en',{numeric:true});
export const isSteelComponent=c=>c?.type===STEEL_MEMBER;

export function steelMemberRecord(c){
 const a=c.attributes||{},m=readSteelMember(a),start=point(c.geometry?.ep1),end=point(c.geometry?.ep2);
 const lengthMm=start&&end?Math.hypot(end.x-start.x,end.y-start.y,end.z-start.z):null,kgPerM=m.section?.massKgM>0?m.section.massKgM:null,cutLengthMm=lengthMm===null?null:steelBody(start,end,m)?.lengthMm??null;
 const warnings=[...m.problems,...m.warnings,...(lengthMm===null?['Member ends are not known']:[]),...(lengthMm!==null&&cutLengthMm===null?['The cut-backs leave no steel']:[]),...(m.grade===null?['No steel grade']:[])];
 return {id:String(c.id),routeId:a.ROUTE_ID??'',pipeline:a['PIPELINE-REFERENCE']??'',mark:m.mark??'',family:m.section?.family??'',section:m.section?.id??m.sectionId??'',grade:m.grade??'',
  kgPerM,lengthMm,cutStartMm:m.cutStartMm,cutEndMm:m.cutEndMm,cutLengthMm,massKg:kgPerM!==null&&cutLengthMm!==null?kgPerM*cutLengthMm/1000:null,rollDeg:m.rollDeg,insertionPoint:m.insertionPoint,start,end,catalogue:m.catalogue??'',warningText:warnings.join('; ')};
}
const total=()=>({count:0,lengthMm:0,lengthKnown:0,cutLengthMm:0,cutLengthKnown:0,massKg:0,massKnown:0,warnings:0});
function add(t,m){
 t.count++;if(m.warningText)t.warnings++;
 if(m.lengthMm!==null){t.lengthMm+=m.lengthMm;t.lengthKnown++;}
 if(m.cutLengthMm!==null){t.cutLengthMm+=m.cutLengthMm;t.cutLengthKnown++;}
 if(m.massKg!==null){t.massKg+=m.massKg;t.massKnown++;}
}
const settle=t=>({...t,lengthMm:t.lengthKnown?t.lengthMm:null,cutLengthMm:t.cutLengthKnown?t.cutLengthMm:null,massKg:t.massKnown?t.massKg:null});

/** null when the model has no steel, or with `trays` no cable tray; neither counts the other. `rows` are per section and grade, `members` one per member. */
export function steelSchedule(components,{trays=false}={}){
 const members=[],groups=new Map(),all=total();
 for(const c of components){
  if(!isSteelComponent(c)||isTrayMember(c.attributes)!==trays)continue;
  const m=steelMemberRecord(c),key=JSON.stringify([m.section,m.grade]);members.push(m);add(all,m);
  if(!groups.has(key))groups.set(key,{family:m.family,section:m.section,grade:m.grade,kgPerM:m.kgPerM,...total()});
  add(groups.get(key),m);
 }
 if(!members.length)return null;
 return {rows:[...groups.values()].map(settle).sort((a,b)=>natural(a.section,b.section)||natural(a.grade,b.grade)),
  members:members.sort((a,b)=>natural(a.section,b.section)||natural(a.grade,b.grade)||natural(a.mark,b.mark)||natural(a.id,b.id)),totals:settle(all)};
}
