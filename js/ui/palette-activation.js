// No second active-command store: adapters report the live controller state.
export function paletteToolId(value){
 const key=String(value??'').trim().toLowerCase().replaceAll('_','-');
 return !key||key==='idle'?null:key==='ocr'?'ocr-convert':key;
}
export function engineeringHudIntent(state){
 if(!state||state.mode==='idle'||state.mode==='cad-tool')return null;
 if(state.mode==='external-edit')return paletteToolId(state.activeTool);
 if(state.mode==='modify-tool')return paletteToolId(state.activeTool);
 if(state.mode==='insert-component')return paletteToolId(state.insertContext?.component);
 if(state.mode==='planar-guide')return state.pathOwner?state.pathOwner.tool||'profile':paletteToolId(state.guideType);
 return {'line-draw':'line','polyline-draw':'polyline','spline-draw':'spline','circle-draw':'circle','arc-draw':'arc'}[state.mode]||null;
}
export function activatePaletteCommand(tool,run,{isNative,hudState,sharedOpen,showExternal,clear,set}){
 try{
  const result=run();
  // Native coordinators already publish authoritative active state; immediate
  // conversion promises never re-activate a tool after cancellation.
  if(result&&typeof result.then==='function')return result;
  if(result===false){clear();return false;}
  if(isNative())return result;
  if(sharedOpen()){const id=paletteToolId(tool);showExternal(id);set(id);return true;}
  const active=engineeringHudIntent(hudState());
  if(active){set(active);return true;}
  clear();return result;
 }catch(error){clear();throw error;}
}
