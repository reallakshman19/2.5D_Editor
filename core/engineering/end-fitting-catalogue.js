import {catalogueOccurrencePayload} from './catalogue-authoring.js';
import {nominalSizeToDn} from './nominal-size.js';
// End-fitting sizes come from the pinned catalogue only. When no record fits, the designer types
// the length; no standard table is assumed.
const text=v=>String(v??'').trim().toUpperCase();
const positive=v=>typeof v==='number'&&Number.isFinite(v)&&v>0;
const digits=v=>text(v).replace(/\D/g,'');
const schedule=v=>text(v).replace(/^SCH(EDULE)?[\s.]*/,'');
const dn=v=>nominalSizeToDn(v)??(Number(text(v).replace(/^DN\s*/,''))||null);
export const endFittingFamily=kind=>['CAP','PLUG'].includes(kind)?'FITTING':'FLANGE';
const matches={
 CAP:r=>r.catalogueFamily==='FITTING'&&r.subtype==='CAP',PLUG:r=>r.catalogueFamily==='FITTING'&&/_PLUG$/.test(r.subtype),
 BLIND:r=>r.component==='FLANGE'&&r.subtype==='BLIND',FLANGE:(r,subtype)=>r.component==='FLANGE'&&r.subtype===subtype,
};
const NOTES={
 OVERALL:'Source gives the overall cap length; thread engagement is not deducted from the pipe cut length',
 HEAD:'Length is the plug head only; the thread is inside the mating female end',
};
export function endFittingLength(row){return row?.placementHold?null:positive(row?.length)?row.length:positive(row?.endFittingLengthMm)?row.endFittingLengthMm:null;}
export function endFittingChoices(kind,subtype,rows,spec={}){
 const size=dn(spec.size),rating=digits(spec.rating??spec.class),sch=schedule(spec.schedule),facing=text(spec.facing),notes=[];
 if(size===null)return {candidates:[],selected:null,lengthMm:null,notes:['Pipe size unknown; enter the length']};
 let candidates=rows.filter(r=>matches[kind]?.(r,text(subtype||'WN'))&&dn(r.size)===size);
 const held=candidates.filter(r=>r.placementHold).length;candidates=candidates.filter(r=>!r.placementHold);
 if(held)notes.push(held+' record(s) held: catalogue length conflicts with the stud-bolt column');
 let known;
 if(kind==='CAP'){
  // Butt-weld caps follow the pipe schedule. Threaded and socket-weld caps stay available to pick.
  known=sch?candidates.filter(r=>r.endType==='BW'&&schedule(r.schedule)===sch):[];
 }else if(kind==='PLUG')known=[];
 else{
  if(rating)candidates=candidates.filter(r=>digits(r.rating)===rating);
  if(facing)candidates=candidates.filter(r=>!r.facing||text(r.facing)===facing);
  known=rating?candidates:[];
 }
 const selected=known.length===1?known[0]:null;
 const lengths=new Set(known.map(endFittingLength)),lengthMm=selected?endFittingLength(selected):known.length&&lengths.size===1?[...lengths][0]:null;
 if(!candidates.length)notes.push('No catalogue record for DN'+size+(rating&&!['CAP','PLUG'].includes(kind)?' class '+rating:'')+'; enter the length');
 return {candidates,selected,lengthMm,notes};
}
export function endFittingNote(row){return NOTES[row?.endFittingLengthBasis]||'';}
// Catalogue identity travels with the occurrence. A typed length is recorded as an override.
export function endFittingPayload(kind,subtype,row,lengthMm){
 const base={endFitting:kind,...(subtype?{subtype}:{}),length:lengthMm};
 if(!row)return base;
 const payload={...catalogueOccurrencePayload(row),...base,subtype:row.subtype},source=endFittingLength(row);
 delete payload.component;
 if(source===null||Math.abs(source-lengthMm)>1e-6){payload.catalogueOverrides={...payload.catalogueOverrides,length:lengthMm};payload.catalogueFieldSources={...payload.catalogueFieldSources};delete payload.catalogueFieldSources.length;}
 return payload;
}
