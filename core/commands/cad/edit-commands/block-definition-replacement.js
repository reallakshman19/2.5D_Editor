// Copy-on-write block replacement: transaction checkpoints retain the exact
// previous block object; existing INSERT and source child identities survive.
export function replaceBlockDefinition(doc,next){
 const key=next.name.toUpperCase(),prior=doc.getBlock(key),i=doc.blockRecords.indexOf(prior);
 if(!prior||i<0||prior.id!==next.id)throw Error('Block definition changed');
 const retained=new Set(next.entities.map(e=>e.id));
 for(const e of prior.entities)if(!retained.has(e.id))doc.entityIndex.delete(e.id);
 doc.blockRecords=[...doc.blockRecords];doc.blockRecords[i]=next;doc.blocks=new Map(doc.blocks);doc.blocks.set(key,next);
 for(const e of next.entities)doc.adoptEntity(e,next.id);
 return prior;
}
