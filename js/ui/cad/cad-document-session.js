import {useColdLocalDelete} from '../../../runtime/cad/native-cold-delete-policy.js';
import {NativeRecoveryJournal,captureRecoveryRecord,restoreRecoveryAuthority,restoreDwgBinding,recoveryEnabled,recoveryKey} from '../../../runtime/cad/native-recovery-journal.js';
import {NativeTransactionLease} from '../../../runtime/cad/native-transaction-lease.js';
import {prepareSourceInWorker,nativeSourceWorker} from '../../../runtime/cad/source-preparation-client.js';
/**
 * js/ui/cad/cad-document-session.js
 *
 * Manages the lifecycle of an active native CAD document in the UI shell:
 * - Lossless DXF parsing into DxfDocument
 * - RenderModel projection via DxfRenderAdapter
 * - Spatial indexing and hit detection
 * - Command execution and undo/redo stacks
 * - Lossless byte-backed DXF export via DxfDocumentWriter
 */

import {runCadSteps,cadLoadCancelled} from '../../../core/cad-work-slices.js';
import {DocumentAuthority} from '../../../runtime/cad/document-authority.js';
import {snapshotSubmission} from '../../../runtime/cad/session-command-identity.js';
import { SelectionManager } from '../../../core/selection/selection-manager.js';
import { hasDocumentLayerOrImplicit, wrapWithImplicitLayerClosure } from './cad-layer-closure.js';
import { appLogger } from '../../debug/logger.js';

const MINIMAL_BLANK_DXF = [
  '0', 'SECTION',
  '2', 'HEADER',
  '9', '$ACADVER', '1', 'AC1015',
  '9', '$HANDSEED', '5', '40',
  '9', '$INSUNITS', '70', '4',
  '9', '$MEASUREMENT', '70', '1',
  '0', 'ENDSEC',
  '0', 'SECTION',
  '2', 'TABLES',
  '0', 'TABLE', '2', 'LTYPE', '5', '10', '70', '1',
  '0', 'LTYPE', '5', '11', '2', 'CONTINUOUS', '70', '0', '3', 'Solid line', '72', '65', '73', '0', '40', '0.0',
  '0', 'ENDTAB',
  '0', 'TABLE', '2', 'LAYER', '5', '12', '70', '1',
  '0', 'LAYER', '5', '13', '2', '0', '70', '0', '62', '7', '6', 'CONTINUOUS',
  '0', 'ENDTAB',
  '0', 'TABLE', '2', 'STYLE', '5', '14', '70', '1',
  '0', 'STYLE', '5', '15', '2', 'STANDARD', '70', '0', '40', '0.0', '41', '1.0', '50', '0.0', '71', '0', '42', '2.5', '3', 'txt', '4', '',
  '0', 'ENDTAB',
  '0', 'TABLE', '2', 'DIMSTYLE', '5', '16', '70', '1',
  '0', 'DIMSTYLE', '5', '17', '2', 'STANDARD', '70', '0', '40', '1.0', '41', '2.5', '42', '0.625', '43', '3.75', '44', '1.25', '140', '2.5',
  '0', 'ENDTAB',
  '0', 'TABLE', '2', 'BLOCK_RECORD', '5', '18', '70', '2',
  '0', 'BLOCK_RECORD', '5', '19', '100', 'AcDbSymbolTableRecord', '100', 'AcDbBlockTableRecord', '2', '*Model_Space',
  '0', 'BLOCK_RECORD', '5', '1A', '100', 'AcDbSymbolTableRecord', '100', 'AcDbBlockTableRecord', '2', '*Paper_Space',
  '0', 'ENDTAB',
  '0', 'ENDSEC',
  '0', 'SECTION',
  '2', 'BLOCKS',
  '0', 'BLOCK', '5', '1B', '8', '0', '2', '*Model_Space', '70', '0', '10', '0.0', '20', '0.0', '30', '0.0', '3', '*Model_Space', '1', '',
  '0', 'ENDBLK', '5', '1C', '8', '0',
  '0', 'BLOCK', '5', '1D', '8', '0', '2', '*Paper_Space', '70', '0', '10', '0.0', '20', '0.0', '30', '0.0', '3', '*Paper_Space', '1', '',
  '0', 'ENDBLK', '5', '1E', '8', '0',
  '0', 'ENDSEC',
  '0', 'SECTION',
  '2', 'ENTITIES',
  '0', 'ENDSEC',
  '0', 'EOF',
  '',
].join('\n');

