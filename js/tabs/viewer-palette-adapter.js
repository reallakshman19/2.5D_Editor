import {engineeringModifyIntent} from '../ui/shared-palette-intents.js';
export function createViewerModifyAdapter({cad,hud,model,selected,open,status}){
 return tool=>{
  if(cad.hasDocument())return cad.activateModifyTool(tool)!==false;
  const intent=engineeringModifyIntent(tool,model(),selected());
  if(intent.kind==='shared'){hud()?.cancel?.();open(selected(),intent.operation);return true;}
  if(intent.kind==='unimplemented'){hud()?.cancel?.();status(tool+' is not yet implemented for engineering geometry; native DXF command remains available','active');return false;}
  return hud()?.activateModifyTool?.(tool)!==false;
 };
}
