import {COMMON_PALETTE,engineeringModifyIntent} from './shared-palette-intents.js';
import {NATIVE_COORDINATE_MODIFY} from './cad/native-coordinate-editor.js';
const construction=new Set(['line','polyline','rectangle','polygon','spline','circle','arc','ellipse']);
export function installThreeEditCommonCommands(commands,api){
 for(const d of COMMON_PALETTE)commands.register('common.'+d.id,()=>{
  if(api.native()){
   if(['move','rotate','copy','delete'].includes(d.id))return api.nativeTransform(d.id);
   const tool=d.callback==='onActivateAnnotateTool'?d.arg.toUpperCase():d.id.toUpperCase();
   if(construction.has(d.id)||d.callback==='onActivateAnnotateTool'||d.callback==='onShowHudInsertMode'||d.id==='block'||NATIVE_COORDINATE_MODIFY.includes(tool))return api.nativeCoordinate(tool);
   return {kind:'warning',message:'Native '+d.id+' uses existing 2D acquisition/measurement tools; source retained'};
  }
  if(construction.has(d.id))return api.createGuide({guideType:d.id.toUpperCase()});
  if(d.callback==='onActivateAnnotateTool')return api.createAnnotation({kind:d.arg.toUpperCase()});
  if(d.callback==='onShowHudInsertMode')return api.catalogue(d.arg);
  if(d.id==='auto-bend'||d.id==='auto-tee')return api.autoConvert(d.id);
  if(d.callback==='onActivateModifyTool'){const intent=engineeringModifyIntent(d.arg,api.model(),api.selected());if(intent.kind==='shared')return api.edit(intent.operation);if(intent.kind==='break')return api.breakSpan(intent);return {kind:'warning',message:'Select an applicable source for '+d.id};}
  return {kind:'warning',message:d.id+' requires the native drawing acquisition workflow; source retained'};
 },null,d.id.replaceAll('-',' '));
}