// Everything that belongs to one open drawing. The rest of the session is shared.
const PARK_FIELDS=['authority','document','renderModel','spatialIndex','commandHistory','selectionManager','sourceName','dwgBinding','recoveryRecordKey','activeLayer','dirty','_savedContentStateId','_lastBlockCount','_lastLayerCount'];
export class CadDocumentSession {
  constructor({transactionWorkerFactory,runtimeSettings}={}) {
    this.transactionLease=new NativeTransactionLease(transactionWorkerFactory);
    this.coldDeleteWorkBudget=()=>0;
    if(runtimeSettings)this.setRuntimeSettings(runtimeSettings);
    this.recoveryRecordKey=null;this.recoveryJournal=new NativeRecoveryJournal({onStatus:receipt=>{if(receipt.key===this.recoveryRecordKey)this._notify('recovery-status',receipt);}});
    this.authority=new DocumentAuthority();
    this.document = null;
    this.renderModel = null;
    this.spatialIndex = null;
    this.commandHistory = null;
    this.selectionManager = null;
    this.sourceName = null;
    this.dwgBinding = null;
    this.activeLayer = '0';
    this.dirty = false;
    this._savedContentStateId = null;
    this._lastBlockCount = 0;
    this._lastLayerCount = 0;
    this._listeners = new Set();
    this._generation=0;this._editTail=Promise.resolve();this._loadTicket=0;this._pendingEdits=0;this._lastNativeAcknowledgement=null;
  }

  setRuntimeSettings(settings){this.transactionLease.openStallMs=()=>settings.get().nativeCadOpenStallMs;this.coldDeleteWorkBudget=()=>settings.get().nativeCadColdDeleteWorkBudget;}

  isDirty() {
    return Boolean(this.document && this.dirty);
  }

  _syncDirtyFlag() {
    this.dirty = Boolean(this.document && this.document.contentStateId !== this._savedContentStateId);
    return this.dirty;
  }

