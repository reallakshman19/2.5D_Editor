// Move intent, not a renderer, DOM, prepared worker result, or second model.
export function createEditTransfer(){
 let pending=null;
 return {
 capture(source,draft){pending=draft?{source,engine:draft.engine,model:draft.model,componentId:draft.componentId,intent:structuredClone(draft.intent)}:null;},
 take(target,engine,model,componentId){
  if(!pending)return {kind:'empty'};
  const p=pending;pending=null;
  if(p.engine!==engine||p.model!==model||p.componentId!==componentId)return {kind:'stale'};
  return {kind:'resume',source:p.source,target,componentId:p.componentId,intent:p.intent};
 },
 clear(){pending=null;},
 };
}
