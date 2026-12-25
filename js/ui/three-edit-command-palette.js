import {commands as page,commandsFor,shortName} from '../commands/index.js';
import {best,commandRow,hintFor} from './find-command.js';
// The command list of 3D Edit: what this view has registered, with the names and short names of the one
// command list, and the commands of that list that work on what is picked. It runs them, and holds nothing itself.
export function attachThreeEditCommandPalette(toolbar,controls,commands){
 const dialog=document.createElement('dialog');dialog.className='three-edit-command-palette';dialog.setAttribute('aria-label','3D Edit commands');
 const search=document.createElement('input');search.type='search';search.placeholder='Find a command';search.setAttribute('aria-label','Find 3D command');const results=document.createElement('div'),close=document.createElement('button');close.type='button';close.textContent='Close commands';close.onclick=()=>dialog.close();dialog.append(search,results,close);toolbar.parentNode.append(dialog);
 const trigger=document.createElement('button');trigger.className='hifi-btn three-edit-command-trigger';trigger.type='button';trigger.textContent='Commands';trigger.setAttribute('aria-haspopup','dialog');toolbar.prepend(trigger);
 const known=commandsFor('edit'),named=new Map(known.map(c=>[c.runs.edit,c]));
 const rows=()=>[...commands.list().map(d=>{const c=named.get('3d:'+d.id);return {label:d.label,short:shortName(c),words:c?.words,id:d.id,from:'',also:d.advisory||c?.hint||d.label,busy:d.running,run:()=>void commands.dispatch(d.id)};}),
  ...known.filter(c=>!c.runs.edit.startsWith('3d:')&&page.offered(c,'edit')).map(c=>commandRow(c,'edit'))];
 // This field is the command line of 3D Edit, so a word of another mode says so and starts nothing.
 let note=null;const refresh=()=>{note=hintFor(search.value);results.replaceChildren(...(note?[note]:[]),...best(rows(),search.value).map(r=>{const b=document.createElement('button');b.type='button';b.textContent=r.label;if(r.short)b.dataset.short=r.short;b.title=r.also;b.setAttribute('aria-busy',String(Boolean(r.busy)));b.onclick=()=>{dialog.close();r.run();};return b;}));};
 let previousFocus=null;const open=(text='')=>{if(dialog.open)return;previousFocus=document.activeElement;search.value=text;refresh();dialog.showModal();search.focus();search.setSelectionRange(text.length,text.length);};
 dialog.addEventListener('close',()=>{if(previousFocus?.isConnected&&previousFocus.getClientRects().length)previousFocus.focus({preventScroll:true});previousFocus=null;});trigger.onclick=()=>open();search.oninput=refresh;
 search.onkeydown=e=>{if(e.key==='ArrowDown'){e.preventDefault();results.querySelector('button:not(:disabled)')?.focus();}if(e.key==='Enter'){e.preventDefault();if(!note)results.querySelector('button:not(:disabled)')?.click();}};
 dialog.addEventListener('keydown',e=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){e.preventDefault();dialog.close();}});
 results.addEventListener('keydown',e=>{const buttons=[...results.querySelectorAll('button:not(:disabled)')],i=buttons.indexOf(document.activeElement);if(i<0)return;if(e.key==='ArrowUp'){e.preventDefault();if(i===0)search.focus();else buttons[i-1].focus();}else if(e.key==='ArrowDown'){e.preventDefault();buttons[Math.min(i+1,buttons.length-1)].focus();}else if(e.key==='Home'||e.key==='End'){e.preventDefault();buttons[e.key==='Home'?0:buttons.length-1]?.focus();}});
 return {open,close:()=>{if(dialog.open)dialog.close();},destroy(){dialog.remove();trigger.remove();}};
}
