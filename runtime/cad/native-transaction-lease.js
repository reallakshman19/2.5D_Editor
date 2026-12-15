import {captureNativeCheckpoint,restoreNativeCheckpoint} from './native-authority-checkpoint.js';
import {DocumentAuthority} from './document-authority.js';
import {DocumentSessionClient} from './document-session-client.js';
import {WorkerSessionTransport} from './session-transport.js';
import {encodeCommand} from './session-command-codec.js';
import {RenderModel} from '../../formats/dxf/render/dxf-geometry-sampler.js';
import {applyCheckpointUpdate,checkpointIdentity} from './native-checkpoint-delta.js';
import {runCadSteps} from '../../core/cad-work-slices.js';
export const nativeTransactionWorker=()=>typeof Worker==='undefined'?null:new Worker(new URL('./document-worker.js',import.meta.url),{type:'module'});
const retired=()=>Object.assign(Error('Native transaction superseded; unacknowledged work discarded'),{code:'CAD_TRANSACTION_SUPERSEDED'});
function renderFromView(view,prior,previous){
 const same=prior&&previous&&prior.documentId===view.documentId&&prior.primitives.length===view.primitives.length;
 const rows=view.primitives.map((p,i)=>same&&prior.primitives[i]===p?previous.primitives[i]:structuredClone(p));
 const byEntity=new Map(),byLayer=new Map();
 for(const p of rows){const layer=String(p.layer||'0').toUpperCase();if(!byEntity.has(p.sourceEntityId))byEntity.set(p.sourceEntityId,[]);byEntity.get(p.sourceEntityId).push(p);if(!byLayer.has(layer))byLayer.set(layer,[]);byLayer.get(layer).push(p);}
 return new RenderModel({sourceDocument:structuredClone(view.sourceDocument),bounds:structuredClone(view.bounds),stats:structuredClone(view.stats),layers:structuredClone(view.layers),diagnostics:structuredClone(view.diagnostics),primitives:rows,primitivesByEntityId:byEntity,primitivesByLayer:byLayer});
}
/** A persistent exclusive worker writer across asynchronous transactions.
 * The UI retains only the last acknowledged native checkpoint and borrowed views.
 * A legacy synchronous action retires the remote writer before taking ownership.
 * An unacknowledged worker failure cannot replace the committed local checkpoint. */
export class NativeTransactionLease {
 constructor(workerFactory=nativeTransactionWorker){this.workerFactory=workerFactory;this.owner=null;this.active=null;}
 get ownsSource(){return Boolean(this.owner&&!this.owner.client.transportError);}
 retire(){const owner=this.owner;this.owner=null;this.active=null;owner?.client.dispose();}
 async execute(authority,command,{kind='execute',isCurrent=()=>true,onWarning}={}){
  const doc=authority.document,identity={documentId:doc.id,revision:doc.revision,contentStateId:doc.contentStateId};
  let owner=this.owner,worker,checkpoint;
  if(owner&&(owner.client.transportError||owner.documentId!==doc.id||owner.revision!==doc.revision||owner.contentStateId!==doc.contentStateId)){this.retire();owner=null;}
  try{if(kind==='execute')encodeCommand(command);if(!owner){worker=this.workerFactory();if(!worker)return null;checkpoint=captureNativeCheckpoint(authority);owner={client:new DocumentSessionClient({transport:new WorkerSessionTransport(worker)}),...identity,view:null,render:null,checkpoint:null};this.owner=owner;}}
  catch(error){worker?.terminate();this.retire();onWarning?.('Native worker handoff unavailable; existing local authority retained: '+error.message);return null;}
  const client=owner.client,lease={owner};this.active=lease;
  const current=()=>this.active===lease&&this.owner===owner&&isCurrent(),check=()=>{if(!current())throw retired();};
  let candidate;
  try{
   if(checkpoint){const summary=await client.openDocument({documentId:identity.documentId,checkpoint});check();if(summary.sourceRevision!==identity.revision||summary.contentStateId!==identity.contentStateId)throw Error('Worker opening checkpoint differs');}
   const result=kind==='undo'?await client.submitUndo():kind==='redo'?await client.submitRedo():await client.submitCommand(command,{baseRevision:identity.revision});check();
   if(result.documentId!==identity.documentId||result.sourceRevision>identity.revision+1)throw Error('Invalid native transaction acknowledgement');
   if(result.sourceRevision<identity.revision){const prior=authority.committedTransactions.get(command?.transactionId);if(prior?.result.sourceRevision!==result.sourceRevision)throw Error('Unrecognized historical acknowledgement');this.active=null;return {result:{...result,sourceRevision:identity.revision,changeSet:null},publication:'unchanged',isCurrent:()=>this.owner===owner};}
   const update=await client.query('CHECKPOINT_DELTA',{revision:result.sourceRevision,base:checkpointIdentity(owner.checkpoint)});check();
   const state=applyCheckpointUpdate(owner.checkpoint,update);
   if(state.revision!==result.sourceRevision||state.contentStateId!==result.contentStateId||state.documentId!==identity.documentId)throw Error('Acknowledged checkpoint differs');
   const remoteView=await client.refreshRenderView();check();
   candidate=new DocumentAuthority();candidate.adoptCheckpoint(restoreNativeCheckpoint(state,{stream:doc.tokenStream}));
   const model=renderFromView(remoteView,owner.view,owner.render);
   if(model.sourceDocument.documentId!==state.documentId||model.sourceDocument.revision!==state.revision)throw Error('Acknowledged render differs');
   candidate._renderCache={revision:state.revision,model,canonical:true};
   let spatialPublication='rebuild';
   if(remoteView.publication==='patch'){const prior=authority._spatialCache?.index;let index;try{index=prior?.forkStableLines(candidate.document,result.changeSet);}catch{/* full reconstruction is the safe fallback */}if(index){candidate._spatialCache={revision:state.revision,index};spatialPublication='stable-lines';}}
   const view=await runCadSteps(candidate.localViewSteps(),{isCurrent:current});check();
   // Acknowledgement is not exposed until the complete native checkpoint and view exist.
   owner.revision=state.revision;owner.contentStateId=state.contentStateId;owner.view=remoteView;owner.render=model;owner.checkpoint=state;this.active=null;
   return {candidate,view,result,publication:remoteView.publication,changedCount:remoteView.changedCount,checkpointPublication:update.kind,checkpointNodes:state.nodes.length,transferredNodes:update.kind==='delta'?update.changed.length:state.nodes.length,spatialPublication,isCurrent:()=>this.owner===owner&&owner.revision===state.revision};
  }catch(error){candidate?.close();if(!current())throw retired();const recoverable=client.transportError||error.code==='CAD_CHECKPOINT_UNSUPPORTED';this.retire();if(recoverable){onWarning?.('Native worker transaction not acknowledged; last committed source retained: '+error.message);return null;}throw error;}
  finally{if(this.active===lease){this.active=null;this.retire();}}
 }
}