  _reconcileAfterMutation(changeSet) {
    const {renderModel,spatialIndex}=this.authority.getLocalView();
    this.renderModel=renderModel;this.spatialIndex=spatialIndex;
    for(const id of this.selectionManager?.getIds?.()||[]){
      if(!this.document.entityIndex.get(id)||this.document.entityIndex.get(id).state?.deleted)this.selectionManager.remove(id);
    }
    this._lastBlockCount=this.document?.blockRecords?.length||0;
    this._lastLayerCount=this.document?.layerRecords?.length||0;
    this._syncDirtyFlag();
  }
  /** Cooperative migration for UI actions. One authority and one history.
   * Existing synchronous tool controllers remain compatible until migrated.
   */
  _enqueueLocal(run){
    const generation=this._generation,docId=this.document?.id;
    if(!docId)return Promise.reject(Error('No active CAD document'));
    this._pendingEdits++;
    const pending=this._editTail.then(()=>{
      if(generation!==this._generation||docId!==this.document?.id)throw Error('CAD submission superseded by document change');
      return run();
    }).finally(()=>{if(generation===this._generation)this._pendingEdits--;});
    this._editTail=pending.catch(()=>{});
    return pending;
  }
  submitCommand(command,context={}){
    const captured=snapshotSubmission(command),expected=snapshotSubmission(context);
    return this._enqueueLocal(()=>{
      if((expected.documentId!==undefined&&expected.documentId!==this.document.id)||(expected.baseRevision!==undefined&&expected.baseRevision!==this.document.revision)){
        throw Object.assign(Error('Displayed source changed; refresh selection and apply again'),{code:'STALE_REVISION'});
      }
      return this._submitNativeTransaction(captured);
    });
  }
  submitUndo(){return this._enqueueLocal(()=>this._submitNativeTransaction(null,'undo'));}
  submitRedo(){return this._enqueueLocal(()=>this._submitNativeTransaction(null,'redo'));}
  async _submitNativeTransaction(command,kind='execute'){
    const old=this.authority,doc=this.document,revision=doc.revision,generation=this._generation,started=performance.now();
    let workerWarning=null;const record=(execution,publication,phaseMs)=>{if(generation===this._generation&&this.document?.id===doc.id)this._lastNativeAcknowledgement={documentId:doc.id,kind,command:command?.name??null,baseRevision:revision,revision:this.document.revision,execution,publication,elapsedMs:performance.now()-started,phaseMs:{...phaseMs},workerWarning};};
    const current=()=>this.authority===old&&this.document===doc&&doc.revision===revision&&generation===this._generation;
    const wrapped=kind==='execute'?wrapWithImplicitLayerClosure(doc,command,this.activeLayer):null;
    if(useColdLocalDelete({authority:old,renderModel:this.renderModel,lease:this.transactionLease,command:wrapped,kind,budget:this.coldDeleteWorkBudget()})){
      const result=kind==='execute'?this.executeCommand(command):kind==='undo'?this.undo():this.redo();record('local','local-bounded-delete',{});return result;
    }
    const output=await this.transactionLease.execute(old,wrapped,{kind,isCurrent:current,onWarning:warning=>{workerWarning=warning;appLogger.warn('CAD_TRANSACTION_WORKER_FALLBACK',{warning});this._notify('worker-warning',{warning});}});
    if(!current()||output?.isCurrent&&!output.isCurrent()){output?.candidate?.close();output?.discard?.();throw Object.assign(Error('CAD transaction superseded'),{code:'CAD_TRANSACTION_SUPERSEDED'});}
    if(!output){const result=kind==='execute'?this.executeCommand(command):kind==='undo'?this.undo():this.redo();record('local','local-fallback',{});return result;}
    if(output.result.sourceRevision===revision){if(output.candidate)this.authority.committedTransactions=new Map(output.candidate.committedTransactions);output.candidate?.close();record('worker-lease','unchanged',output.phaseMs);return {changeSet:output.result.changeSet,renderModel:this.renderModel,document:this.document,execution:'worker-lease',publication:'unchanged'};}
    const {candidate,view,result}=output;
    if(output.commit){try{output.commit();}catch(error){output.discard();throw error;}}
    else{
      candidate.commandHistory._listeners=old.commandHistory._listeners;
      this.authority=candidate;this.document=candidate.document;this.commandHistory=candidate.commandHistory;
      old.close();
    }
    this.renderModel=view.renderModel;this.spatialIndex=view.spatialIndex;
    for(const id of this.selectionManager?.getIds?.()||[])if(!this.document.entityIndex.has(id)||this.document.entityIndex.get(id).state?.deleted)this.selectionManager.remove(id);
    this._lastBlockCount=this.document.blockRecords?.length||0;this._lastLayerCount=this.document.layerRecords?.length||0;this._syncDirtyFlag();
    record('worker-lease',output.publication,output.phaseMs);
    this._notify(kind,{changeSet:result.changeSet,dirty:this.dirty,execution:'worker-lease',publication:output.publication});
    return {changeSet:result.changeSet,renderModel:this.renderModel,document:this.document,execution:'worker-lease',publication:output.publication,changedCount:output.changedCount,checkpointPublication:output.checkpointPublication,checkpointNodes:output.checkpointNodes,transferredNodes:output.transferredNodes,spatialPublication:output.spatialPublication,phaseMs:output.phaseMs};
  }
  submitSave(fileName,options={}){const captured=snapshotSubmission(options);return this._enqueueLocal(()=>this._submitNativeSave(fileName,captured));}
  async _submitNativeSave(fileName,submitted){
    const {toFile,...options}=submitted;
    const authority=this.authority,doc=this.document,revision=doc.revision,generation=this._generation;
    const current=()=>this.authority===authority&&this.document===doc&&doc.revision===revision&&this._generation===generation;
    const result=await this.transactionLease.save(authority,options,{isCurrent:current,onWarning:warning=>{appLogger.warn('CAD_SAVE_WORKER_FALLBACK',{warning});this._notify('worker-warning',{warning});}});
    if(!current())throw Object.assign(Error('CAD save superseded'),{code:'CAD_TRANSACTION_SUPERSEDED'});
    if(!result)return {...this._deliverNativeSave(authority.save(options),fileName,submitted,doc),execution:'local'};
    return {...this._deliverNativeSave(result,fileName,submitted,doc),execution:'worker-lease'};
  }
  whenIdle(){return this._editTail;}
  getTransactionStatus(){return {documentId:this.document?.id??null,revision:this.document?.revision??null,pending:this._pendingEdits,...this.transactionLease.getStatus(),lastAcknowledgement:this._lastNativeAcknowledgement?.documentId===this.document?.id&&this._lastNativeAcknowledgement?structuredClone(this._lastNativeAcknowledgement):null};}

  setActiveLayer(layerName) {
    const clean = String(layerName || '0').trim() || '0';
    if (this.document && !hasDocumentLayerOrImplicit(this.document, clean)) return false;
    this.activeLayer = clean;
    this._notify('active-layer', { activeLayer: clean });
    return true;
  }

