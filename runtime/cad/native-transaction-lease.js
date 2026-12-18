import {captureNativeCheckpointSteps,restoreNativeCheckpointSteps} from './native-authority-checkpoint.js';
import {DocumentAuthority} from './document-authority.js';
import {DocumentSessionClient} from './document-session-client.js';
import {WorkerSessionTransport} from './session-transport.js';
import {encodeCommand} from './session-command-codec.js';
import {RenderModel} from '../../formats/dxf/render/dxf-geometry-sampler.js';
import {applyCheckpointUpdate,checkpointIdentity} from './native-checkpoint-delta.js';
import {runCadSteps} from '../../core/cad-work-slices.js';
import {projectAcknowledgedLines} from './acknowledged-line-projection.js';
import {openNativeCheckpoint} from './native-open-recovery.js';
import {RUNTIME_SETTINGS} from '../../core/engineering/runtime-settings.js';
import {isModelDimensionGrip,isModelLineGrip} from '../../core/grips/grip-edit-command.js';
import {readLineGripCheckpoint,applyLineGripCheckpoint} from './line-grip-checkpoint.js';
import {readDimensionGripCheckpoint,applyDimensionGripCheckpoint} from './dimension-grip-checkpoint.js';
import {projectAcknowledgedDimension} from './acknowledged-dimension-projection.js';
export const nativeTransactionWorker=()=>typeof Worker==='undefined'?null:new Worker(new URL('./document-worker.js',import.meta.url),{type:'module'});
const retired=()=>Object.assign(Error('Native transaction superseded; unacknowledged work discarded'),{code:'CAD_TRANSACTION_SUPERSEDED'});
function* renderFromViewSteps(view,prior,previous){
 const same=prior&&previous&&prior.documentId===view.documentId&&prior.primitives.length===view.primitives.length;
 const rows=[],byEntity=new Map(),byLayer=new Map();
 for(let i=0;i<view.primitives.length;i++){if((i&127)===0)yield {phase:'Adopting render projection',completed:i,total:view.primitives.length};const p=same&&prior.primitives[i]===view.primitives[i]?previous.primitives[i]:structuredClone(view.primitives[i]);rows.push(p);const layer=String(p.layer||'0').toUpperCase();if(!byEntity.has(p.sourceEntityId))byEntity.set(p.sourceEntityId,[]);byEntity.get(p.sourceEntityId).push(p);if(!byLayer.has(layer))byLayer.set(layer,[]);byLayer.get(layer).push(p);}
 return new RenderModel({sourceDocument:structuredClone(view.sourceDocument),bounds:structuredClone(view.bounds),stats:structuredClone(view.stats),layers:structuredClone(view.layers),diagnostics:structuredClone(view.diagnostics),primitives:rows,primitivesByEntityId:byEntity,primitivesByLayer:byLayer});
}

/** Build render and pick data for the same revision before touching the live LINE. */
async function prepareLineGripView(authority,packet,edit,change,isCurrent){
 const document=authority.document;
 const entity=Object.assign(Object.create(Object.getPrototypeOf(edit.entity)),edit.entity,{
   geometry:{...edit.entity.geometry,...edit.updates},state:{...edit.entity.state,modified:true},
 });
 const entityIndex=new Map(document.entityIndex).set(entity.id,entity);
 const staged=Object.assign(Object.create(document),{entityIndex,entitiesById:entityIndex,revision:packet.revision,contentStateId:packet.contentStateId});
 const projection=projectAcknowledgedLines(authority,staged,change);
 if(!projection||!authority._spatialCache?.index)return null;
 const spatialIndex=await runCadSteps(authority._spatialCache.index.forkStableLineSteps(staged,change),{isCurrent});
 if(!spatialIndex)return null;
 // The staged LINE supplied geometry and bounds. Keep native source aliases in the published index.
 const item=spatialIndex.itemMap.get(entity.id);
 if(item){item.entity=edit.entity;for(const path of item.paths)if(path.meta?.entity===entity)path.meta.entity=edit.entity;}
 spatialIndex.document=document;
 return {renderModel:projection.model,spatialIndex,sourceRevision:packet.revision};
}

