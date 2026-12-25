// Orbit: while it is on, a drag with the left button turns the view. A click still picks or places.
export function installOrbit({button,renderer,status,canUse=()=>true}){
 const set=on=>{on=on&&canUse();if(on===Boolean(renderer()?._orbitTool))return;renderer()?.setOrbitTool(on);button.classList.toggle('active',on);button.setAttribute('aria-pressed',String(on));status(on?'Orbit is on: drag to turn the view. Esc ends it.':'Orbit is off',on?'active':'idle');};
 button.setAttribute('aria-pressed','false');button.addEventListener('click',()=>{if(!canUse())return status('Orbit works with a model, not with a flat drawing','idle');set(!renderer()?._orbitTool);button.blur();});
 // Esc ends Orbit first and leaves the tool that is running.
 const key=ev=>{if(ev.key!=='Escape'||!renderer()?._orbitTool||button.offsetParent===null||document.querySelector('dialog:modal'))return;ev.preventDefault();ev.stopImmediatePropagation();set(false);};
 window.addEventListener('keydown',key,true);
 return {set,destroy(){window.removeEventListener('keydown',key,true);}};
}
