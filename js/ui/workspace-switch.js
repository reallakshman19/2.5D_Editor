import {WORKSPACES,DEFAULT_WORKSPACE,activeSettings,hidingRules,useWorkspace,workspaceEntry} from '../../core/workspaces/index.js';
// The workspace menu in the top bar. The open project says which workspace is in use; here its
// settings are put on the page: names, hidden entries and, through changed(), the tool rail.
const KEY='editor.workspace',remembered=()=>{try{return localStorage.getItem(KEY);}catch{return null;}},remember=id=>{try{localStorage.setItem(KEY,id);}catch{/* private window */}};
export function createWorkspaceSwitch({modes,changed,status,openSections}){
 const button=document.getElementById('hifi-workspace-button'),menu=document.getElementById('hifi-menu-workspace'),shell=document.getElementById('hifi-shell'),rules=document.createElement('style'),original=new Map();
 let wanted=null;document.head.append(rules);
 const rows=WORKSPACES.map(w=>{const b=document.createElement('button'),about=document.createElement('small');b.type='button';b.className='hifi-btn';b.dataset.workspace=w.id;b.append(w.label,about);about.textContent=w.about;b.onclick=()=>choose(w.id);return b;});menu.append(...rows);
 function choose(id){remember(id);if(id!==shown())modes.setWorkspace(id);}
 const shown=()=>workspaceEntry(modes.workspace()).id;
 function apply(settings){
  shell.dataset.workspace=settings.id;rules.textContent=hidingRules(settings);button.querySelector('b').textContent=workspaceEntry(settings.id).label;
  for(const b of rows){const on=b.dataset.workspace===settings.id;b.classList.toggle('active',on);b.setAttribute('aria-pressed',String(on));}
  for(const [id,name] of original){const b=document.getElementById(id);if(b)b.textContent=name;}original.clear();
  for(const [id,name] of Object.entries(settings.names)){const b=document.getElementById(id);if(b){original.set(id,b.textContent);b.textContent=name;}}
 }
 /** Follows the open project. The settings of a workspace are fetched the first time it is used. */
 function refresh(){
  const id=shown();if(shell.dataset.workspace===id||wanted===id)return;const ready=useWorkspace(id);
  if(typeof ready?.then!=='function'){wanted=null;apply(ready);return;}
  wanted=id;ready.then(()=>{if(wanted===id){wanted=null;refresh();changed();}},e=>{if(wanted!==id)return;wanted=null;status('The '+workspaceEntry(id).label+' workspace could not be loaded: '+e.message,'error');if(id!==DEFAULT_WORKSPACE)modes.setWorkspace(shell.dataset.workspace||DEFAULT_WORKSPACE);});
 }
 apply(activeSettings());
 // The catalogue button opens what the workspace builds with.
 const catalogue=e=>{if(activeSettings().catalogue!=='sections')return;e.stopImmediatePropagation();openSections();},library=document.getElementById('hifi-btn-masterdb');library.addEventListener('click',catalogue,true);
 // An empty start opens in the workspace chosen last; a project always opens in its own.
 const last=remembered();if(last&&modes.isEmpty()&&last!==shown())modes.setWorkspace(workspaceEntry(last).id);
 return {refresh,destroy(){library.removeEventListener('click',catalogue,true);rules.remove();menu.replaceChildren();}};
}
