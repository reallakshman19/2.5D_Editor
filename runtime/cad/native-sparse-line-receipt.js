import {captureNativeCheckpoint,restoreNativeCheckpointSteps} from './native-authority-checkpoint.js';
import {snapshotEntityState,restoreEntityState} from '../../core/commands/cad/change-set.js';
import {projectAcknowledgedLines} from './acknowledged-line-projection.js';
import {DxfSpatialIndex} from '../../formats/dxf/spatial/dxf-spatial-index.js';

const rootLine=e=>e?.type==='LINE'&&!e.state?.deleted&&!e.definitionId&&!e.attributes?.subEntities?.length&&!e.attributes?.attribs?.length;
const identity=d=>({documentId:d.id,revision:d.revision,contentStateId:d.contentStateId});
const sameIdentity=(a,b)=>a?.documentId===b?.documentId&&a?.revision===b?.revision&&a?.contentStateId===b?.contentStateId;
const retained=h=>[...h.undoStack,...h.redoStack];
const safeHistory=h=>!h._batch&&retained(h).every(c=>h._states.get(c)?.localOnly===true);
const top=(h,kind)=>kind==='undo'?h.redoStack.at(-1):h.undoStack.at(-1);
const finitePoint=p=>p&&['x','y','z'].every(k=>Number.isFinite(p[k]??0));
const exactIds=(a,b)=>Array.isArray(a)&&Array.isArray(b)&&a.length===b.length&&new Set(a).size===a.length&&a.every(x=>b.includes(x));
const sameSet=(a,b)=>a instanceof Set&&b instanceof Set&&a.size===b.size&&[...a].every(x=>b.has(x));
const invalid=message=>Error('Sparse native acknowledgement: '+message);

/** Worker-only projection of a committed, nonstructural source transaction.
 * It carries exact native before/after history and live entity images, not a
 * replay recipe. Structural histories and ambiguous edits retain full custody.
 * External graph refs are restricted to this document and its live entities. */
export function captureSparseLineReceipt(authority,{base,kind}={}){
 const d=authority.document,h=authority.commandHistory,c=authority._lastChange;
 if(!base||!['execute','undo','redo'].includes(kind)||base.documentId!==d.id||base.revision+1!==d.revision||c?.fromRevision!==base.revision||c?.toRevision!==d.revision||c.full||!safeHistory(h))return null;
 const state=h._states.get(top(h,kind));
 if(!state?.localOnly||base.contentStateId!==(kind==='undo'?state.after:state.before)||d.contentStateId!==(kind==='undo'?state.before:state.after))return null;
 const ids=c.affectedIds;
 if(!ids.length||!exactIds(ids,state.plan.images.map(([e])=>e.id))||!ids.every(id=>rootLine(d.entityIndex.get(id))))return null;
 const images=ids.map(id=>{const e=d.entityIndex.get(id);return [e,snapshotEntityState(e)];});
 const documentState={entityCount:d.entities.length,committedHandleSeed:d.committedHandleSeed,savedContentStateId:d.savedContentStateId,knownContentStates:d.knownContentStates};
 return captureNativeCheckpoint(authority,{includeSource:false,sparse:{base,kind,images,documentState}});
}

/** Prepare without changing the acknowledged UI authority, live source or view.
 * Native tokens resolve against the original local byte stream. The new history
 * binds to the existing document and entity identities, not a second writer.
 * The only mutation occurs in commit(), synchronously after lifecycle checks. */
