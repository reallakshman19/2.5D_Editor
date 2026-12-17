export function canonicalHandle(value) {
  if(typeof value!=='string'||!/^[0-9a-f]+$/i.test(value.trim()))return null;
  return value.trim().toUpperCase().replace(/^0+(?=.)/,'');
}
export function inventoryIndex(inventory){
  const out=new Map(),ambiguous=new Set();
  for(const obj of inventory.objects){
    const h=canonicalHandle(obj.handleHex);
    if(!h||h==='0')continue;
    if(out.has(h)){ambiguous.add(h);out.delete(h);}
    else if(!ambiguous.has(h))out.set(h,obj);
  }
  return {out,ambiguous};
}
export function bindProjection(doc, inventory, sourceSha256) {
  const {out,ambiguous}=inventoryIndex(inventory),byEditorId=new Map(),issues=[];
  for(const entity of doc.entityIndex.values()){
    const h=canonicalHandle(entity.handle),ref=out.get(h);
    if(!ref||!ref.entity||ref.type!==entity.type||ambiguous.has(h)){
      issues.push({code:'UNMAPPED_PROJECTION',handleHex:h,entityType:entity.type,outcome:'unknown'});
      continue;
    }
    if(entity.ownerHandle&&canonicalHandle(entity.ownerHandle)!==canonicalHandle(ref.ownerHex)){
      issues.push({code:'OWNER_MISMATCH',handleHex:h,entityType:entity.type,outcome:'unknown'});continue;
    }
    byEditorId.set(entity.id,{sourceSha256,handleHex:h,ownerHex:canonicalHandle(ref.ownerHex),space:ref.space});
  }
  return {byEditorId,issues};
}
