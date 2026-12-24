// Menus are native popovers: they close on a click elsewhere by themselves.
// This places one next to the button that opens it and moves through it with the arrow keys.
// Esc closes the open menu and nothing else: a selection or a running tool stays for the next Esc.
// Listening starts when this file loads, so that it comes before the drawing's own key handling.
globalThis.window?.addEventListener('keydown',e=>{
 const m=e.key==='Escape'&&document.querySelector('.hifi-menu:popover-open');if(!m)return;
 e.preventDefault();e.stopImmediatePropagation();m.hidePopover();document.querySelector(`[popovertarget="${m.id}"]`)?.focus();
},true);
export function placeMenus(root){
 const opener=menu=>root.querySelector(`[popovertarget="${menu.id}"]`);
 function place(menu){
  const b=opener(menu);if(!b)return;const r=b.getBoundingClientRect(),side=menu.classList.contains('hifi-rail-side'),w=menu.offsetWidth,h=menu.offsetHeight,W=innerWidth,H=innerHeight;
  const left=side?r.right+8:menu.dataset.align==='end'?r.right-w:r.left,top=side?r.top-6:r.bottom+6;
  menu.style.left=Math.max(8,Math.min(left,W-w-8))+'px';menu.style.top=Math.max(8,Math.min(top,H-h-8))+'px';
 }
 // Its size is known only once it is open, so it stays invisible until it has its place.
 const before=e=>{if(e.target.classList?.contains('hifi-menu')&&e.newState==='open')e.target.style.visibility='hidden';};
 const toggle=e=>{const m=e.target;if(!m.classList?.contains('hifi-menu'))return;opener(m)?.setAttribute('aria-expanded',String(e.newState==='open'));if(e.newState==='open'){place(m);m.style.visibility='';}else for(const d of m.querySelectorAll('details[open]'))d.open=false;};
 const click=e=>{const b=e.target.closest?.('button'),m=b?.closest('.hifi-menu');if(m&&!b.hasAttribute('data-stay')&&m.matches(':popover-open'))m.hidePopover();};
 const key=e=>{
  if(e.key!=='ArrowDown'&&e.key!=='ArrowUp')return;const m=document.querySelector('.hifi-menu:popover-open');if(!m||e.target.matches?.('select,input:not([type=checkbox])')||!(m.contains(e.target)||opener(m)===e.target))return;
  const items=[...m.querySelectorAll('button,select,input,summary')].filter(i=>!i.disabled&&i.offsetParent),i=items.indexOf(e.target);e.preventDefault();items[(i+(e.key==='ArrowDown'?1:items.length+(i<0?0:-1)))%items.length]?.focus();
 };
 // The tool's own handler runs first; the menu closes after it.
 root.addEventListener('beforetoggle',before,true);root.addEventListener('toggle',toggle,true);root.addEventListener('click',click);root.addEventListener('keydown',key);
 return {destroy(){root.removeEventListener('beforetoggle',before,true);root.removeEventListener('toggle',toggle,true);root.removeEventListener('click',click);root.removeEventListener('keydown',key);}};
}