  subscribe(fn) {
    if (typeof fn !== 'function') return () => {};
    this._listeners.add(fn);
    return () => this._listeners.delete(fn);
  }

  _notify(reason, detail = {}) {
    if(this.recoveryJournal.factory&&recoveryEnabled()&&this.document&&(['execute','undo','redo','recovery-restored'].includes(reason)||reason==='save'&&this.recoveryRecordKey)){
      try{this.recoveryRecordKey??=recoveryKey();this.recoveryJournal.enqueue(captureRecoveryRecord(this,this.recoveryRecordKey));}catch(error){this._notify('recovery-status',{status:'warning',warning:'Native recovery not captured: '+error.message});}
    }
    this._listeners.forEach((fn) => {
      try { fn({ reason, document: this.document, renderModel: this.renderModel, ...detail }); } catch (_) {}
    });
  }

  hasDocument() {
    return Boolean(this.document);
  }

  createBlankDocument(fileName = 'drawing-2d.dxf',{acadVersion='AC1015'}={}) {
    if(!['AC1015','AC1018','AC1021','AC1024','AC1027','AC1032'].includes(acadVersion))throw Error('Choose a supported blank DXF version');
    return this.loadDxf(MINIMAL_BLANK_DXF.replace('AC1015',acadVersion),fileName);
  }

  loadDxf(input, fileName = 'untitled.dxf') {
    appLogger.info('CAD_SESSION_LOAD_START', { fileName });
    this.transactionLease.retire();
    this.cancelPendingLoad();
    this.authority.open({source:input,options:{fileName}});
    return this._publishLoad(this.authority,this.authority.getLocalView(),fileName);
  }

  cancelPendingLoad(){this._loadTicket++;this._sourcePreparation?.abort();this._sourcePreparation=null;}
  async loadDxfAsync(input,fileName='untitled.dxf',{onProgress,yieldControl,clock,prepareView,sourceWorkerFactory=nativeSourceWorker,isCurrent:sourceCurrent=()=>true,bindSource=null,stableSource=false}={}){
    this.cancelPendingLoad();
    const ticket=this._loadTicket,previous=this.document,revision=previous?.revision;
    const abort=new AbortController();this._sourcePreparation=abort;
    // The DWG projection is already immutable for this open and is retained for
    // fallback and save verification. Only the worker's own copy is transferred.
    const source=stableSource||typeof input==='string'?input:input instanceof Uint8Array?new Uint8Array(input):input.slice(0);
    const candidate=new DocumentAuthority();
    const sameRequest=()=>ticket===this._loadTicket;
    const isCurrent=()=>sameRequest()&&sourceCurrent()&&this.document===previous&&previous?.revision===revision;
    const self=this;
    let preparedSource=null;
    function* prepare(){yield* candidate.openSteps({source,options:{fileName,preparedSource}});return yield* candidate.localViewSteps();}
    let prepared;
    try{
      try{preparedSource=await prepareSourceInWorker(source,{signal:abort.signal,onProgress,workerFactory:sourceWorkerFactory});}
      catch(error){if(!isCurrent()||abort.signal.aborted)throw cadLoadCancelled();onProgress?.({phase:'Worker unavailable — cooperative source preparation',warning:error.message});}
      if(!isCurrent())throw cadLoadCancelled();
      const view=await runCadSteps(prepare(),{isCurrent,onProgress,yieldControl,clock});
      if(prepareView)prepared=await prepareView(view.renderModel,{isCurrent,onProgress,yieldControl,clock});
      if(!isCurrent())throw cadLoadCancelled();
      const binding=bindSource?.(candidate.document)??null;
      if(!isCurrent())throw cadLoadCancelled();
      return {...self._publishLoad(candidate,view,fileName,binding),prepared};
    }catch(error){prepared?.dispose?.();candidate.close();if(error.code==='CAD_LOAD_SUPERSEDED'&&sameRequest()){const e=new Error('Import cancelled because the active document changed during preparation; existing edits retained');e.code='CAD_LOAD_SOURCE_CHANGED';throw e;}throw error;}finally{if(this._sourcePreparation===abort)this._sourcePreparation=null;}
  }
  _publishLoad(authority,view,fileName,binding=null){
    this.transactionLease.retire();
    const old=this.authority;this.authority=authority;if(old!==authority)old.close();
    this.sourceName=fileName;this.dwgBinding=binding;this.recoveryRecordKey=null;
    this._generation++;this._editTail=Promise.resolve();this._pendingEdits=0;this._lastNativeAcknowledgement=null;
    this.document=authority.document;
    this.renderModel=view.renderModel;this.spatialIndex=view.spatialIndex;
    this.commandHistory=this.authority.commandHistory;
    this.selectionManager = new SelectionManager();
    this.activeLayer = '0';
    this._savedContentStateId = this.document.contentStateId;
    this.dirty = false;
    this._lastBlockCount = this.document.blockRecords?.length || 0;
    this._lastLayerCount = this.document.layerRecords?.length || 0;

    appLogger.info('CAD_SESSION_LOAD_SUCCESS', {
      fileName,
      entityCount: this.document.entities.length,
      primitiveCount: this.renderModel.primitives.length,
      revision: this.document.revision,
    });
    this._notify('load', { fileName, dirty: false });

    return {
      document: this.document,
      renderModel: this.renderModel,
      stats: this.renderModel.stats,
    };
  }

