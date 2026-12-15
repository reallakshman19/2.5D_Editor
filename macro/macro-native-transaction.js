import {ASYNC_ROUTE_CONTEXT} from './macro-prepared-route.js';
export function finishNativeMacro(result,finish){return result&&typeof result.then==='function'?result.then(finish):finish(result);}
export function commitNativeMacro(session,command,ctx){
 if(!ctx[ASYNC_ROUTE_CONTEXT])return session.executeCommand(command);
 const doc=session.document;
 return session.submitCommand(command,{documentId:doc.id,baseRevision:doc.revision}).then(result=>{if(result.document!==session.document)throw Error('Native macro publication superseded');return result;});
}
