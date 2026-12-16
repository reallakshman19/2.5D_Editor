/** Preserve direct-call compatibility; live commands publish only acknowledged
 * results from the current source, not the original submitted command object. */
export function nativeBarAction(session,command,finish,onError){
 const doc=session.document,revision=doc.revision;
 const publish=result=>{if(result.document!==session.document||result.document.id!==doc.id)throw Error('Native command superseded');return finish(result);};
 try{
  if(!session.interactiveWorkerTransactions)return publish(session.executeCommand(command));
  return session.submitCommand(command,{documentId:doc.id,baseRevision:revision}).then(publish).catch(onError);
 }catch(error){return onError(error);}
}
export function committedBarCommand(session,command){
 const find=c=>{if(c instanceof command.constructor)return c;for(const child of c?.commands||[]){const result=find(child);if(result)return result;}return null;};
 return find(session.commandHistory.undoStack.at(-1))||command;
}
export function nativeBarSave(session,name,options,finish,onError){
 const docId=session.document.id;
 const publish=result=>{if(session.document?.id!==docId)throw Error('Native save superseded');return finish(result);};
 try{
  if(!session.interactiveWorkerTransactions)return publish(session.saveDxf(name,options));
  return session.submitSave(name,options).then(publish).catch(onError);
 }catch(error){return onError(error);}
}
