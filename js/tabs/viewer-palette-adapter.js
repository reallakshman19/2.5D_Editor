import {engineeringModifyIntent} from '../ui/shared-palette-intents.js';
export function createViewerModifyAdapter({cad,hud,model,selected,open,deleteSelected,status}){
 return tool=>{
  if(cad.hasDocument())return cad.activateModifyTool(tool)!==false;
  if(tool==='DELETE'&&selected()&&deleteSelected){hud()?.cancel?.();return deleteSelected();}
  const intent=engineeringModifyIntent(tool,model(),selected());
  if(intent.kind==='shared'){hud()?.cancel?.();return open(selected(),intent.operation)!==false;}
  if(intent.kind==='unsupported-source'){hud()?.cancel?.();status('Selected source does not support '+tool+'; choose an applicable geometry owner','active');return false;}
  if(intent.kind==='unimplemented'){hud()?.cancel?.();status(tool+' is not yet implemented for engineering geometry; native DXF command remains available','active');return false;}
  return hud()?.activateModifyTool?.(tool)!==false;
 };
}
