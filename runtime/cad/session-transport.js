import {checkpointWirePages,CheckpointWireReceiver,postCheckpointPage,checkpointDeliveryBatches} from './checkpoint-wire-pages.js';
import {encodeCommand} from './session-command-codec.js';
import {runCadSteps} from '../../core/cad-work-slices.js';
/**
 * runtime/cad/session-transport.js
 *
 * Transport abstraction connecting DocumentSessionClient to DocumentAuthority (Issue #92 / A04).
 * Supports DirectSessionTransport (cooperative in-process / Node.js fallback) and
 * WorkerSessionTransport (real Web Worker / Worker thread).
 *
 * Invariant: Does NOT import Three.js, DOM APIs, or CEG.
 */

import { snapshotSubmission } from './session-command-identity.js';
import { DocumentAuthority } from './document-authority.js';
import { RevisionQueue } from './revision-queue.js';
import {
  EnvelopeType,
  SessionErrorCode,
  createResponseEnvelope,
  createErrorEnvelope,
  validateEnvelope,
} from './session-envelope.js';

export class DirectSessionTransport {
  constructor(options = {}) {
    this.mode = 'direct';
    this.degradedPerformance = true;
    this.cloneQueryReplies=options.cloneQueryReplies!==false;
    this.isolatedWorkerRequests=options.isolatedWorkerRequests===true;
    this.onOpenProgress=options.onOpenProgress;
    this.maxPendingRequests = options.maxPendingRequests ?? 256;
    this.authority = new DocumentAuthority(options);
    this.queue = new RevisionQueue();
    this.messageListeners = new Set();
    this.terminated = false;
  }

  /**
   * Subscribe to messages coming from the authority host.
   * @param {Function} listener - (envelope) => void
   * @returns {Function} unsubscribe
   */
  onMessage(listener) {
    this.messageListeners.add(listener);
    return () => this.messageListeners.delete(listener);
  }

  /**
   * Send a request envelope to the authority host.
   * @param {Object} envelope
   */
  send(envelope) {
    if (this.terminated) return;

    const validation = validateEnvelope(envelope);
    if (!validation.valid) {
      this._emit(
        createErrorEnvelope({
          requestId: envelope?.requestId || 'unknown',
          code: SessionErrorCode.INVALID_ENVELOPE,
          message: validation.error,
        })
      );
      return;
    }

    if (envelope.type === EnvelopeType.CANCEL_REQUEST && envelope.documentId !== this.authority.documentId) {
      this._emit(createErrorEnvelope({requestId:envelope.requestId, documentId:envelope.documentId, code:SessionErrorCode.DOCUMENT_NOT_FOUND, message:'Request targets another document'}));
      return;
    }
    if (envelope.type !== EnvelopeType.CANCEL_REQUEST && !this.isolatedWorkerRequests) envelope = snapshotSubmission(envelope);
    // Handle cancel request synchronously before queue execution if possible
    if (envelope.type === EnvelopeType.CANCEL_REQUEST) {
      const targetRequestId = envelope.payload?.targetRequestId;
      const cancelled = this.queue.cancel(targetRequestId);
      this._emit(
        createResponseEnvelope({
          type: EnvelopeType.CANCEL_RESPONSE,
          documentId: this.authority.documentId,
          sourceRevision: this.authority.sourceRevision,
          requestId: envelope.requestId,
          data: { targetRequestId, cancelled },
        })
      );
      return;
    }

    if (this.queue.queue.length >= this.maxPendingRequests) {
      this._emit(createErrorEnvelope({requestId:envelope.requestId, documentId:envelope.documentId, code:SessionErrorCode.EXECUTION_FAILED, message:'Session queue capacity exceeded'}));
      return;
    }
    // Enqueue task for serial processing
    this.queue.enqueue(async () => {
      if (this.terminated) return;

      try {
        if (envelope.type !== EnvelopeType.OPEN_REQUEST && envelope.documentId !== this.authority.documentId && !(envelope.type === EnvelopeType.CLOSE_REQUEST && !this.authority.documentId)) { const error=new Error('Request targets another document'); error.code=SessionErrorCode.DOCUMENT_NOT_FOUND; throw error; }
        switch (envelope.type) {
          case EnvelopeType.OPEN_REQUEST: {
            const summary = this.isolatedWorkerRequests ? await runCadSteps(this.authority.openSteps(envelope.payload||{}),{isCurrent:()=>!this.terminated,onProgress:progress=>this.onOpenProgress?.(envelope,progress)}) : this.authority.open(envelope.payload || {});
            this._emit(
              createResponseEnvelope({
                type: EnvelopeType.OPEN_RESPONSE,
                documentId: this.authority.documentId,
                sourceRevision: this.authority.sourceRevision,
                requestId: envelope.requestId,
                data: summary,
              })
            );
            break;
          }

          case EnvelopeType.COMMAND_REQUEST: {
            const result = this.authority.executeCommand({
              command: envelope.payload.command,
              baseRevision: envelope.baseRevision,
              transactionId: envelope.payload.transactionId,
              payloadDigest: envelope.payload.payloadDigest,
            });
            this._emit(
              createResponseEnvelope({
                type: EnvelopeType.COMMAND_RESPONSE,
                documentId: this.authority.documentId,
                sourceRevision: result.sourceRevision,
                requestId: envelope.requestId,
                data: result,
              })
            );
            break;
          }

          case EnvelopeType.UNDO_REQUEST:
          case EnvelopeType.REDO_REQUEST:{
            const undo=envelope.type===EnvelopeType.UNDO_REQUEST;
            const data=undo?this.authority.undo(envelope.baseRevision):this.authority.redo(envelope.baseRevision);
            this._emit(createResponseEnvelope({type:undo?EnvelopeType.UNDO_RESPONSE:EnvelopeType.REDO_RESPONSE,documentId:this.authority.documentId,sourceRevision:data.sourceRevision,requestId:envelope.requestId,data}));break;
          }
          case EnvelopeType.SAVE_REQUEST: {
            const saveResult = this.authority.save(envelope.payload || {});
            this._emit(
              createResponseEnvelope({
                type: EnvelopeType.SAVE_RESPONSE,
                documentId: this.authority.documentId,
                sourceRevision: saveResult.revision,
                requestId: envelope.requestId,
                data: saveResult,
              })
            );
            break;
          }

          case EnvelopeType.QUERY_REQUEST: {
            const queryResult = this.authority.query(
              envelope.payload.queryType,
              envelope.payload.params
            );
            this._emit(
              createResponseEnvelope({
                type: EnvelopeType.QUERY_RESPONSE,
                documentId: this.authority.documentId,
                sourceRevision: this.authority.sourceRevision,
                requestId: envelope.requestId,
                data: queryResult,
              })
            );
            break;
          }

          case EnvelopeType.CLOSE_REQUEST: {
            this.authority.close();
            this._emit(
              createResponseEnvelope({
                type: EnvelopeType.CLOSE_RESPONSE,
                documentId: null,
                sourceRevision: 0,
                requestId: envelope.requestId,
                data: { closed: true },
              })
            );
            break;
          }

          default:
            throw new Error(`Unsupported envelope type: ${envelope.type}`);
        }
      } catch (err) {
        this._emit(
          createErrorEnvelope({
            documentId: this.authority.documentId,
            sourceRevision: this.authority.sourceRevision,
            requestId: envelope.requestId,
            code: err.code || SessionErrorCode.EXECUTION_FAILED,
            message: err.message,
            details: {
              currentRevision: err.currentRevision,
              summary: err.summary,
            },
          })
        );
      }
    }, { requestId: envelope.requestId }).catch(err => {
      this._emit(createErrorEnvelope({requestId:envelope.requestId, documentId:envelope.documentId, sourceRevision:this.authority.sourceRevision, code:err.code || SessionErrorCode.EXECUTION_FAILED, message:err.message}));
    });
  }

