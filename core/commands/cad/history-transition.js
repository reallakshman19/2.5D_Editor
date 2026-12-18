import {replaceBlockDefinition} from './edit-commands/block-definition-replacement.js';
import {snapshotEntityState,restoreEntityState} from './change-set.js';
import {attachBlockDefinition,attachLayerDefinition,detachBlockDefinition} from './edit-commands/generated-entity.js';
const runtimeKeys=['createdEntity','createdArc','createdPolyline','createdEntities','removedEntities','createdBlock','createdBlocks','createdLayer','snapshots','deletedRecords','beforeSnapshot','beforeSnapshots','preSnapshot'];
function caches(command,out=[]) {
  out.push([command,Object.fromEntries(runtimeKeys.filter(k=>k in command).map(k=>[k,command[k]]))]);
  command.commands?.forEach(child=>caches(child,out));return out;
}
/** A private committed native plan is replayed without reallocating generated identities. */
export function recordTransition(document,before,changeSet,command,beforeBlocks=[],beforeLayers=[],localOnly=false) {
  if(localOnly)return {localOnly:true,images:changeSet.affectedIds.map(id=>document.entityIndex.get(id)).filter(Boolean).map(e=>[e,snapshotEntityState(e)]),added:[],removed:[],addedBlocks:[],addedLayers:[],runtime:caches(command)};
  const old=new Set(before),present=new Set(document.entities),positions=new Map(document.entities.map((e,i)=>[e.id,i]));
  const oldBlocks=new Set(beforeBlocks),oldLayers=new Set(beforeLayers);
  return {images:changeSet.affectedIds.map(id=>document.entityIndex.get(id)).filter(Boolean).map(e=>[e,snapshotEntityState(e)]),
    added:document.entities.filter(e=>!old.has(e)).map(e=>[e,positions.get(e.id)]),removed:before.filter(e=>!present.has(e)),
    addedBlocks:(document.blockRecords || []).filter(b=>!oldBlocks.has(b)&&!beforeBlocks.some(x=>x.name.toUpperCase()===b.name.toUpperCase())),
    replacedBlocks:(document.blockRecords||[]).filter(b=>!oldBlocks.has(b)&&beforeBlocks.some(x=>x.id===b.id&&x.name.toUpperCase()===b.name.toUpperCase())),
    removedBlocks:beforeBlocks.filter(b=>!document.getBlock(b.name)),
    addedLayers:(document.layerRecords || []).filter(l=>!oldLayers.has(l)),
    layerStates:[...(document.tables?.layers?.values?.() || document.layerRecords || [])].map(l=>[l,{off:Boolean(l.off),frozen:Boolean(l.frozen),locked:Boolean(l.locked),flags:Number(l.flags)||0,colorIndex:l.colorIndex,trueColor:l.trueColor??null}]),
    runtime:caches(command)};
}
export function replayTransition(document,plan) {
  for(const layer of plan.addedLayers || [])if(!document.getLayer(layer.name))attachLayerDefinition(document,layer);
  for(const [layer,s] of plan.layerStates || []) Object.assign(layer,s);
  for(const block of plan.addedBlocks || [])if(!document.getBlock(block.name))attachBlockDefinition(document,block);
  for(const block of plan.replacedBlocks||[])replaceBlockDefinition(document,block);
  for(const block of plan.removedBlocks||[])detachBlockDefinition(document,document.getBlock(block.name));
  if(plan.removed.length)document.removeEntities(plan.removed.map(e=>e.id));
  for(const [entity,image] of plan.images)restoreEntityState(entity,image,plan.localOnly?null:document);
  document.restoreOrderedEntities(plan.added.map(([entity,index])=>({entity,index})));
  if(!plan.localOnly)for(const [entity] of plan.images)document.adoptEntity(entity,entity.definitionId);
  for(const [command,values] of plan.runtime)Object.assign(command,values,{executed:true});
}
