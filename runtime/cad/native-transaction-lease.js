import {prepareSparseLineReceiptSteps} from './native-sparse-line-receipt.js';
import {captureNativeCheckpointSteps,restoreNativeCheckpointSteps} from './native-authority-checkpoint.js';
import {DocumentAuthority} from './document-authority.js';
import {DocumentSessionClient} from './document-session-client.js';
import {WorkerSessionTransport} from './session-transport.js';
import {encodeCommand} from './session-command-codec.js';
import {RenderModel} from '../../formats/dxf/render/dxf-geometry-sampler.js';
import {applyCheckpointUpdateSteps,checkpointIdentity} from './native-checkpoint-delta.js';
import {runCadSteps} from '../../core/cad-work-slices.js';
import {projectAcknowledgedLines} from './acknowledged-line-projection.js';
import {profileNativeCheckpointOpen} from './native-cold-open-profile.js';
import {RUNTIME_SETTINGS} from '../../core/engineering/runtime-settings.js';
export const nativeTransactionWorker=()=>typeof Worker==='undefined'?null:new Worker(new URL('./document-worker.js',import.meta.url),{type:'module'});
const retired=()=>Object.assign(Error('Native transaction superseded; unacknowledged work discarded'),{code:'CAD_TRANSACTION_SUPERSEDED'});
function* renderFromViewSteps(view,prior,previous){
 const same=prior&&previous&&prior.documentId===view.documentId&&prior.primitives.length===view.primitives.length;
 const rows=[],byEntity=new Map(),byLayer=new Map();
 for(let i=0;i<view.primitives.length;i++){if((i&127)===0)yield {phase:'Adopting render projection',completed:i,total:view.primitives.length};const p=same&&prior.primitives[i]===view.primitives[i]?previous.primitives[i]:structuredClone(view.primitives[i]);rows.push(p);const layer=String(p.layer||'0').toUpperCase();if(!byEntity.has(p.sourceEntityId))byEntity.set(p.sourceEntityId,[]);byEntity.get(p.sourceEntityId).push(p);if(!byLayer.has(layer))byLayer.set(layer,[]);byLayer.get(layer).push(p);}
 return new RenderModel({sourceDocument:structuredClone(view.sourceDocument),bounds:structuredClone(view.bounds),stats:structuredClone(view.stats),layers:structuredClone(view.layers),diagnostics:structuredClone(view.diagnostics),primitives:rows,primitivesByEntityId:byEntity,primitivesByLayer:byLayer});
}
/** A persistent exclusive worker writer across asynchronous transactions.
 * The UI retains only the last acknowledged native checkpoint and borrowed views.
 * A legacy synchronous action retires the remote writer before taking ownership.
 * An unacknowledged worker failure cannot replace the committed local checkpoint. */
