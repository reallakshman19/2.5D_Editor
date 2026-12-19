import {binaryGlbReference} from '../../core/engineering/glb-reference.js';
import {restoreEngineeringGLB} from './restoreEngineeringGLB.js';
/** One ordered import receipt. A newer request or a different source
 * invalidates older completion messages. Renderer still owns mesh custody.
 */
export function createViewerGlbImport(){
 let epoch=0,tail=Promise.resolve();
 const invalidate=()=>++epoch;
 return {invalidate,open(file,context,metresPerUnit){
  if(!file)return Promise.reject(Error('No GLB file provided'));
  const ticket=++epoch,current=()=>ticket===epoch&&context.isCurrent();
  const task=async()=>{
   if(!current())return {cancelled:true};
   context.status('Loading '+file.name+'...','active');
   try{
    const source=await file.arrayBuffer();
    if(!current())return {cancelled:true};
    const restored=!context.relinkName&&await restoreEngineeringGLB(file,context.workspace,current,source);
    if(!current())return {cancelled:true};
    if(restored){const receipt={sourceName:file.name,sourceType:'glb',editable:true,bytes:file.size};context.complete(receipt);return receipt;}
    const reference=binaryGlbReference(context.relinkName||file.name||'Reference.glb',source,metresPerUnit);
    if(!current())return {cancelled:true};
    const loaded=await context.renderer.loadReferenceGLB(reference,{isCurrent:current});
    if(!current()||loaded===false)return {cancelled:true};
    await context.commitReference(reference,file.name);
    if(!current())return {cancelled:true};
    const receipt={sourceName:file.name,sourceType:'glb',editable:false,bytes:file.size};context.complete(receipt);return receipt;
   }catch(e){if(!current())return {cancelled:true};context.status('GLB load failed: '+file.name+' — '+e.message,'error');throw e;}
  };
  const result=tail.then(task,task);tail=result.catch(()=>{});return result;
 }};
}
