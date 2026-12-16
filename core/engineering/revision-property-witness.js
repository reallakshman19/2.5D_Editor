// Source field change attribution. Preserve absence versus explicit null;
// JSON pointer escaping makes custom attribute names unambiguous. Arrays are
// atomic values (ordering can carry engineering meaning).
const own=(v,k)=>v!==null&&v!==undefined&&Object.hasOwn(v,k);
const record=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const pointer=k=>String(k).replaceAll('~','~0').replaceAll('/','~1');
function equal(a,b){if(Object.is(a,b))return true;if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return false;const k=Object.keys(a);return k.length===Object.keys(b).length&&k.every(x=>own(b,x)&&equal(a[x],b[x]));}
export function revisionPropertyWitness(before,after,{ambiguous=false}={}){
 if(ambiguous)return {basis:'ambiguous',fields:[]};
 const fields=[];
 function walk(a,b,path,left,right){
  if(left&&right&&equal(a,b))return;
  if(record(a)&&record(b)){for(const k of [...new Set([...Object.keys(a),...Object.keys(b)])].sort())walk(a[k],b[k],path+'/'+pointer(k),own(a,k),own(b,k));return;}
  // Report a removed or added object as one field with its exact source value.
  fields.push({path,change:!left?'added':!right?'removed':'modified',beforePresent:left,afterPresent:right,before:left?structuredClone(a):null,after:right?structuredClone(b):null});
 }
 walk(before??{},after??{},'',true,true);
 return {basis:'explicit-source-fields',fields};
}
const cell=x=>{if(x===null||x===undefined)return '';let s=String(x);if(/^\s*[=+\-@]/.test(s)||/^[\t\r\n]/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"';};
export function revisionPropertyCsv(receipt,{stale=false}={}){
 const rows=[['sourceIdentity','occurrenceChange','fieldPath','fieldChange','beforePresent','afterPresent','beforeJson','afterJson','identityBasis','staleCurrentModel']];
 for(const row of receipt.rows)for(const f of row.propertyWitness?.fields||[])rows.push([row.id,row.status,f.path,f.change,f.beforePresent,f.afterPresent,f.beforePresent?JSON.stringify(f.before):null,f.afterPresent?JSON.stringify(f.after):null,receipt.identityBasis,stale]);
 return rows.map(r=>r.map(cell).join(',')).join('\r\n')+'\r\n';
}
