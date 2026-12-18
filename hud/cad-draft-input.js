import {queueNativeControllerInput,runNativeControllerAction} from '../js/renderer/cad-interactive-transaction.js';

function* addPoint(draft,resolvePoint){
 const base=draft.anchorPoint||{x:0,y:0,z:0};
 const {point,seed}=resolvePoint(base);
 if(seed&&!draft.anchorPoint)yield* draft._handlePointClickSteps(base);
 return yield* draft._handlePointClickSteps(point);
}

export function submitDraftHudPoint(draft,resolvePoint){
 return queueNativeControllerInput(draft,()=>runNativeControllerAction(draft,addPoint(draft,resolvePoint)));
}

export function commitDraftHudEntity(draft,entity){
 return queueNativeControllerInput(draft,()=>runNativeControllerAction(draft,draft._executeAddEntity(entity)));
}
