// User preference, not an engineering setting. Canvas presets remain intact
// when unlinked; linking maps only shell light/dark to the corresponding preset.
export const shellForCanvas=theme=>theme==='DraftLight'?'light':'dark';
export const canvasForShell=theme=>theme==='light'?'DraftLight':'NavisDark';
export function bindWorkspaceTheme({shell,canvas,link,storage,key,applyShell}){
 if(!canvas||!link)return;
 link.checked=storage.getItem(key)!=='false'; // one look for app and canvas unless the user separates them
 const syncFromCanvas=()=>{if(link.checked)applyShell(shellForCanvas(canvas.value));};
 const syncFromShell=()=>{if(!link.checked)return;const theme=canvasForShell(shell());if(canvas.value!==theme){canvas.value=theme;canvas.dispatchEvent(new Event('change',{bubbles:true}));}};
 link.addEventListener('change',()=>{storage.setItem(key,String(link.checked));syncFromCanvas();});
 canvas.addEventListener('change',syncFromCanvas);
 return {syncFromShell,syncFromCanvas};
}
