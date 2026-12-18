/** Live controller actions share the native session queue. Generator state machines
 * retain synchronous direct-call compatibility for existing non-UI integrations.
 * A retired tool may finish an explicitly submitted edit, but cannot restore its
 * prompts, selection, or draft chain over a newer tool or document. */
export function retireNativeAction(controller){controller._nativeEpoch=(controller._nativeEpoch||0)+1;controller._nativeAction=null;controller._nativeInputQueue=null;}
export function nativeActionPending(controller){return Boolean(controller._nativeAction);}
const isPromise=v=>v&&typeof v.then==='function';
export const finishNativeAction=(value,finish)=>isPromise(value)?value.then(finish):finish(value);

export function queueNativeControllerInput(controller, run, key) {
 const session=controller.cadSession;
 if(!session?.interactiveWorkerTransactions)return run();
 const docId=session.document?.id,epoch=controller._nativeEpoch,generation=session._generation;
 const current=()=>controller.cadSession===session&&session.document?.id===docId&&session._generation===generation&&controller._nativeEpoch===epoch;
 const prior=controller._nativeInputQueue;
 const queue=prior&&prior.session===session&&prior.docId===docId&&prior.generation===generation?prior:{session,docId,generation,failed:false,tail:null};
 const runCurrent=()=>current()&&!queue.failed?run():null;
 if(key!==undefined&&queue.tail&&queue.key===key)return null;
 queue.key=key;
 const runAfterEdits=()=>session.getTransactionStatus?.().pending>0?session.whenIdle().then(runCurrent):runCurrent();
 const result=queue.tail?queue.tail.then(runAfterEdits):runAfterEdits();
 if(!isPromise(result))return result;
 controller._nativeInputQueue=queue;
 const tail=Promise.resolve(result).then(value=>{
  if(value===false||value===null||value?.ok===false)queue.failed=true;
 },()=>{queue.failed=true;});
 queue.tail=tail;
 void tail.then(()=>{if(controller._nativeInputQueue===queue&&queue.tail===tail)controller._nativeInputQueue=null;});
 return result;
}
function matchingCommand(command,target){if(command?.constructor===target.constructor&&command.name===target.name)return command;for(const child of command?.commands||[]){const match=matchingCommand(child,target);if(match)return match;}return null;}
export function runNativeControllerAction(controller,steps){
 const session=controller.cadSession,renderer=controller.renderer,live=session?.interactiveWorkerTransactions===true;
 if(live&&nativeActionPending(controller)){controller.onPromptChange?.('Applying previous native edit; choose the next point after acknowledgement.');return null;}
 const epoch=controller._nativeEpoch||0,docId=session?.document?.id,action={};
 const current=()=>controller.cadSession===session&&controller.renderer===renderer&&session?.document?.id===docId&&(controller._nativeEpoch||0)===epoch;
 const publish=(command,result,basis)=>{
  if(!result||result.document!==session.document||controller.cadSession!==session||controller.renderer!==renderer||session.document.id!==docId)return null;
  renderer?.renderCadModel?.(result.renderModel,{autoFit:false});
  const committedCommand=result.document.revision!==basis?matchingCommand(session.commandHistory?.undoStack?.at(-1),command)||command:command;
  const createdEntities=(result.changeSet?.added||[]).map(e=>session.getEntity(e.entityId)).filter(Boolean);
  return {...result,committedCommand,createdEntities};
 };
 function advance(method,value){
  const step=steps[method](value);if(step.done)return step.value;
  const command=step.value,basis=session.document.revision;
  if(!live){let result;try{result=publish(command,session.executeCommand(command),basis);}catch(error){return advance('throw',error);}return advance('next',result);}
  controller._nativeAction=action;
  return session.submitCommand(command,{documentId:docId,baseRevision:basis}).then(result=>{
   const output=publish(command,result,basis);if(!output||!current()){steps.return();return null;}return advance('next',output);
  },error=>{if(!current()){steps.return();return null;}return advance('throw',error);});
 }
 try{const result=advance('next');if(!isPromise(result))return result;
  return result.catch(error=>{if(current())controller.onPromptChange?.('Native edit error: '+error.message);return null;}).finally(()=>{if(controller._nativeAction===action)controller._nativeAction=null;});
 }catch(error){if(!live)throw error;if(current())controller.onPromptChange?.('Native edit error: '+error.message);return null;}
}