  async restoreRecovery(record,{isCurrent=()=>true}={}){
    const previous=this.document,generation=this._generation,revision=previous?.revision;
    const current=()=>isCurrent()&&this.document===previous&&this._generation===generation&&previous?.revision===revision;
    const candidate=restoreRecoveryAuthority(record);
    try{const view=await runCadSteps(candidate.localViewSteps(),{isCurrent:current});if(!current())throw Object.assign(Error('Native recovery superseded'),{code:'CAD_LOAD_SUPERSEDED'});
      const recovered=await restoreDwgBinding(record,candidate.document);if(!current())throw Object.assign(Error('Native recovery superseded'),{code:'CAD_LOAD_SUPERSEDED'});
      const name=recovered.warning?String(record.sourceName||'recovered.dwg').replace(/\.dwg$/i,'.dxf'):record.sourceName;
      this.cancelPendingLoad();const result=this._publishLoad(candidate,view,name,recovered.binding);
      this._savedContentStateId=record.mode==='checkpoint'?record.savedContentStateId:(record.dirty?null:this.document.contentStateId);
      if(hasDocumentLayerOrImplicit(this.document,record.activeLayer))this.activeLayer=record.activeLayer;
      if(record.mode==='checkpoint')this.selectionManager.select((record.selection||[]).filter(id=>this.getEntity(id)&&!this.getEntity(id).state?.deleted));
      this._syncDirtyFlag();this._notify('recovery-restored',{dirty:this.dirty,warning:[record.warning,recovered.warning].filter(Boolean).join('; ')||undefined});return result;
    }catch(error){if(this.authority!==candidate)candidate.close();throw error;}
  }

  saveDxf(fileName = null, options = {}) {
    if (!this.document) throw new Error('No active CAD document to save');
    return this._deliverNativeSave(this.authority.save(options),fileName,options,this.document);
  }
  _deliverNativeSave(save,fileName,options,sourceDocument){
    const name = fileName || (this.dwgBinding?this.sourceName.replace(/\.dwg$/i,'.dxf'):this.sourceName) || 'document.dxf';
    const checkpoint=sourceDocument.contentStateId,bytes=save.bytes;
    if(options.toFile)return {bytes,fileName:name,checkpoint,document:sourceDocument,format:options.format||sourceDocument.source?.format||'ascii'};
    let delivery='bytes-returned', error=null;
    if(typeof window!=='undefined' && typeof document!=='undefined' && typeof document.createElement==='function'){
      let url=null;
      try {
        url=URL.createObjectURL(new Blob([bytes],{type:'application/dxf'}));
        const a=document.createElement('a');
        a.href=url;
        a.download=name.endsWith('.dxf')?name:`${name}.dxf`;
        a.click();
        delivery='download-initiated';
      }catch(err){
        delivery='download-failed';
        error=err?.message||String(err);
        appLogger.error('CAD_SESSION_DOWNLOAD_FAIL',{message:error});
      }finally{
        if(url!==null){
          // Leave URL alive until the browser has queued the download.
          try{setTimeout(()=>URL.revokeObjectURL(url),1000);}catch(_){}
        }
      }
    }
    if(!this.dwgBinding && !options.format && !options.version && this.document===sourceDocument && delivery!=='download-failed')this._savedContentStateId=checkpoint;
    this._syncDirtyFlag();
    this._notify('save',{fileName:name,dirty:this.dirty,delivery,error});
    return {bytes,fileName:name,delivery,error,dirty:this.dirty,format:options.format||sourceDocument.source?.format||'ascii',...(save.versionReport?{versionReport:save.versionReport}:{})};
  }

