// WT-01 SP-05: pipe OD and wall from nominal size + schedule.
// The rows are the catalogue's own PIPE family (B36.10M/B36.19M via the pinned
// PipeComponentData snapshot), registered once the catalogue loads. No second table.
import {nominalSizeToDn,dnToNps} from './nominal-size.js';
import {canonicalNps} from '../../data/catalogue/nominal.js';
const bySizeSchedule=new Map();
const scheduleKey=v=>String(v??'').trim().toUpperCase().replace(/^SCH(?:EDULE)?\s*/,'');
function npsKey(value){
 const text=String(value??'').trim();if(!text)return '';
 // The editor's convention: a bare number is DN (mm).
 const dn=nominalSizeToDn(text)??(/^\d+(?:\.\d+)?$/.test(text)?Number(text):null),nps=dn===null?null:dnToNps(dn);
 return nps===null?'':canonicalNps(String(nps));
}
export function registerPipeSectionRows(rows=[]){
 bySizeSchedule.clear();
 for(const r of rows){
  const nps=canonicalNps(r.nominalNps??r.nps),sch=scheduleKey(r.schedule),od=Number(r.odMm),wall=Number(r.wallThicknessMm??r.wallMm);
  if(!nps||!sch||!(od>0)||!(wall>0)||wall>=od/2)continue;
  bySizeSchedule.set(nps+'|'+sch,{odMm:od,wallThicknessMm:wall,recordId:r.id??null});
 }
 return bySizeSchedule.size;
}
/** Every size and schedule in the table, smallest pipe first, as the catalogue lists them. */
export const pipeSectionChoices=()=>[...bySizeSchedule].map(([key,row])=>{const [nps,schedule]=key.split('|');return {nps,schedule,odMm:row.odMm,wallThicknessMm:row.wallThicknessMm};}).sort((a,b)=>a.odMm-b.odMm||a.wallThicknessMm-b.wallThicknessMm);
export const pipeSectionTableSize=()=>bySizeSchedule.size;
// {size|nps|dn, schedule} -> {odMm, wallThicknessMm, source:'PIPE_TABLE', recordId} or null.
export function resolvePipeSection({size,nps,dn,schedule}={}){
 const key=npsKey(nps!=null&&nps!==''?'NPS '+String(nps).replace(/^NPS\s*/i,''):dn!=null&&dn!==''?'DN '+String(dn).replace(/^DN\s*/i,''):size),sch=scheduleKey(schedule);
 if(!key||!sch)return null;
 const row=bySizeSchedule.get(key+'|'+sch);
 return row?{...row,source:'PIPE_TABLE'}:null;
}