function prepareDimensionGripView(authority, packet, edit) {
 const spatialIndex=authority._spatialCache?.index;
 if(!spatialIndex||authority._spatialCache.revision!==packet.base.revision||spatialIndex.document!==authority.document)return null;
 const renderModel=projectAcknowledgedDimension(authority,edit);
 if(!renderModel)return null;
 const prepared=spatialIndex.prepareEntity(edit.root,edit.staged);
 if(!prepared.item||prepared.item.paths.some(path=>path.kind==='unbounded'))return null;
 // New geometry used the staged picture. Keep path identities tied to the live
 // dimension and to the committed child entities when the index is published.
 prepared.item.entity=edit.entity;
 for(const path of prepared.item.paths)if(path.meta){
  if(path.meta.entity===edit.root)path.meta.entity=edit.entity;
  for(const ancestor of path.meta.ancestors||[])if(ancestor.entity===edit.root)ancestor.entity=edit.entity;
 }
 return {view:{renderModel,spatialIndex,sourceRevision:packet.revision},prepared};
}
/** A persistent exclusive worker writer across asynchronous transactions.
 * The UI retains only the last acknowledged native checkpoint and borrowed views.
 * A legacy synchronous action retires the remote writer before taking ownership.
 * An unacknowledged worker failure cannot replace the committed local checkpoint. */
