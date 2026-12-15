// Rendering-only split; the original native hatch and primitive remain untouched.
import {partitionCadLineSteps} from './cad-native-line-pages.js';
export function* partitionCadWithHatches(rows){
 const expanded=[],owners=new Map(),ids=new Set((rows||[]).map(p=>p?.id));let n=0;
 for(const p of rows||[]){
  if((n++&127)===0)yield {phase:'Preparing hatch outlines',completed:n,total:rows.length};
  const b=p?.boundaries?.[0],pts=b?.points;
  const id=p?.id+':display:hatch-outline';
  if(p?.type==='hatch'&&p.isSolid&&p.boundaries?.length===1&&b.closed!==false&&pts?.length>=3&&p.style?.visible!==false&&!p.style?.lineTypePattern?.isDashed&&p.id&&p.sourceEntityId&&!ids.has(id)){
   const outline={...p,id,type:'line',nativeType:'hatch',points:[...pts,pts[0]],boundaries:undefined};owners.set(outline,p);expanded.push(outline);
  }
  expanded.push(p);
 }
 const {lines,other}=yield* partitionCadLineSteps(expanded),batched=new Set(lines.map(p=>owners.get(p)).filter(Boolean));
 return {lines,other:other.filter(p=>!owners.has(p)).map(p=>batched.has(p)?{...p,_omitOutline:true}:p)};
}
