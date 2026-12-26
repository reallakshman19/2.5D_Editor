// The strip at the top of the view: the name of the tool, its options in one row, and one line that says what comes next.
import {el} from '../ui/steel-fields.js';
import {icon} from '../ui/icons.js';
import {editStyle} from './edit-style.js';
export function openStrip({host,name,image,close,changed,named=true,inFlow=false}){
 editStyle();host.querySelector('.edit-to-model,.edit-strip')?.dispatchEvent(new Event('retire'));
 const root=el('section'),row=el('div'),title=el('strong'),box=el('div'),x=el('button','×'),line=el('div'),low=el('div'),hint=el('p'),ways=el('div'),tip=el('div');let shown='',inputs=new Map();
 root.className='edit-strip';root.dataset.tool=image;root.dataset.geometryControls=tip.dataset.geometryControls='true';root.setAttribute('role','toolbar');root.setAttribute('aria-label',name);row.className='edit-strip-row';box.className='edit-strip-fields';line.className='edit-strip-line';ways.className='edit-strip-ways';tip.className='edit-tip';tip.hidden=true;
 title.innerHTML=icon(image,17);if(named)title.append(el('span',name));x.type='button';x.setAttribute('aria-label','Close '+name);x.onclick=close;hint.setAttribute('role','status');row.append(title,box,x);low.className='edit-strip-fields';line.append(low,hint,ways);root.append(row,line);host.append(root,tip);
 for(const e of ['pointerdown','pointerup','click','dblclick','wheel','contextmenu'])root.addEventListener(e,ev=>ev.stopPropagation());
 root.addEventListener('keydown',ev=>{if(ev.key==='Escape'){ev.preventDefault();ev.stopPropagation();close();}else if(!ev.ctrlKey&&!ev.metaKey)ev.stopPropagation();});root.addEventListener('retire',close);
 // It takes the row beside the buttons of the view, and tells the page how much it covers.
 const fit=()=>{const bar=document.getElementById('hifi-viewer-toolbar')?.getBoundingClientRect(),h=host.getBoundingClientRect();root.style.maxWidth=Math.max(300,(bar?.width&&bar.left>h.left?bar.left:h.right)-h.left-24)+'px';host.style.setProperty('--strip-height',root.offsetHeight+8+'px');};
 const layout=inFlow?()=>{}:fit;
 const watch=!inFlow&&typeof ResizeObserver==='function'?new ResizeObserver(fit):null;watch?.observe(host);watch?.observe(root);
 if(inFlow)root.classList.add('edit-strip-in-flow');else host.classList.add('has-strip');
 function field(f){
  const w=el('label');w.title=f.title||(f.fixed?'Given by the pipe':'');w.classList.toggle('is-fixed',Boolean(f.fixed));let c;
  if(f.options){c=el('select');for(const [v,t] of f.options){const o=el('option',t);o.value=v;c.append(o);}c.value=f.value;c.disabled=Boolean(f.fixed);c.onchange=()=>{changed(f.key,c.value);c.blur();};}
  else{c=el('input');c.type='text';c.inputMode=f.number?'decimal':'text';c.value=f.value??'';c.placeholder=f.placeholder||'';c.autocomplete='off';if(f.wide)c.className='is-wide';c.onchange=()=>{const n=Number(c.value.replace(',','.'));if(!f.number)changed(f.key,c.value.trim());else if(c.value.trim()!==''&&Number.isFinite(n))changed(f.key,n);else c.value=f.value??'';};if(f.enter)c.onkeydown=ev=>{if(ev.key==='Enter'){ev.preventDefault();ev.stopPropagation();f.enter(c);}};if(f.input)c.oninput=()=>f.input(c.value);w.append(el('span',f.label));}
  c.setAttribute('aria-label',f.name||f.label||f.key);w.append(c);inputs.set(f.key,c);return w;
 }
 return {root,tip,
  /** Draws the fields again only when they are others than before, so that a list stays open and a number stays typed. */
  fields(list){const key=JSON.stringify(list.map(f=>[f.key,f.options,f.fixed,f.options?f.value:0,f.label]));if(key===shown){for(const f of list)if(!f.options&&!f.keep&&document.activeElement!==inputs.get(f.key))inputs.get(f.key).value=f.value??'';return;}shown=key;const had=[...inputs].find(([,c])=>c===document.activeElement)?.[0];inputs=new Map();box.replaceChildren(...list.filter(f=>!f.below).map(field));low.replaceChildren(...list.filter(f=>f.below).map(field));low.hidden=!low.childElementCount;if(had)inputs.get(had)?.focus();layout();},
  input:key=>inputs.get(key),
  say(text,tone=''){if(hint.textContent!==text)hint.textContent=text;hint.dataset.tone=tone;},
  ways(list){const key=list.map(w=>w.label).join('|');if(ways.dataset.key===key)return;ways.dataset.key=key;ways.replaceChildren(...list.map(w=>{const b=el('button',w.label);b.type='button';b.onclick=w.run;return b;}));layout();},
  /** Beside the pointer, never under it. */
  point(ev,lines){tip.hidden=!lines?.length;if(tip.hidden)return;tip.replaceChildren(...lines.map((t,i)=>el(i?'span':'b',t)));const h=host.getBoundingClientRect(),w=tip.offsetWidth,t=tip.offsetHeight;let x=ev.clientX-h.left+18,y=ev.clientY-h.top+20;if(x+w>h.width-8)x=ev.clientX-h.left-w-14;if(y+t>h.height-8)y=ev.clientY-h.top-t-14;tip.style.left=Math.max(8,x)+'px';tip.style.top=Math.max(8,y)+'px';},
  destroy(){watch?.disconnect();if(!inFlow){host.classList.remove('has-strip');host.style.removeProperty('--strip-height');}root.remove();tip.remove();}};
}
