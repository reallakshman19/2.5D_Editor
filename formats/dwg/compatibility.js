import {inventoryIndex} from './identity.js';
const close=(a,b)=>typeof a==='number'&&typeof b==='number'?Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=1e-8:Array.isArray(a)&&Array.isArray(b)?a.length===b.length&&a.every((x,i)=>close(x,b[i])):a===b;
export function compareInventory(before,after,patches=[]){
  const a=inventoryIndex(before),b=inventoryIndex(after),issues=[];
  const add=(code,obj,message,outcome='unknown')=>issues.push({code,stage:'rewrite',handleHex:obj?.handleHex,entityType:obj?.type,message,outcome});
  const updates=new Map(patches.map(p=>[p.ref.handleHex+':'+p.field,p]));
  if(before.units!==after.units)add('UNIT_DRIFT',null,'Drawing units changed','changed');
  for(const [h,obj] of a.out){
    const other=b.out.get(h);
    if(!other){add('OBJECT_MISSING',obj,'Source handle not in output','omitted');continue;}
    for(const [k,v] of Object.entries(obj)){
      if(k==='graph')continue;
      if(k==='unknownBits'){if(v!==other[k])add('UNKNOWN_BIT_COUNT_DRIFT',obj,'Opaque bit count differs; content not compared','changed');continue;}
      const patch=updates.get(h+':'+k);
      const expected=patch?(Array.isArray(v)?patch.after:patch.after[0]):v;
      if(!(k==='angles'&&Array.isArray(expected)&&Array.isArray(other[k])&&expected.length===other[k].length?expected.every((v,i)=>close(Math.atan2(Math.sin(v-other[k][i]),Math.cos(v-other[k][i])),0)):close(expected,other[k])))add('FIELD_DRIFT',obj,k+' differs from intended state','changed');
    }
    add('UNVERIFIED_FIELDS',obj,'Native fields beyond inventory and opaque bit content are not independently verified');
  }
  for(const h of b.out.keys())if(!a.out.has(h))add('NEW_OR_REMAPPED_HANDLE',b.out.get(h),'Output handle did not exist in source');
  for(const h of [...a.ambiguous,...b.ambiguous])add('AMBIGUOUS_HANDLE',{handleHex:h},'Duplicate source/output handle');
  return issues;
}