export class NativeTransactionLease {
 constructor(workerFactory=nativeTransactionWorker){this.workerFactory=workerFactory;this.owner=null;this.active=null;this.progress=null;this.openStallMs=()=>RUNTIME_SETTINGS.nativeCadOpenStallMs.initial;}
 get ownsSource(){return Boolean(this.owner&&!this.owner.client.transportError);}
 getStatus(){const p=this.progress,client=this.owner?.client;return {phase:p?.phase||'idle',elapsedMs:p?performance.now()-p.started:0,phaseMs:p?performance.now()-p.since:0,pendingRequests:[...(client?.pendingRequests?.values()||[])].map(x=>x.envelope.type),openWire:client?.transport?.openWire??null,ownsSource:this.ownsSource};}
 _markPhase(phase){const now=performance.now();this.progress={phase,started:this.progress?.started??now,since:now};}
 retire(){const owner=this.owner;this.owner=null;this.active=null;this.progress=null;owner?.client.dispose();}
 async save(authority,options,{isCurrent=()=>true,onWarning}={}){
  const doc=authority.document,identity={documentId:doc.id,revision:doc.revision,contentStateId:doc.contentStateId};
  let owner=this.owner,worker;
  if(owner&&(owner.client.transportError||owner.documentId!==doc.id||owner.revision!==doc.revision||owner.contentStateId!==doc.contentStateId)){this.retire();owner=null;}
  const current=()=>isCurrent()&&this.owner===owner,check=()=>{if(!current())throw retired();};
  try{
   if(!owner){worker=this.workerFactory();if(!worker)return null;
    owner={client:new DocumentSessionClient({transport:new WorkerSessionTransport(worker)}),...identity,view:null,render:null,checkpoint:null,gripCheckpoints:[]};this.owner=owner;
    this._markPhase('save-capture');const checkpoint=await runCadSteps(captureNativeCheckpointSteps(authority),{isCurrent:current});check();
    this._markPhase('save-open');const summary=await openNativeCheckpoint(owner.client,{documentId:doc.id,checkpoint},this.openStallMs());check();
    if(summary.sourceRevision!==identity.revision||summary.contentStateId!==identity.contentStateId)throw Error('Worker save opening checkpoint differs');
    const {source,...baseline}=checkpoint;owner.checkpoint=baseline;owner.recoverySource=source;
   }
   this._markPhase('save-command');const result=await owner.client.submitSave(options);check();
   if(result.documentId!==identity.documentId||result.revision!==identity.revision||result.contentStateId!==identity.contentStateId||!(result.bytes instanceof Uint8Array))throw Error('Worker save acknowledgement differs');
   this.progress=null;return result;
  }catch(error){
   const superseded=!isCurrent()||this.owner!==owner&&Boolean(owner)||error.code==='CAD_LOAD_SUPERSEDED'||error.code==='CAD_TRANSACTION_SUPERSEDED';
   const recoverable=!owner||owner.client.transportError||error.code==='CAD_CHECKPOINT_UNSUPPORTED'||error.code==='CAD_NATIVE_OPEN_STALLED';
   if(this.owner===owner)this.retire();else if(!owner)worker?.terminate();
   if(superseded)throw retired();
   if(recoverable){onWarning?.('Native worker save unavailable; saving last acknowledged source locally: '+error.message);return null;}
   throw error;
  }
 }
 async execute(authority,command,{kind='execute',isCurrent=()=>true,onWarning}={}){
  const doc=authority.document,identity={documentId:doc.id,revision:doc.revision,contentStateId:doc.contentStateId};
  let owner=this.owner,worker,checkpoint;
  const phases={},mark=(key,start)=>{phases[key]=performance.now()-start;};
  if(owner&&(owner.client.transportError||owner.documentId!==doc.id||owner.revision!==doc.revision||owner.contentStateId!==doc.contentStateId)){this.retire();owner=null;}
  try{
   if(kind==='execute')encodeCommand(command);
   if(!owner){worker=this.workerFactory();if(!worker)return null;
    owner={client:new DocumentSessionClient({transport:new WorkerSessionTransport(worker)}),...identity,view:null,render:null,checkpoint:null,gripCheckpoints:[]};this.owner=owner;
    const captureCurrent=()=>this.owner===owner&&isCurrent(),start=performance.now();
    this._markPhase('capture');checkpoint=await runCadSteps(captureNativeCheckpointSteps(authority),{isCurrent:captureCurrent});mark('capture',start);
    if(!captureCurrent())throw retired();
   }
  }catch(error){const superseded=!isCurrent()||error.code==='CAD_LOAD_SUPERSEDED'||error.code==='CAD_TRANSACTION_SUPERSEDED';if(this.owner===owner)this.retire();else worker?.terminate();if(superseded)throw retired();onWarning?.('Native worker handoff unavailable; existing local authority retained: '+error.message);return null;}
  const client=owner.client,lease={owner};this.active=lease;
  const current=()=>this.active===lease&&this.owner===owner&&isCurrent(),check=()=>{if(!current())throw retired();};
  let candidate;
  try{
   const commandStart=performance.now();
   if(checkpoint){this._markPhase('open');const summary=await openNativeCheckpoint(client,{documentId:identity.documentId,checkpoint},this.openStallMs());check();if(summary.sourceRevision!==identity.revision||summary.contentStateId!==identity.contentStateId)throw Error('Worker opening checkpoint differs');const {source,...baseline}=checkpoint;owner.checkpoint=baseline;owner.recoverySource=source;checkpoint=null;}
   this._markPhase(kind);const result=kind==='undo'?await client.submitUndo():kind==='redo'?await client.submitRedo():await client.submitCommand(command,{baseRevision:identity.revision});check();
   mark('workerOpenAndCommand',commandStart);
   if(result.documentId!==identity.documentId||result.sourceRevision>identity.revision+1)throw Error('Invalid native transaction acknowledgement');
   if(result.sourceRevision<identity.revision){const prior=authority.committedTransactions.get(command?.transactionId);if(prior?.result.sourceRevision!==result.sourceRevision)throw Error('Unrecognized historical acknowledgement');this.active=null;this.progress=null;return {result:{...result,sourceRevision:identity.revision,changeSet:null},publication:'unchanged',discard:()=>{if(this.owner===owner)this.retire();},isCurrent:()=>this.owner===owner};}
   if(kind==='execute'&&isModelLineGrip(command,doc)&&owner.gripCheckpoints.length<authority.commandHistory.maxHistory){
    this._markPhase('line-grip-checkpoint');const gripStart=performance.now();
    const packet=await client.query('LINE_GRIP_CHECKPOINT',{revision:result.sourceRevision,base:identity});check();mark('lineGripTransfer',gripStart);
    if(packet){
     if(packet.revision!==result.sourceRevision||packet.contentStateId!==result.contentStateId||packet.entityId!==command.entityId)throw Error('LINE grip acknowledgement differs');
     const edit=readLineGripCheckpoint(authority,packet);
     this._markPhase('line-grip-view');const viewStart=performance.now();
     const view=await prepareLineGripView(authority,packet,edit,result.changeSet,current);check();mark('lineGripView',viewStart);
     if(view){
      owner.revision=packet.revision;owner.contentStateId=packet.contentStateId;owner.view=null;owner.render=null;
      owner.gripCheckpoints=[...owner.gripCheckpoints,packet];this.active=null;this.progress=null;
      return {view,result,publication:'patch',changedCount:1,checkpointPublication:'line-grip',checkpointNodes:owner.checkpoint.nodes.length,
       transferredNodes:packet.graph.nodes.length,spatialPublication:'stable-lines',phaseMs:phases,
       commit:()=>{applyLineGripCheckpoint(authority,edit);authority._renderCache={revision:packet.revision,model:view.renderModel,canonical:true};authority._spatialCache={revision:packet.revision,index:view.spatialIndex};},
       discard:()=>{if(this.owner===owner)this.retire();},isCurrent:()=>this.owner===owner&&owner.revision===packet.revision};
     }
    }
   }
   if(kind==='execute'&&isModelDimensionGrip(command,doc)&&owner.gripCheckpoints.length<authority.commandHistory.maxHistory){
    this._markPhase('dimension-grip-checkpoint');const gripStart=performance.now();
    const packet=await client.query('DIMENSION_GRIP_CHECKPOINT',{revision:result.sourceRevision,base:identity});check();mark('dimensionGripTransfer',gripStart);
    if(packet){
     if(packet.revision!==result.sourceRevision||packet.contentStateId!==result.contentStateId||packet.entityId!==command.entityId)throw Error('Dimension grip acknowledgement differs');
     const edit=readDimensionGripCheckpoint(authority,packet);
     this._markPhase('dimension-grip-view');const viewStart=performance.now();
     const staged=prepareDimensionGripView(authority,packet,edit);check();mark('dimensionGripView',viewStart);
     if(staged){
      const {view,prepared}=staged;
      owner.revision=packet.revision;owner.contentStateId=packet.contentStateId;owner.view=null;owner.render=null;
      owner.gripCheckpoints=[...owner.gripCheckpoints,packet];this.active=null;this.progress=null;
      return {view,result,publication:'patch',changedCount:1,checkpointPublication:'dimension-grip',checkpointNodes:owner.checkpoint.nodes.length,
       transferredNodes:packet.graph.nodes.length,spatialPublication:'dimension',phaseMs:phases,
       commit:()=>{applyDimensionGripCheckpoint(authority,edit);view.spatialIndex.replacePreparedEntity(prepared);
        authority._renderCache={revision:packet.revision,model:view.renderModel,canonical:true};
        authority._spatialCache={revision:packet.revision,index:view.spatialIndex};},
       discard:()=>{if(this.owner===owner)this.retire();},isCurrent:()=>this.owner===owner&&owner.revision===packet.revision};
     }
    }
   }
   this._markPhase('checkpoint-delta');const checkpointStart=performance.now(),update=await client.query('CHECKPOINT_DELTA',{revision:result.sourceRevision,base:checkpointIdentity(owner.checkpoint)});check();
   const state=applyCheckpointUpdate(owner.checkpoint,update);mark('checkpointTransfer',checkpointStart);
   if(state.revision!==result.sourceRevision||state.contentStateId!==result.contentStateId||state.documentId!==identity.documentId)throw Error('Acknowledged checkpoint differs');
   this._markPhase('restore');const restoreStart=performance.now();candidate=new DocumentAuthority();candidate.adoptCheckpoint(await runCadSteps(restoreNativeCheckpointSteps(state,{stream:doc.tokenStream}),{isCurrent:current}));mark('restore',restoreStart);
   this._markPhase('projection');const projectionStart=performance.now(),local=projectAcknowledgedLines(authority,candidate.document,result.changeSet);check();
   let remoteView,model,publication,changedCount;
   if(local){model=local.model;publication='patch';changedCount=local.changedCount;phases.renderTransfer=0;mark('renderAdoption',projectionStart);}
   else{this._markPhase('render-transfer');mark('sparseProjectionCheck',projectionStart);const renderStart=performance.now();remoteView=await client.refreshRenderView();check();mark('renderTransfer',renderStart);this._markPhase('render-adoption');const adoptStart=performance.now();model=await runCadSteps(renderFromViewSteps(remoteView,owner.view,owner.render),{isCurrent:current});publication=remoteView.publication;changedCount=remoteView.changedCount;mark('renderAdoption',adoptStart);}
   if(model.sourceDocument.documentId!==state.documentId||model.sourceDocument.revision!==state.revision)throw Error('Acknowledged render differs');
   candidate._renderCache={revision:state.revision,model,canonical:true};
   this._markPhase('spatial');let spatialPublication='rebuild';const spatialStart=performance.now();
   if(publication==='patch'){const prior=authority._spatialCache?.index;let index;try{if(prior)index=await runCadSteps(prior.forkStableLineSteps(candidate.document,result.changeSet),{isCurrent:current});}catch(error){check();/* full reconstruction is the safe fallback */}if(index){candidate._spatialCache={revision:state.revision,index};spatialPublication='stable-lines';}}
   mark('spatialFork',spatialStart);this._markPhase('local-view');const viewStart=performance.now(),view=await runCadSteps(candidate.localViewSteps(),{isCurrent:current});check();mark('localView',viewStart);
   // Acknowledgement is not exposed until the complete native checkpoint and view exist.
   owner.revision=state.revision;owner.contentStateId=state.contentStateId;owner.view=remoteView||null;owner.render=remoteView?model:null;owner.checkpoint=state;owner.gripCheckpoints=[];this.active=null;this.progress=null;
   return {candidate,view,result,publication,changedCount,checkpointPublication:update.kind,checkpointNodes:state.nodes.length,transferredNodes:update.kind==='delta'?update.changed.length:state.nodes.length,spatialPublication,phaseMs:phases,discard:()=>{if(this.owner===owner)this.retire();},isCurrent:()=>this.owner===owner&&owner.revision===state.revision};
  }catch(error){candidate?.close();if(!current())throw retired();const recoverable=client.transportError||error.code==='CAD_CHECKPOINT_UNSUPPORTED'||error.code==='CAD_NATIVE_OPEN_STALLED';this.retire();if(recoverable){onWarning?.('Native worker transaction not acknowledged; last committed source retained: '+error.message);return null;}throw error;}
  finally{if(this.active===lease){this.active=null;this.retire();}}
 }
}
