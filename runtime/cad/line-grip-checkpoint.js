import {isModelLineGrip} from '../../core/grips/grip-edit-command.js';
import {captureGripGraph,restoreGripGraph} from './native-authority-checkpoint.js';

const kind='line-grip/v1';
const sameIdentity=(a,b)=>a&&b&&a.documentId===b.documentId&&a.revision===b.revision&&a.contentStateId===b.contentStateId;
const identity=doc=>({documentId:doc.id,revision:doc.revision,contentStateId:doc.contentStateId});
const onlyEntity=(change,id)=>change?.modified?.length===1&&change.modified[0].entityId===id&&
  change.affectedIds?.length===1&&change.affectedIds[0]===id&&!change.added.length&&!change.deleted.length&&!change.resources.length;
const samePoint=(a,b)=>a&&b&&['x','y','z'].every(key=>Object.is(a[key],b[key]));

/** Send the committed LINE and its one undo entry. The full checkpoint remains a common fallback baseline. */
export function captureLineGripCheckpoint(authority,last,base){
  const {document,commandHistory}=authority;
  if(!last||!sameIdentity(last.base,base)||document.revision!==base.revision+1||!document.tokenStream)return null;
  const {command}=last,state=commandHistory._states.get(command);
  if(command!==commandHistory.undoStack.at(-1)||!state?.localOnly||state.hatchBefore.length||!onlyEntity(state.changeSet,command.entityId))return null;
  const entity=document.entityIndex.get(command.entityId);
  const {start,end}=entity.geometry;
  return {kind,base,revision:document.revision,contentStateId:document.contentStateId,entityId:entity.id,
    graph:captureGripGraph(document,entity,{command,state,start,end})};
}

/** Restore the small graph against the existing LINE so older undo entries retain their aliases. */
export function readLineGripCheckpoint(authority,packet){
  const {document,commandHistory}=authority;
  if(packet?.kind!==kind||!sameIdentity(identity(document),packet.base)||packet.revision!==document.revision+1||
     packet.contentStateId!==document.id+':content:revision:'+packet.revision||commandHistory._batch||
     commandHistory._document&&commandHistory._document!==document)throw Error('Stale LINE grip checkpoint');
  const entity=document.entityIndex.get(packet.entityId);
  if(!entity)throw Error('LINE grip checkpoint target is missing');
  const {command,state,start,end}=restoreGripGraph(document,entity,packet.graph);
  if(!isModelLineGrip(command,document)||command.entityId!==entity.id||!command.executed||command.transactionId||
     !state?.localOnly||state.before!==packet.base.contentStateId||state.after!==packet.contentStateId||
     !onlyEntity(state.changeSet,entity.id)||state.changeSet.resultRevision!==packet.revision||
     state.plan.images.length!==1||state.plan.images[0][0]!==entity||
     !samePoint(entity.geometry.start,command.preSnapshot?.geometry.start)||!samePoint(entity.geometry.end,command.preSnapshot?.geometry.end)||
     entity.state.modified!==command.preSnapshot?.state.modified)throw Error('Invalid LINE grip checkpoint');
  const updates={};
  if(command.grip.role!=='END')updates.start=start;
  if(command.grip.role!=='START')updates.end=end;
  if(Object.values(updates).some(p=>!p||![p.x,p.y,p.z].every(Number.isFinite)))throw Error('Invalid LINE grip coordinates');
  return {entity,command,state,updates};
}

/** Called after the lease and base revision have been checked and derived views are ready. */
export function applyLineGripCheckpoint(authority,edit){
  const {document,commandHistory}=authority;
  Object.assign(edit.entity.geometry,edit.updates);
  edit.entity.state.modified=true;
  commandHistory.adoptGrip(document,edit.command,edit.state);
  authority.sourceRevision=document.revision;
  // The prior local RENDER_PATCH descriptor may refer to a different revision.
  authority._lastChange=null;
}