  /**
   * Terminate transport and dispose authority resources.
   */
  terminate() {
    this.terminated = true;
    this.queue.dispose();
    this.authority.dispose();
    this.messageListeners.clear();
  }

  _emit(responseEnvelope) {
    if (this.terminated) return;
    // Match worker structured-clone isolation even for direct transport. Capture
    // the reply before subsequent mutations can alter cached projections.
    if(this.cloneQueryReplies&&responseEnvelope.type===EnvelopeType.QUERY_RESPONSE)responseEnvelope=structuredClone(responseEnvelope);
    // Asynchronous dispatch simulating message channel
    queueMicrotask(() => {
      if (this.terminated) return;
      for (const listener of this.messageListeners) {
        try {
          listener(responseEnvelope);
        } catch (e) {
          // Swallow listener errors
        }
      }
    });
  }
}

/**
 * Worker-based transport wrapping standard Web Worker / Worker thread.
 */
export class WorkerSessionTransport {
  constructor(worker,{checkpointBatchFrames=()=>1}={}) {
    this.checkpointBatchFrames=checkpointBatchFrames;this.lastOpenDelivery=null;
    this.mode = 'worker';
    this.worker = worker;
    this.messageListeners = new Set();
    this.terminated = false;
    this.failureListeners=new Set();this.failure=null;this.checkpointReceiver=new CheckpointWireReceiver();this.sendTail=null;this.openProgressListeners=new Set();this.openWire=null;
    this._onWorkerError=event=>{if(this.terminated||this.failure)return;this.failure=Object.assign(new Error(event?.message||'CAD worker transport failed'),{code:SessionErrorCode.EXECUTION_FAILED});this.checkpointReceiver.clear();for(const f of this.failureListeners)f(this.failure);};

    this._onWorkerExit=code=>this._onWorkerError(Error('CAD worker exited: '+code));
    this._onWorkerMessage = (event) => {
      if(this.terminated)return;let data;try{data=this.checkpointReceiver.accept(this._usesEventTarget ? event.data : event);}catch(error){this._onWorkerError(error);return;}
      if(data?.type===EnvelopeType.EVENT_NOTIFICATION&&data.event==='native-open-progress'){
        this._openProgress(data.requestId,data.progress);return;
      }
      if(data?.type===EnvelopeType.OPEN_RESPONSE||data?.type===EnvelopeType.ERROR_RESPONSE)this._openProgress(data.requestId,{phase:'worker-response'});
      if (data) {
        for (const listener of this.messageListeners) {
          listener(data);
        }
      }
    };

    this._usesEventTarget = typeof this.worker.addEventListener === 'function';
    if (this._usesEventTarget) {
      this.worker.addEventListener('message', this._onWorkerMessage);
      this.worker.addEventListener('error',this._onWorkerError);this.worker.addEventListener('messageerror',this._onWorkerError);
    } else if (this.worker.on) {
      this.worker.on('message', this._onWorkerMessage);this.worker.on('error',this._onWorkerError);this.worker.on('messageerror',this._onWorkerError);this.worker.on('exit',this._onWorkerExit);
    }
  }

