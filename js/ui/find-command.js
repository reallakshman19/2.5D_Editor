import {ownWorkspaceDialog} from './workspace-overlay-lifecycle.js';
// Find (Ctrl K): every command the top bar, the rail and the view menus offer in this mode.
const text=b=>(b.getAttribute('aria-label')||b.textContent).replace(/\s+/g,' ').trim();
function commands(){
 const rows=[];
 for(const b of document.querySelectorAll('#hifi-topbar .hifi-menu button,#hifi-left-palette .hifi-rail-content button,#hifi-viewer-toolbar button')){
  const menu=b.closest('.hifi-menu');if(b.hasAttribute('popovertarget')||b.disabled||b.hidden||getComputedStyle(b).display==='none')continue;
  const opener=menu&&document.querySelector(`[popovertarget="${menu.id}"]`);if(opener&&getComputedStyle(opener).display==='none')continue;
  rows.push({button:b,label:text(b),from:menu?.getAttribute('aria-label')||(opener?text(opener):''),also:b.title});
 }
 return rows;
}
export function openFind(){
 const rows=commands(),d=document.createElement('dialog'),input=document.createElement('input'),list=document.createElement('div');let shown=[],at=0;
 d.className='hifi-find';d.setAttribute('aria-label','Find a command');input.type='search';input.placeholder='Find a command';input.setAttribute('aria-label','Find a command');list.setAttribute('role','listbox');d.append(input,list);
 const run=row=>{d.close();row?.button.click();},mark=()=>[...list.children].forEach((e,i)=>{e.setAttribute('aria-selected',String(i===at));if(i===at)e.scrollIntoView({block:'nearest'});});
 function draw(){
  const q=input.value.trim().toLowerCase(),score=r=>{const l=r.label.toLowerCase();return !q?1:l.startsWith(q)?4:l.includes(q)?3:(r.from+' '+r.also).toLowerCase().includes(q)?2:0;};
  shown=rows.map(r=>[score(r),r]).filter(([s])=>s).sort((a,b)=>b[0]-a[0]).map(([,r])=>r);at=0;
  list.replaceChildren(...shown.map(r=>{const b=document.createElement('button'),from=document.createElement('small');b.type='button';b.tabIndex=-1;b.setAttribute('role','option');b.textContent=r.label;from.textContent=r.from;b.append(from);b.onclick=()=>run(r);return b;}));
  if(!shown.length){const p=document.createElement('p');p.textContent='No command with that name in this mode';list.append(p);}mark();
 }
 input.oninput=draw;d.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();run(shown[at]);}else if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();at=(at+(e.key==='ArrowDown'?1:shown.length-1))%Math.max(1,shown.length);mark();}};
 d.onclick=e=>{if(e.target===d)d.close();};d.onclose=()=>d.remove();document.body.append(d);ownWorkspaceDialog(d);d.showModal();draw();
}
