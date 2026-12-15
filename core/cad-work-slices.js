/** Shared synchronous/cooperative execution of the same native CAD work plan.
 * A yield is a scheduling checkpoint, never a geometry tolerance or entity limit.
 * The UI owns lifecycle cancellation; generators keep partial state unpublished.
 */
export function drainCadSteps(steps){
  for(;;){const n=steps.next();if(n.done)return n.value;}
}
export function cadLoadCancelled(){const e=new Error('CAD import superseded');e.code='CAD_LOAD_SUPERSEDED';return e;}
const yieldTask=()=>globalThis.scheduler?.yield?globalThis.scheduler.yield():new Promise(resolve=>setTimeout(resolve,0));
export async function runCadSteps(steps,{isCurrent=()=>true,onProgress,clock=()=>performance.now(),yieldControl=yieldTask,frameBudgetMs=8}={}){
  let started=clock(),lastPhase=null,finished=false;
  const check=()=>{if(!isCurrent())throw cadLoadCancelled();};
  try{
    check();
    // Let loading status paint before even the first native operation.
    await yieldControl();check();
    for(;;){
      const n=steps.next();
      if(n.done){check();finished=true;return n.value;}
      const phase=n.value?.phase;
      if(phase&&phase!==lastPhase){lastPhase=phase;onProgress?.(n.value);}
      if(clock()-started>=frameBudgetMs){
        onProgress?.(n.value);await yieldControl();check();started=clock();
      }
    }
  }finally{if(!finished)steps.return?.();}
}
