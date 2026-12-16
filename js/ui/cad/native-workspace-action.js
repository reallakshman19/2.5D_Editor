/** Shared transaction boundary for workspace controls; direct library calls retain
 * their synchronous result. All live callers consume acknowledged objects. */
export function submitWorkspaceCommand(session,command,{live=session.interactiveWorkerTransactions===true}={}){
 if(!live)return session.executeCommand(command);
 const doc=session.document;
 return session.submitCommand(command,{documentId:doc.id,baseRevision:doc.revision}).then(result=>{
  if(result.document!==session.document||result.document.id!==doc.id)throw Error('Native workspace action superseded');
  return result;
 });
}
export function finishWorkspaceAction(result,finish,onError){
 if(result&&typeof result.then==='function'){
  const next=result.then(finish);return onError?next.catch(onError):next;
 }
 return finish(result);
}
export function committedWorkspaceCommand(session,command){
 const find=c=>{if(c instanceof command.constructor)return c;for(const child of c?.commands||[]){const match=find(child);if(match)return match;}return null;};
 return find(session.commandHistory.undoStack.at(-1))||command;
}
export const createdWorkspaceEntities=(session,result)=>(result.changeSet?.added||[]).map(row=>session.getEntity(row.entityId)).filter(Boolean);
export const sameSelection=(session,ids)=>JSON.stringify(session.selectionManager.getIds())===JSON.stringify(ids);
