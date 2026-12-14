import {SelectionManager} from './selection-manager.js';
// Native CAD retains its existing session selection manager; engineering has
// one source-ID selection authority. View-local selection is a presentation mirror.
export function orderedSelection(ids,primary,exists=()=>true){
 const clean=[...new Set((ids||[]).filter(id=>typeof id==='string'&&id&&exists(id)))];
 return clean.includes(primary)?[...clean.filter(id=>id!==primary),primary]:clean;
}
export function createSharedGeometrySelection(getNativeSession){
 const engineering=new SelectionManager();
 const manager=()=>{const s=getNativeSession();return s?.hasDocument()?s.selectionManager:engineering;};
 return {revision(){return manager()?.revision;},read(){const m=manager();return m?orderedSelection(m.getIds(),m.primaryId):[];},
 set(ids,primary,exists){const m=manager(),next=orderedSelection(ids,primary,exists);m?.set(next);return next;},
 clearEngineering(){engineering.clear();}};
}
