const maxReferenceBytes=64*1024*1024;
const projectedRecords=new WeakMap();

function oversized(ref){
 if(ref?.kind!=='glb')return false;
 const encoded=ref.base64;
 const length=ref.bytes?.byteLength??(typeof encoded==='string'?encoded.length/4*3-(encoded.endsWith('==')?2:encoded.endsWith('=')?1:0):0);
 return length>maxReferenceBytes;
}

function projectRecord(record){
 const reference=record.patch?.values?.reference;
 if(!oversized(reference?.before)&&!oversized(reference?.after))return record;
 if(!projectedRecords.has(record)){
  const values={...record.patch.values,reference:{before:oversized(reference.before)?null:reference.before,after:oversized(reference.after)?null:reference.after}};
  projectedRecords.set(record,{...record,patch:{...record.patch,values}});
 }
 return projectedRecords.get(record);
}

export function projectForRecovery(project){
 if(!project)return null;
 const reference=project.model.reference,omit=oversized(reference);
 // The file supplies its own scene transforms. The editor applies this unit
 // scale to those transforms when the reference is linked again.
 const relink=omit?{name:reference.name,metresPerUnit:reference.metresPerUnit??1}:null;
 const history=project.history;
 const undoStack=history?.undoStack?.map(projectRecord);
 const redoStack=history?.redoStack?.map(projectRecord);
 const omittedHistory=undoStack?.some((record,index)=>record!==history.undoStack[index])||redoStack?.some((record,index)=>record!==history.redoStack[index]);
 const warning=omit||omittedHistory?'Recovery skipped GLB data larger than 64 MiB. Use Save project to retain the complete reference and history.':null;
 return {model:omit?{...project.model,reference:null}:project.model,history:omittedHistory?{...history,undoStack,redoStack}:history,warning,relink};
}
