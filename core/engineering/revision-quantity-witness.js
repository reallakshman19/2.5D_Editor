import {QUANTITY_FIELDS} from './engineering-quantities.js';
export const REVISION_QUANTITY_FIELDS=['pipeLengthMm',...QUANTITY_FIELDS];
// Null is unknown; an absent occurrence contributes zero to a material change,
// but is distinctly represented as absent (not a measured zero quantity).
export function revisionQuantityWitness(before,after,{ambiguous=false,beforeType,afterType,beforeCount=before===null?0:1,afterCount=after===null?0:1}={}){
 const fields={};for(const key of REVISION_QUANTITY_FIELDS){
  const leftAbsent=beforeCount===0,rightAbsent=afterCount===0,applicable=key!=='pipeLengthMm'||beforeType==='PIPE'||afterType==='PIPE';
  if(!applicable)continue;
  const a=before?.[key],b=after?.[key],x=leftAbsent||key==='pipeLengthMm'&&beforeType!=='PIPE'?0:a,y=rightAbsent||key==='pipeLengthMm'&&afterType!=='PIPE'?0:b;
  const complete=!ambiguous&&Number.isFinite(x)&&Number.isFinite(y);
  fields[key]={before:leftAbsent?null:Number.isFinite(a)?a:null,after:rightAbsent?null:Number.isFinite(b)?b:null,beforePresent:!leftAbsent,afterPresent:!rightAbsent,delta:complete?y-x:null,basis:ambiguous?'ambiguous':complete?'complete':'unresolved'};
 }return fields;
}
// CSV is a source-auditable row register. Escape spreadsheet formulas only in
// text fields; signed numeric engineering values remain numeric.
const cell=x=>{if(x===null||x===undefined)return '';if(typeof x==='number')return Number.isFinite(x)?String(x):'';let s=String(x);if(/^\s*[=+\-@]/.test(s)||/^[\t\r\n]/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"';};
export function revisionQuantityCsv(receipt,{stale=false}={}){
 const columns=['sourceIdentity','change','beforeType','afterType','quantity','beforePresent','afterPresent','beforeValue','afterValue','delta','basis','identityBasis','staleCurrentModel'];
 const rows=[columns];for(const row of receipt.rows)for(const [field,w] of Object.entries(row.quantityWitness||{}))rows.push([row.id,row.status,row.beforeType,row.afterType,field,w.beforePresent,w.afterPresent,w.before,w.after,w.delta,w.basis,receipt.identityBasis,stale]);
 return rows.map(r=>r.map(cell).join(',')).join('\r\n')+'\r\n';
}
