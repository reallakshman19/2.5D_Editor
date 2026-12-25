import {ownWorkspaceDialog} from './workspace-overlay-lifecycle.js';
import {COMMON_PALETTE} from './shared-palette-intents.js';
import {activeSettings} from '../../core/workspaces/index.js';
import {commands,commandsFor,findCommand,shortName,wordHelp} from '../commands/index.js';
import {isShown} from '../commands/page.js';
// Find (Ctrl K): the commands of js/commands/list.js that work in this mode, with their short names, and after them
// every other button that the top bar, the rail and the view menus offer.
const text=b=>(b.getAttribute('aria-label')||b.textContent).replace(/\s+/g,' ').trim(),elements=new Map(COMMON_PALETTE.map(d=>['tool:'+d.id,d.elementId]));
/** The name a command has in this workspace: the line tool of Plant is called Pipe. */
export const commandName=(c,mode)=>activeSettings().tools[mode]?.names[/^tool:(.*)/.exec(c.runs[mode])?.[1]]?.[1]||c.name;
export const commandRow=(c,mode)=>({label:commandName(c,mode),short:shortName(c),words:c.words,from:c.group,also:c.hint,run:()=>commands.run(c,mode)});
/** How well a row fits what was typed: its short name first, then the start of its name, then any part of it. */
export function fit(row,query){
 const q=query.trim().toLowerCase(),label=row.label.toLowerCase(),words=(row.words||[]).map(w=>w.toLowerCase());
 return !q?1:words.includes(q)||label===q||row.id===q?6:label.startsWith(q)?5:words.some(w=>w.startsWith(q))?4:label.includes(q)?3:q.length>2&&((row.from||'')+' '+(row.also||'')).toLowerCase().includes(q)?2:0;
}
export const best=(rows,query)=>rows.map(r=>[fit(r,query),r]).filter(([s])=>s).sort((a,b)=>b[0]-a[0]).map(([,r])=>r);
/** Says so when the typed word belongs to another mode, or can mean two things. */
export function hintFor(query){const mode=commands.mode(),found=mode&&findCommand(query,mode);if(!found||found.command)return null;const p=document.createElement('p');p.textContent=wordHelp(found);return p;}
// Buttons that do the same as a command of the list and are left out.
const SAME={'bar:match':['hifi-tool-matchprop'],'button:hifi-snap-mode':['hifi-btn-snap-toggle'],'button:hifi-btn-fit-main':['hifi-btn-fit-viewbar'],'word:OSNAP':['hifi-btn-snap-toggle'],'word:FIT':['hifi-btn-fit-main','hifi-btn-fit-viewbar']};
function rowsNow(){
 const mode=commands.mode(),own=mode?commandsFor(mode).filter(c=>commands.offered(c,mode)):[],taken=new Set(own.flatMap(c=>[elements.get(c.runs[mode])||/^button:(.*)/.exec(c.runs[mode])?.[1],...(SAME[c.runs[mode]]||[])])),rows=own.map(c=>commandRow(c,mode));
 for(const b of document.querySelectorAll('#hifi-topbar .hifi-menu button,#hifi-left-palette .hifi-rail-content button,#hifi-viewer-toolbar button')){
  const menu=b.closest('.hifi-menu');if(b.hasAttribute('popovertarget')||taken.has(b.id)||!isShown(b))continue;
  const opener=menu&&document.querySelector(`[popovertarget="${menu.id}"]`);if(opener&&getComputedStyle(opener).display==='none')continue;
  rows.push({run:()=>b.click(),label:text(b),from:menu?.getAttribute('aria-label')||(opener?text(opener):''),also:b.title});
 }
 return rows;
}
export function openFind(){
 const rows=rowsNow(),d=document.createElement('dialog'),input=document.createElement('input'),list=document.createElement('div');let shown=[],at=0;
 d.className='hifi-find';d.setAttribute('aria-label','Find a command');input.type='search';input.placeholder='Find a command';input.setAttribute('aria-label','Find a command');list.setAttribute('role','listbox');d.append(input,list);
 const run=row=>{d.close();row?.run();},mark=()=>[...list.querySelectorAll('button')].forEach((e,i)=>{e.setAttribute('aria-selected',String(i===at));if(i===at)e.scrollIntoView({block:'nearest'});});
 function draw(){
  shown=best(rows,input.value);at=0;
  list.replaceChildren(...shown.map(r=>{const b=document.createElement('button'),from=document.createElement('small');b.type='button';b.tabIndex=-1;b.setAttribute('role','option');b.textContent=r.label;if(r.short)b.dataset.short=r.short;b.title=r.also||'';from.textContent=r.from;b.append(from);b.onclick=()=>run(r);return b;}));
  const hint=hintFor(input.value);if(hint)list.append(hint);else if(!shown.length){const p=document.createElement('p');p.textContent='No command with that name in this mode';list.append(p);}mark();
 }
 input.oninput=draw;d.onkeydown=e=>{
  if(e.key==='Enter'){e.preventDefault();run(shown[at]);}
  else if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();at=(at+(e.key==='ArrowDown'?1:shown.length-1))%Math.max(1,shown.length);mark();}
  else if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){e.preventDefault();d.close();}
 };
 d.onclick=e=>{if(e.target===d)d.close();};d.onclose=()=>d.remove();document.body.append(d);ownWorkspaceDialog(d);d.showModal();draw();
}
