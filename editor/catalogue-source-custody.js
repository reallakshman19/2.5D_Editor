// Source-bound geometry drafts retain their opening model and ordered selection.
import {sameOrderedSourceIds} from './shared-edit-transfer.js';
export function captureGeometrySource(read){
 const initial=read();
 if(!initial?.active||!initial.engine||!initial.model||!Array.isArray(initial.selectionIds))return null;
 const {engine,model,revision}=initial,ids=[...initial.selectionIds],componentId=ids.at(-1);
 const isCurrent=()=>{const next=read();return Boolean(next?.active&&next.engine===engine&&next.model===model&&next.revision===revision&&sameOrderedSourceIds(ids,next.selectionIds));};
 return {isCurrent,draft(intent){return intent&&isCurrent()?{engine,model,revision,componentId,selectionIds:[...ids],intent:structuredClone(intent)}:null;}};
}
export function captureCatalogueSource(read){return captureGeometrySource(read)?.isCurrent??(()=>false);}

// A monotonic revision pairs source model publication with shared selection order.
// A→B→A and edit→undo are distinct events even when coordinates are identical.
export function engineeringDraftRevision(engine,selectionRevision){return engine?.getModelRevision?String(engine.getModelRevision())+':'+String(selectionRevision):undefined;}