  /** The bytes of a save with toFile have reached the file. */
  markSaved({document,checkpoint},fileName){
    if(this.document===document&&!this.dwgBinding){this._savedContentStateId=checkpoint;this.sourceName=fileName;}
    this._syncDirtyFlag();this._notify('save',{fileName,dirty:this.dirty,delivery:'file'});
  }

  executeCommand(command) {
    this.transactionLease.retire();
    if (!this.document) throw new Error('No active CAD document');
    const wrapped = wrapWithImplicitLayerClosure(this.document, command, this.activeLayer);
    const changeSet = this.authority.executeLocalCommand(wrapped);
    this._reconcileAfterMutation(changeSet);
    this._notify('execute', { changeSet, dirty: this.dirty });
    return { changeSet, renderModel: this.renderModel, document: this.document };
  }

  undo() {
    this.transactionLease.retire();
    if (!this.document || !this.commandHistory?.canUndo) return null;
    const changeSet = this.authority.undo(this.document.revision).changeSet;
    if (changeSet) {
      this._reconcileAfterMutation(changeSet);
      this._notify('undo', { changeSet, dirty: this.dirty });
    }
    return { changeSet, renderModel: this.renderModel, document: this.document };
  }

  redo() {
    this.transactionLease.retire();
    if (!this.document || !this.commandHistory?.canRedo) return null;
    const changeSet = this.authority.redo(this.document.revision).changeSet;
    if (changeSet) {
      this._reconcileAfterMutation(changeSet);
      this._notify('redo', { changeSet, dirty: this.dirty });
    }
    return { changeSet, renderModel: this.renderModel, document: this.document };
  }

  getEntity(entityId) {
    if (!this.document || !entityId) return null;
    const cleanId = String(entityId),exact=this.document.entityIndex?.get(cleanId);
    if(exact)return exact;
    const handle = cleanId.replace(/^.*:handle:/, '').replace(/^dxf:entity:/, '');
    return this.document.entities.find((e) =>
      e.id === cleanId ||
      e.handle === handle ||
      e.handle === cleanId ||
      e.id?.endsWith(`:handle:${handle}`)
    ) || null;
  }

  getRenderPrimitive(primitiveIdOrEntityId) {
    if (!this.renderModel || !primitiveIdOrEntityId) return null;
    const id = String(primitiveIdOrEntityId);
    const handle = id.replace(/^.*:handle:/, '').replace(/^dxf:entity:/, '');
    return this.renderModel.primitives.find((p) =>
      p.id === id ||
      p.sourceEntityId === id ||
      p.sourceEntityId?.endsWith(`:handle:${handle}`) ||
      p.sourceEntityId?.endsWith(`:${handle}`)
    ) || null;
  }

  /** Set the open drawing aside with its history, unsaved state and selection. */
  park(){
    if(!this.document)return null;
    this.transactionLease.retire();this.cancelPendingLoad();
    const kept=Object.fromEntries(PARK_FIELDS.map(k=>[k,this[k]]));
    this.authority=new DocumentAuthority();this.clear();return kept;
  }
  resume(kept){
    this.transactionLease.retire();this.cancelPendingLoad();
    const old=this.authority;Object.assign(this,kept);if(old!==this.authority)old.close();
    this._generation++;this._editTail=Promise.resolve();this._pendingEdits=0;this._lastNativeAcknowledgement=null;
    this._notify('load',{fileName:this.sourceName,dirty:this.dirty,resumed:true});
  }
  clear() {
    this.transactionLease.retire();
    this.cancelPendingLoad();
    this._generation++;this._editTail=Promise.resolve();this._pendingEdits=0;this._lastNativeAcknowledgement=null;
    this.authority.close();
    this.document = null;
    this.renderModel = null;
    this.spatialIndex = null;
    this.commandHistory = null;
    this.selectionManager = null;
    this.sourceName = null;
    this.dwgBinding = null;
    this.recoveryRecordKey=null;
    this.activeLayer = '0';
    this.dirty = false;
    this._savedContentStateId = null;
    this._lastBlockCount = 0;
    this._lastLayerCount = 0;
    this._notify('clear', { dirty: false });
  }
}

export function createCadDocumentSession() {
  return new CadDocumentSession();
}
