// Which catalogue record a part gets after a change. Nothing is invented: without exactly one record the caller asks.
import {isPinnedCatalogueRow} from './catalogue-authoring.js';
import {resolveCatalogueNominalAliases} from './catalogue-class-rules.js';
import {nominalDn} from './nominal-size.js';
import {useMatchingPipeEndOds,useMatchingPipeEndWalls} from '../../data/catalogue/pipe-end-authority.js';
import {familyForComponent} from '../../data/catalogue/source-pin.js';
const clean=v=>String(v??'').trim().toUpperCase(),present=v=>v!==null&&v!==undefined&&v!=='',sch=v=>clean(v).replace(/^SCH(EDULE)?[\s.]*/,'').replace(/^S(?=\d)/,'');
/** Two schedules are the same pipe where the table gives the same wall: 40 and STD up to DN 250, 80 and XS up to DN 200. */
const TWINS={40:['STD','40S'],STD:['40','40S'],'40S':['40','STD'],80:['XS','80S'],XS:['80','80S'],'80S':['80','XS'],10:['10S'],'10S':['10'],5:['5S'],'5S':['5']};
export const dnText=v=>{const dn=nominalDn(v);return dn===null?'':String(dn);};
const KEYS={PIPE:['size','schedule'],ELBOW:['subtype','size','schedule','angle','endType'],TEE:['subtype','size','branchSize','schedule','endType'],REDUCER:['subtype','size','branchSize','schedule','smallSchedule'],VALVE:['subtype','size','rating','facing','endType'],FLANGE:['subtype','size','rating','facing'],GASKET:['subtype','size','rating','facing'],LINE_BLANK:['subtype','size','rating','facing'],OLET:['subtype','size','oletScheduleOrRating'],CAP:['subtype','size','schedule','endType']};
/** Values of a class for a part: its rules, and its own schedule or pressure class where no rule says otherwise. */
export function classFields(values,query,nps){
 const rule=resolveCatalogueNominalAliases(values||{},query,nps),fields={...rule.fields},pipe=['PIPE','ELBOW','TEE','REDUCER','CAP'].includes(query.component);delete fields.pipeEnds;delete fields.materialGrade;
 if(pipe&&present(values?.schedule)&&!fields.schedule)fields.schedule=values.schedule;
 if(!pipe&&query.component!=='OLET'&&present(values?.rating)&&!fields.rating)fields.rating=clean(values.rating).replace(/^CL(ASS)?\s*/,'').replace(/#$/,'');
 return {fields,warnings:rule.warnings};
}
export function createRecordFinder(resolver){
 const library=resolver.library,index=new Map(),memo=new Map();
 const rowsOf=component=>{
  const family=component==='CAP'?'FITTING':familyForComponent(component);let map=index.get(component);
  if(!map){map=new Map();for(const r of library.rows(family)||[]){if(component==='CAP'?r.subtype!=='CAP':r.component!==component)continue;const k=dnText(r.size);if(!map.has(k))map.set(k,[]);map.get(k).push(r);}index.set(component,map);}
  return map;
 };
 const pipe=(size,schedule)=>{const rows=(rowsOf('PIPE').get(dnText(size))||[]).filter(r=>r.odMm>0),s=sch(schedule);return rows.find(r=>sch(r.schedule)===s)||null;};
 const exactPipeRows=(size,schedule)=>(rowsOf('PIPE').get(dnText(size))||[]).filter(r=>sch(schedule)&&sch(r.schedule)===sch(schedule)&&
  r.odMm>0&&r.wallThicknessMm>0&&r.wallThicknessMm<r.odMm/2&&r.fieldSources?.odMm&&r.fieldSources?.wallThicknessMm&&
  isPinnedCatalogueRow(r,'PIPE')&&!library.hasConflict(r.id));
 /** Other names of the same schedule at this size, by equal wall. */
 const twins=(size,schedule)=>{const own=pipe(size,schedule);return own?(TWINS[sch(schedule)]||[]).filter(t=>Math.abs((pipe(size,t)?.wallThicknessMm??-1)-own.wallThicknessMm)<.011):[];};
 function match(component,want,skip=[]){
  const keys=KEYS[component].filter(k=>!skip.includes(k)&&present(want[k])&&k!=='size'),same=(k,r)=>k==='branchSize'?dnText(r[k])===dnText(want[k]):k==='angle'?Number(r[k])===Number(want[k]):/chedule$/.test(k)?sch(r[k])===sch(want[k]):clean(r[k])===clean(want[k])||k==='endType'&&!clean(r[k]);
  return (rowsOf(component).get(dnText(want.size))||[]).filter(r=>r.usage!=='LAYOUT_ONLY'&&keys.every(k=>same(k,r)));
 }
 /**
  * The one record for these values, or why there is none.
  * `standard` and `endType` only decide between records that are otherwise equal.
  */
 function find(component,want){
  const key=JSON.stringify([component,want]);if(memo.has(key))return memo.get(key);
  const result=search(component,want);memo.set(key,result);return result;
 }
 function search(component,want){
  const variants=[want];
  if(KEYS[component].includes('schedule')&&present(want.schedule)){const small=want.smallSchedule??want.schedule,other=component==='REDUCER'&&want.branchSize;
   for(const t of twins(want.size,want.schedule)){variants.push({...want,schedule:t,...(component==='REDUCER'?{smallSchedule:other&&twins(want.branchSize,small).includes(t)||sch(small)===t?t:small}:{})});}}
  let rows=[];
  for(const w of variants){rows=match(component,w);if(rows.length)break;}
  if(component==='ELBOW'&&!rows.length&&![45,90].includes(Number(want.angle)))for(const w of variants){rows=match(component,{...w,angle:90});if(rows.length)break;}
  if(rows.length>1)for(const test of [r=>!r.placementHold,r=>r.dataStatus==='READY',r=>present(want.standard)&&r.standard===want.standard,r=>present(want.endType)&&clean(r.endType)===clean(want.endType)]){const some=rows.filter(test);if(some.length)rows=some;}
  if(!rows.length)return {reason:'not in the catalogue',near:near(component,want)};
  if(rows.length>1)return {reason:rows.length+' records in the catalogue',near:rows.slice(0,8)};
  const [row]=rows;
  if(row.placementHold)return {reason:'the catalogue gives two lengths for it',near:[]};
  if(!isPinnedCatalogueRow(row,row.component))return {reason:'its catalogue record is not complete',near:[]};
  if(library.hasConflict(row.id))return {reason:'the catalogue has two records that differ',near:[row]};
  return {row};
 }
 /** Records that differ in one value only: same size first, then the same type in another facing or schedule. */
 function near(component,want){for(const skip of ['facing','endType','schedule','smallSchedule','subtype']){if(!KEYS[component].includes(skip)||!present(want[skip]))continue;const rows=match(component,want,skip==='schedule'?['schedule','smallSchedule']:[skip]).filter(r=>!r.placementHold);if(rows.length)return rows.slice(0,8);}return [];}
 const trace=(p,key,basis)=>({...p.fieldSources?.[key],recordId:p.id,source:p.source,sourceRow:p.sourceRow,revision:p.revision,basis});
 /** Butt-weld ends take the outside diameter and wall of the pipe that they meet, as the catalogue rounds them differently. */
 function mate(row,want={}){
  if(row.component==='REDUCER')return useMatchingPipeEndWalls(useMatchingPipeEndOds(row));
  if(!['ELBOW','TEE'].includes(row.component))return row;
  const out={...row,fieldSources:{...row.fieldSources}},run=pipe(row.size,row.schedule||want.schedule),set=(p,od,wall)=>{
   if(!p||out[od]>0&&Math.abs(out[od]-p.odMm)>1)return;
   if(out[od]!==p.odMm){out[od]=p.odMm;out.fieldSources[od]=trace(p,'odMm','DESIGNER_SELECTED_MATCHING_PIPE_END_OD');}
   if(!(out[wall]>0)){out[wall]=p.wallThicknessMm;out.fieldSources[wall]=trace(p,'wallThicknessMm','DESIGNER_SELECTED_MATCHING_PIPE_END_WALL');}};
  set(run,'odMm','wallThicknessMm');
  if(row.component==='TEE')set(pipe(row.branchSize||row.size,want.branchSchedule||row.schedule||want.schedule),'branchOdMm','branchWallThicknessMm');
  return out;
 }
 return {find,mate,pipe,exactPipeRows,twins,byId:(component,id)=>{for(const rows of rowsOf(component).values()){const r=rows.find(x=>x.id===id);if(r)return r;}return null;},
  prepare:components=>Promise.all([...new Set(['PIPE',...components])].map(c=>library.loadFamily(c==='CAP'?'FITTING':familyForComponent(c))))};
}
