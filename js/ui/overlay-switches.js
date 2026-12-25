// A switch for each overlay in a display menu, made from the list of overlays.
import {OVERLAYS,overlayShown,showOverlay} from '../../core/overlays/index.js';
/**
 * @param {HTMLElement} menu
 * @param {{after?:?HTMLElement, status?:Function}} options `after` is the row they follow; without it they go last
 */
export function addOverlaySwitches(menu,{after=null,status=()=>{}}={}){
 if(!menu||menu.querySelector('[data-overlay]'))return;
 const inputs=OVERLAYS.map(({id,title})=>{
  const label=document.createElement('label'),input=document.createElement('input');label.className='hifi-toggle hifi-model-only';label.dataset.overlay=id;input.type='checkbox';input.checked=overlayShown(id);
  input.onchange=()=>showOverlay(id,input.checked).catch(e=>{input.checked=!input.checked;status(title+' could not be shown: '+e.message,'error');});
  label.append(input,title);if(after)after.after(label);else menu.append(label);after=after&&label;return {id,input};
 });
 // The other view has the same switches.
 menu.addEventListener('beforetoggle',()=>{for(const {id,input} of inputs)input.checked=overlayShown(id);});
}