  onMessage(listener) {
    this.messageListeners.add(listener);
    return () => this.messageListeners.delete(listener);
  }

  onFailure(listener){this.failureListeners.add(listener);return ()=>this.failureListeners.delete(listener);}
  onOpenProgress(listener){this.openProgressListeners.add(listener);return ()=>this.openProgressListeners.delete(listener);}
  _openProgress(requestId,progress){if(this.terminated||this.openWire?.requestId!==requestId)return;this.openWire={requestId,...progress};for(const fn of this.openProgressListeners)fn(this.openWire);}
  send(envelope) {
    if(this.failure)throw this.failure;
    if (this.terminated) throw Error('CAD worker transport terminated');
    if(envelope.type===EnvelopeType.COMMAND_REQUEST)envelope={...envelope,payload:{...envelope.payload,command:encodeCommand(envelope.payload.command)}};
    const opening=envelope.type===EnvelopeType.OPEN_REQUEST;
    if(opening){this.openWire={requestId:envelope.requestId};this._openProgress(envelope.requestId,{phase:'sending-checkpoint',frames:0});}
    const pages=checkpointWirePages(envelope);
    if(pages||this.sendTail){
      const send=async()=>{if(this.terminated||this.failure)return;if(!pages){this._postEnvelope(envelope);if(opening)this._openProgress(envelope.requestId,{phase:'checkpoint-sent'});return;}let start=performance.now(),frames=0,messages=0;const deliveryStart=start,capacity=this.checkpointBatchFrames();for(const frame of checkpointDeliveryBatches(pages,capacity)){if(this.terminated||this.failure)return;postCheckpointPage((value,transfer)=>this.worker.postMessage(value,transfer),frame);messages++;frames+=frame.phase==='batch'?frame.frames.length:1;if(opening){if(frame.phase==='end')this.lastOpenDelivery={frames,messages,capacity,deliveryMs:performance.now()-deliveryStart};this._openProgress(envelope.requestId,{phase:frame.phase==='end'?'checkpoint-sent':'sending-checkpoint',frames,messages});}if(performance.now()-start>=8){await (globalThis.scheduler?.yield?globalThis.scheduler.yield():new Promise(resolve=>setTimeout(resolve,0)));start=performance.now();}}};
      const tail=(this.sendTail||Promise.resolve()).then(send).catch(error=>this._onWorkerError(error));this.sendTail=tail;void tail.finally(()=>{if(this.sendTail===tail)this.sendTail=null;});return;
    }
    this._postEnvelope(envelope);if(opening)this._openProgress(envelope.requestId,{phase:'checkpoint-sent'});
  }
  _postEnvelope(envelope){
    const source=envelope.type===EnvelopeType.OPEN_REQUEST?envelope.payload?.source:null;
    if(source instanceof Uint8Array||source instanceof ArrayBuffer){
      const copy=source.slice(0),buffer=copy instanceof Uint8Array?copy.buffer:copy;
      this.worker.postMessage({...envelope,payload:{...envelope.payload,source:copy}},[buffer]);
    }else this.worker.postMessage(envelope);
  }

  terminate() {
    this.terminated = true;
    this.messageListeners.clear();this.failureListeners.clear();this.openProgressListeners.clear();this.openWire=null;this.checkpointReceiver.clear();
    if (this._usesEventTarget){this.worker.removeEventListener?.('message',this._onWorkerMessage);this.worker.removeEventListener?.('error',this._onWorkerError);this.worker.removeEventListener?.('messageerror',this._onWorkerError);}
    else{this.worker.off?.('message',this._onWorkerMessage);this.worker.off?.('error',this._onWorkerError);this.worker.off?.('messageerror',this._onWorkerError);this.worker.off?.('exit',this._onWorkerExit);}
    if (typeof this.worker.terminate === 'function') {
      this.worker.terminate();
    }
  }
}