export class NativeTransactionLease {
 constructor(workerFactory=nativeTransactionWorker){this.workerFactory=workerFactory;this.owner=null;this.active=null;this.progress=null;this.openStallMs=()=>RUNTIME_SETTINGS.nativeCadOpenStallMs.initial;this.checkpointBatchFrames=()=>1;this.sparseEnabled=()=>false; /* Live references require explicit runtime settings. */this.sparseReceiptLimit=()=>RUNTIME_SETTINGS.nativeCadSparseReceiptLimit.initial;}
 get ownsSource(){return Boolean(this.owner&&!this.owner.client.transportError);}
 getStatus(){const p=this.progress,client=this.owner?.client;return {phase:p?.phase||'idle',elapsedMs:p?performance.now()-p.started:0,phaseMs:p?performance.now()-p.since:0,pendingRequests:[...(client?.pendingRequests?.values()||[])].map(x=>x.envelope.type),openWire:client?.transport?.openWire??null,ownsSource:this.ownsSource,coldOpenProfile:this.owner?.openProfile?structuredClone(this.owner.openProfile):null};}
 _markPhase(phase){const now=performance.now();this.progress={phase,started:this.progress?.started??now,since:now};}
 retire(){const owner=this.owner;this.owner=null;this.active=null;this.progress=null;owner?.client.dispose();}
 async save(authority,options,{isCurrent=()=>true,onWarning}={}){
  const doc=authority.document,identity={documentId:doc.id,revision:doc.revision,contentStateId:doc.contentStateId};
  let owner=this.owner,worker,cold=false;
  if(owner&&(owner.client.transportError||owner.documentId!==doc.id||owner.revision!==doc.revision||owner.contentStateId!==doc.contentStateId)){this.retire();owner=null;}
  const current=()=>isCurrent()&&this.owner===owner,check=()=>{if(!current())throw retired();};
  try{
   if(!owner){worker=this.workerFactory();if(!worker)return null;cold=true;
    owner={client:new DocumentSessionClient({transport:new WorkerSessionTransport(worker,{checkpointBatchFrames:this.checkpointBatchFrames})}),...identity,view:null,render:null,checkpoint:null};this.owner=owner;
    this._markPhase('save-capture');const captureStart=performance.now();const checkpoint=await runCadSteps(captureNativeCheckpointSteps(authority),{isCurrent:current});check();
    const captureMs=performance.now()-captureStart;this._markPhase('save-open');const {summary,profile}=await profileNativeCheckpointOpen(owner.client,{documentId:doc.id,checkpoint},this.openStallMs(),captureMs);check();
    if(summary.sourceRevision!==identity.revision||summary.contentStateId!==identity.contentStateId)throw Error('Worker save opening checkpoint differs');owner.openProfile=profile;
    const {source:unused,...baseline}=checkpoint;owner.checkpoint=baseline;owner.recoverySource=unused;owner.sparseReceipts=[];owner.sparseNodes=0;
   }
   this._markPhase('save-command');const saveStart=performance.now();const result=await owner.client.submitSave(options);check();
   if(result.documentId!==identity.documentId||result.revision!==identity.revision||result.contentStateId!==identity.contentStateId||!(result.bytes instanceof Uint8Array))throw Error('Worker save acknowledgement differs');
   if(cold)owner.openProfile.firstSaveMs=performance.now()-saveStart;this.progress=null;return result;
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
    owner={client:new DocumentSessionClient({transport:new WorkerSessionTransport(worker,{checkpointBatchFrames:this.checkpointBatchFrames})}),...identity,view:null,render:null,checkpoint:null};this.owner=owner;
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
   if(checkpoint){this._markPhase('open');const {summary,profile}=await profileNativeCheckpointOpen(client,{documentId:identity.documentId,checkpoint},this.openStallMs(),phases.capture);check();if(summary.sourceRevision!==identity.revision||summary.contentStateId!==identity.contentStateId)throw Error('Worker opening checkpoint differs');owner.openProfile=profile;const {source:unused,...baseline}=checkpoint;owner.checkpoint=baseline;owner.recoverySource=unused;owner.sparseReceipts=[];owner.sparseNodes=0;checkpoint=null;}
   this._markPhase(kind);const result=kind==='undo'?await client.submitUndo():kind==='redo'?await client.submitRedo():await client.submitCommand(command,{baseRevision:identity.revision});check();
   mark('workerOpenAndCommand',commandStart);
   if(result.documentId!==identity.documentId||result.sourceRevision>identity.revision+1)throw Error('Invalid native transaction acknowledgement');
   if(result.sourceRevision<identity.revision){const prior=authority.committedTransactions.get(command?.transactionId);if(prior?.result.sourceRevision!==result.sourceRevision)throw Error('Unrecognized historical acknowledgement');this.active=null;this.progress=null;return {result:{...result,sourceRevision:identity.revision,changeSet:null},publication:'unchanged',discard:()=>{if(this.owner===owner)this.retire();},isCurrent:()=>this.owner===owner};}
   // Sparse receipt never advances the acknowledged full-checkpoint baseline.
   // Both peers retain that baseline for any later structural fallback.
   if(this.sparseEnabled()&&owner.sparseReceipts.length<this.sparseReceiptLimit()&&result.sourceRevision===identity.revision+1){
    this._markPhase('sparse-receipt');const start=performance.now();let receipt,prepared;
    try{receipt=await client.query('SPARSE_LINE_RECEIPT',{revision:result.sourceRevision,base:identity,kind});check();if(receipt)prepared=await runCadSteps(prepareSparseLineReceiptSteps(authority,receipt,result,kind),{isCurrent:current});check();}
    catch(error){check();if(client.transportError)throw error;onWarning?.('Sparse native receipt unavailable; using full acknowledged checkpoint: '+error.message);}
    mark('sparseReceipt',start);
    if(prepared&&owner.sparseNodes+receipt.nodes.length<owner.checkpoint.nodes.length){
     phases.renderTransfer=0; // Receipt publishes a local projection, never a remote full render.
     owner.revision=result.sourceRevision;owner.contentStateId=result.contentStateId;owner.view=null;owner.render=null;this.active=null;this.progress=null;
     return {result,commitSparse:()=>{const view=prepared.commit();owner.sparseReceipts.push({packet:receipt,result,kind});owner.sparseNodes+=receipt.nodes.length;return view;},publication:'patch',changedCount:prepared.changedCount,checkpointPublication:'sparse-line',checkpointNodes:owner.checkpoint.nodes.length,transferredNodes:receipt.nodes.length,spatialPublication:'stable-lines',phaseMs:phases,discard:()=>{if(this.owner===owner)this.retire();},isCurrent:()=>this.owner===owner&&owner.revision===result.sourceRevision};
    }
   }
   this._markPhase('checkpoint-delta');const checkpointStart=performance.now(),update=await client.query('CHECKPOINT_DELTA',{revision:result.sourceRevision,base:checkpointIdentity(owner.checkpoint)});check();
   const state=await runCadSteps(applyCheckpointUpdateSteps(owner.checkpoint,update),{isCurrent:current});check();mark('checkpointTransfer',checkpointStart);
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
   owner.revision=state.revision;owner.contentStateId=state.contentStateId;owner.view=remoteView||null;owner.render=remoteView?model:null;owner.checkpoint=state;owner.sparseReceipts=[];owner.sparseNodes=0;this.active=null;this.progress=null;
   return {candidate,view,result,publication,changedCount,checkpointPublication:update.kind,checkpointNodes:state.nodes.length,transferredNodes:update.kind==='delta'?update.changed.length:state.nodes.length,spatialPublication,phaseMs:phases,discard:()=>{if(this.owner===owner)this.retire();},isCurrent:()=>this.owner===owner&&owner.revision===state.revision};
  }catch(error){candidate?.close();if(!current())throw retired();const recoverable=client.transportError||error.code==='CAD_CHECKPOINT_UNSUPPORTED'||error.code==='CAD_NATIVE_OPEN_STALLED';this.retire();if(recoverable){onWarning?.('Native worker transaction not acknowledged; last committed source retained: '+error.message);return null;}throw error;}
  finally{if(this.active===lease){this.active=null;this.retire();}}
 }
}
