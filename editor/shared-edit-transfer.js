// Transfer source intent only, with distinct native document and engineering model custody.
export const sameOrderedSourceIds=(a,b)=>a===undefined&&b===undefined||Array.isArray(a)&&Array.isArray(b)&&a.length===b.length&&a.every((id,i)=>id===b[i]);
export function createEditTransfer(){
 let pending=null;
 return {
 capture(source,draft,context){
  pending=null;
  if(!draft)return;
  // The outgoing shared context is captured before either viewport changes.
  // Do not rebind a draft to a different model, primary or native revision.
  if(context&&(draft.engine!==context.engine||draft.model!==context.model||draft.componentId!==context.componentId||draft.revision!==context.revision||
   (draft.selectionIds!==undefined&&!sameOrderedSourceIds(draft.selectionIds,context.selectionIds))))return;
  const ids=context?.selectionIds??draft.selectionIds;
  pending={source,engine:draft.engine,model:draft.model,componentId:draft.componentId,revision:draft.revision,selectionIds:ids?[...ids]:undefined,intent:structuredClone(draft.intent)};
 },
 take(target,engine,model,componentId,revision,selectionIds){
  if(!pending)return {kind:'empty'};
  const p=pending;pending=null;
  if(p.engine!==engine||p.model!==model||p.componentId!==componentId||p.revision!==revision||!sameOrderedSourceIds(p.selectionIds,selectionIds))return {kind:'stale'};
  return {kind:'resume',source:p.source,target,componentId:p.componentId,intent:p.intent};
 },
 clear(){pending=null;},
 };
}
