// Catalogue rows are source intent, not permission to retarget a changed model.
import {sameOrderedSourceIds} from './shared-edit-transfer.js';
export function captureCatalogueSource(read){
 const initial=read();
 if(!initial?.active||!initial.engine||!initial.model||!Array.isArray(initial.selectionIds))return ()=>false;
 const {engine,model}=initial,ids=[...initial.selectionIds];
 return ()=>{const next=read();return Boolean(next?.active&&next.engine===engine&&next.model===model&&sameOrderedSourceIds(ids,next.selectionIds));};
}
