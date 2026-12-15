// Only an identical live native document/revision and identical entity objects
// may reuse the existing sheet. Real edits or replacement always rerender.
export function sameInspectorSnapshot(previous,next){
 return Boolean(previous&&next&&previous.container===next.container&&previous.document===next.document&&previous.revision===next.revision&&previous.entities.length===next.entities.length&&previous.entities.every((entity,i)=>entity===next.entities[i]));
}