export function* prepareSparseLineReceiptSteps(authority,packet,result,kind,{withView=true}={}){
 const d=authority.document,oldHistory=authority.commandHistory,base=identity(d),change=result.changeSet,ids=change?.affectedIds;
 if(!packet?.sparse||!sameIdentity(packet.sparse.base,base)||packet.sparse.kind!==kind||packet.documentId!==d.id||packet.revision!==base.revision+1||packet.revision!==result.sourceRevision||packet.contentStateId!==result.contentStateId||!ids?.length||change.added?.length||change.deleted?.length||change.resources?.length||!safeHistory(oldHistory))throw invalid('stale or structural receipt');
 const {history,transactions,images,documentState}=yield* restoreNativeCheckpointSteps(packet,{stream:d.tokenStream,receiptDocument:d});
 const expectedStates=new Set(d.knownContentStates);expectedStates.add(packet.contentStateId);
 if(documentState?.entityCount!==d.entities.length||documentState.committedHandleSeed!==d.committedHandleSeed&&documentState.committedHandleSeed!==d.handles.handseed||documentState.savedContentStateId!==d.savedContentStateId||!sameSet(documentState.knownContentStates,expectedStates)||!safeHistory(history)||history._document!==d||!Array.isArray(images)||!exactIds(ids,images.map(([e])=>e.id)))throw invalid('source or history custody differs');
 const state=history._states.get(top(history,kind));
 if(!state?.localOnly||base.contentStateId!==(kind==='undo'?state.after:state.before)||packet.contentStateId!==(kind==='undo'?state.before:state.after)||!exactIds(ids,state.plan.images.map(([e])=>e.id)))throw invalid('history transition differs');
 const beforeCount=oldHistory.undoCount,afterCount=history.undoCount;
 if(kind==='execute'&&(afterCount!==Math.min(beforeCount+1,oldHistory.maxHistory)||history.redoCount!==0)||kind==='undo'&&(afterCount!==beforeCount-1||history.redoCount!==oldHistory.redoCount+1)||kind==='redo'&&(afterCount!==beforeCount+1||history.redoCount!==oldHistory.redoCount-1))throw invalid('history cardinality differs');
 const staged=new Map();
 for(const [entity,image] of images){
  if(d.entityIndex.get(entity.id)!==entity||!rootLine(entity)||image.type!=='LINE'||image.layerId!==entity.layerId||image.space!==entity.space||image.layoutId!==entity.layoutId||image.state?.deleted||image.attributes?.subEntities?.length||image.attributes?.attribs?.length||!finitePoint(image.geometry?.start)||!finitePoint(image.geometry?.end))throw invalid('invalid root LINE image');
  const copy=Object.assign(Object.create(Object.getPrototypeOf(entity)),entity);restoreEntityState(copy,image);staged.set(entity.id,copy);
 }
 const stage=Object.create(d);stage.revision=packet.revision;stage.contentStateId=packet.contentStateId;
 // The render projector only needs get() for the touched root identities.
 stage.entityIndex={get:id=>staged.get(id)||d.entityIndex.get(id)};
 const projection=withView?projectAcknowledgedLines(authority,stage,change):null;
 const spatial=authority._spatialCache;
 if(withView&&(!projection||!spatial||spatial.revision!==base.revision||spatial.index.document!==d))return null;
 // Check the affected source paths on a detached index before publication.
 if(withView){const touched=new DxfSpatialIndex();for(const copy of staged.values())touched.insertFromEntity(copy,stage);if([...staged.keys()].some(id=>!touched.getEntityBounds(id)?.valid))return null;}
 const before=authority.sourceRevision;
 let committed=false;
 return {changedCount:staged.size,commit(){
  if(committed||authority.document!==d||authority.commandHistory!==oldHistory||authority.sourceRevision!==before||!sameIdentity(identity(d),base))throw invalid('publication superseded');
  committed=true;
  // Preserve native entity/index identity. No command execution or replay here.
  for(const [entity] of images){const copy=staged.get(entity.id);for(const key of ['type','layerId','space','layoutId','geometry','style','attributes','source','state'])entity[key]=copy[key];}
  d.revision=packet.revision;d.contentStateId=packet.contentStateId;d.knownContentStates=documentState.knownContentStates;d.committedHandleSeed=documentState.committedHandleSeed;
  history._listeners=oldHistory._listeners;authority.commandHistory=history;authority.committedTransactions=transactions;authority.sourceRevision=d.revision;
  authority._lastChange={fromRevision:before,toRevision:d.revision,affectedIds:[...ids],full:false,patchable:true};
  if(!withView){authority._renderCache=null;authority._spatialCache=null;return null;}
  authority._renderCache={revision:d.revision,model:projection.model,canonical:true};
  // This is the single live native spatial authority, not a snapshot. Keep
  // untouched paths and the tree; replace only the verified source occurrences.
  try{for(const id of ids){spatial.index.insertFromEntity(d.entityIndex.get(id),d);}spatial.revision=d.revision;}catch{authority._spatialCache=null;}
  return authority.getLocalView();
 }};
}
