// No second active-command store: adapters report the live controller state.
export function engineeringHudIntent(state){
 if(!state||state.mode==='idle'||state.mode==='cad-tool')return null;
 if(state.mode==='external-edit')return state.activeTool?.toLowerCase().replaceAll('_','-')||null;
 if(state.mode==='modify-tool')return state.activeTool?.toLowerCase().replaceAll('_','-')||null;
 if(state.mode==='insert-component')return state.insertContext?.component?.toLowerCase()||null;
 if(state.mode==='planar-guide')return state.guideType?.toLowerCase()||null;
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
  if(sharedOpen()){showExternal(tool);set(tool);return true;}
  const active=engineeringHudIntent(hudState());
  if(active){set(active);return true;}
  clear();return result;
 }catch(error){clear();throw error;}
}
