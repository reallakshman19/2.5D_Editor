// WT-01 SP-05: pipe OD and wall from nominal size + schedule.
// The rows are the catalogue's own PIPE family (B36.10M/B36.19M via the pinned
// PipeComponentData snapshot), registered once the catalogue loads. No second table.
import {nominalSizeToDn,dnToNps} from './nominal-size.js';
import {canonicalNps} from '../../data/catalogue/nominal.js';
let bySizeSchedule=new Map();
let snapshot=[];
const scheduleKey=v=>String(v??'').trim().toUpperCase().replace(/^SCH(?:EDULE)?\s*/,'');
function npsKey(value){
 const text=String(value??'').trim();if(!text)return '';
 // The editor's convention: a bare number is DN (mm).
 const dn=nominalSizeToDn(text)??(/^\d+(?:\.\d+)?$/.test(text)?Number(text):null),nps=dn===null?null:dnToNps(dn);
 return nps===null?'':canonicalNps(String(nps));
}
export function registerPipeSectionRows(rows=[]){
 const next=new Map();
 for(const r of rows){
  const nps=canonicalNps(r.nominalNps??r.nps),sch=scheduleKey(r.schedule),od=Number(r.odMm),wall=Number(r.wallThicknessMm??r.wallMm);
  if(!nps||!sch||!Number.isFinite(od)||!Number.isFinite(wall)||!(od>0)||!(wall>0)||wall>=od/2||!r.id)continue;
  const key=nps+'|'+sch,row=Object.freeze({odMm:od,wallThicknessMm:wall,recordId:r.id});
  if(!next.has(key))next.set(key,row);
  else{const prior=next.get(key);if(!prior||prior.odMm!==od||prior.wallThicknessMm!==wall||prior.recordId!==row.recordId)next.set(key,null);}
 }
 bySizeSchedule=next;snapshot=Object.freeze([...next].map(([k,v])=>Object.freeze([k,v])));
 return [...next.values()].filter(Boolean).length;
}
export const pipeSectionTableSize=()=>[...bySizeSchedule.values()].filter(Boolean).length;
// A preparation request captures the exact same table used by the main thread.
// No worker-side network fetch or mutable library lookup changes its result.
export const pipeSectionSnapshot=()=>snapshot;
export function withPipeSectionSnapshot(rows,work){
 if(!Array.isArray(rows))throw Error('Invalid pipe section custody');
 const prior=bySizeSchedule;bySizeSchedule=new Map(rows);
 try{return work();}finally{bySizeSchedule=prior;}
}
// {size|nps|dn, schedule} -> {odMm, wallThicknessMm, source:'PIPE_TABLE', recordId} or null.
export function resolvePipeSection({size,nps,dn,schedule}={}){
 const key=npsKey(nps!=null&&nps!==''?'NPS '+String(nps).replace(/^NPS\s*/i,''):dn!=null&&dn!==''?'DN '+String(dn).replace(/^DN\s*/i,''):size),sch=scheduleKey(schedule);
 if(!key||!sch)return null;
 const row=bySizeSchedule.get(key+'|'+sch);
 return row?{...row,source:'PIPE_TABLE'}:null;
}
