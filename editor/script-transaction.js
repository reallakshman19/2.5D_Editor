import {createHistoryRecord,createInitialHistoryState} from './history.js';
import {makeHistoryDelta} from './route-history-delta.js';
// One macro script is one edit: it either stays applied as a single Undo step or leaves the model
// exactly as it was. Lines still publish one by one, so later lines can use earlier results.
export function beginScriptTransaction(store,{routeEngineVersion,maxHistory=200,encode=r=>r,beforeRewrite=()=>{}}={}){
 const base=store.getState();let model=base.model,foreign=false,open=true;
 // An edit from the user or another tool between two lines is not ours to undo.
 const release=store.subscribe((state,command)=>{
  if(state.model===model)return;model=state.model;
  if(!String(command?.meta?.source||'').startsWith('macro'))foreign=true;
 });
 const close=()=>{if(!open)throw Error('Macro script transaction already closed');open=false;release();};
 const depth=state=>state.history?.undoStack?.length||0;
 return {
  commit(command){
   close();const state=store.getState(),history=base.history||createInitialHistoryState();
   if(foreign)return {collapsed:false,reason:'another edit was made while the script was running'};
   if(state.model===base.model||depth(state)-depth(base)===1)return {collapsed:true};
   beforeRewrite();
   const record=encode(createHistoryRecord(command,makeHistoryDelta(base,state),{routeEngineVersion,deltaFormat:1}));
   store.replaceHistory({...history,undoStack:[...(history.undoStack||[]),record].slice(-maxHistory),redoStack:[]},command);
   return {collapsed:true};
  },
  rollback(command){
   close();const state=store.getState();
   if(foreign)return {rolledBack:false,reason:'another edit was made while the script was running; use Undo to remove the script lines'};
   if(state.model===base.model&&state.selection===base.selection&&state.history===base.history)return {rolledBack:true};
   beforeRewrite();store.restore(base,command);return {rolledBack:true};
  },
 };
}
