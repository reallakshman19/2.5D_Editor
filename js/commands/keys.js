// The one place that hears the keys of the page. Panels, tools and the drawing sign in here instead of listening
// on the window themselves. They are asked in the order in which they signed in; whoever calls
// stopImmediatePropagation keeps the key. What nobody took is typed into the command line.
const pages=new WeakMap();
function pass(owners,ev){
 let kept=false;const own=Object.hasOwn(ev,'stopImmediatePropagation'),stop=ev.stopImmediatePropagation;ev.stopImmediatePropagation=()=>{kept=true;stop?.call(ev);};
 for(const owner of [...owners])if(!kept&&owners.has(owner))owner(ev);
 if(own)ev.stopImmediatePropagation=stop;else delete ev.stopImmediatePropagation;
 return kept;
}
function phase(late){
 const page=globalThis.window;if(!page?.addEventListener)return null;
 let both=pages.get(page);if(!both)pages.set(page,both={});const name=late?'late':'early';
 return both[name]??={owners:new Set(),rest:null,page,hear(ev){if(!pass(this.owners,ev)&&!ev.defaultPrevented)this.rest?.(ev);}};
}
/** Hears every key of the page until the returned function is called. `late` ones come after the field or button that has the focus. */
export function onKey(owner,{late=false}={}){
 const p=phase(late);if(!p)return ()=>{};
 if(!p.on){p.on=ev=>p.hear(ev);p.page.addEventListener('keydown',p.on,!late);}
 p.owners.add(owner);
 return ()=>{p.owners.delete(owner);if(!p.owners.size&&!p.rest&&p.on){p.page.removeEventListener('keydown',p.on,!late);p.on=null;}};
}
/** Something that text can be typed into, or a list whose entries are chosen by letter. A tick box is not. */
export const inField=t=>Boolean(t&&(t.isContentEditable||/^(INPUT|TEXTAREA|SELECT)$/i.test(t.tagName||'')&&!/^(button|checkbox|radio|range|color|file|submit|reset)$/.test(t.type||'')));
const AIDS={F3:'snap',F8:'ortho',F9:'grid',F10:'polar'},MODE={Digit1:'draw',Digit2:'model',Digit3:'edit'};
/**
 * What happens to a key that no panel or tool wants. Letters start a command; numbers and @ go to the command line
 * while a tool waits for a point; in the model X, Y and Z then lock a direction, so they are left alone.
 *   mode() 'draw', 'model', 'edit' or null · running() is a tool active · type(text) into the command line, or the list of 3D Edit
 */
export function typedKeys({mode,running,type,run,goTo}){
 const p=phase(false),off=onKey(()=>{});if(!p)return off;
 p.rest=ev=>{
  const m=mode();if(!m||ev.isComposing||document.querySelector('dialog:modal'))return;
  const take=()=>{ev.preventDefault();ev.stopImmediatePropagation();},plain=!ev.ctrlKey&&!ev.metaKey&&!ev.altKey,field=inField(ev.target);
  if(ev.altKey&&!ev.ctrlKey&&!ev.metaKey&&!ev.shiftKey&&MODE[ev.code]&&!field){take();return goTo(MODE[ev.code]);}
  if(!plain)return;
  if(m==='model'&&AIDS[ev.key]){take();return run(AIDS[ev.key]);}
  if(field||ev.key.length!==1||document.querySelector('.hifi-menu:popover-open'))return;
  const busy=m!=='edit'&&running();
  if(m==='model'&&busy&&/^[xyz+\-]$/i.test(ev.key))return;
  if(ev.key==='/'){take();type('');}
  else if(/^\p{L}$/u.test(ev.key)||busy&&/^[\d@.,+\-]$/.test(ev.key)){take();type(ev.key);}
 };
 return ()=>{p.rest=null;off();};
}
