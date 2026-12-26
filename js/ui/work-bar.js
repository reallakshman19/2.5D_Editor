import {drawIcons} from './icons.js';
import {placeMenus} from './menus.js';
import {createToolRail} from './tool-rail.js';
import {createWorkspaceSwitch} from './workspace-switch.js';
import {activeSettings} from '../../core/workspaces/index.js';
import {openFind} from './find-command.js';
import {onKey} from '../commands/keys.js';
import {activeWorkspace,ownWorkspaceDialog} from './workspace-overlay-lifecycle.js';
// The top bar: one switch between 2D Draw, Smart 2D Model and 3D Edit, the open document, and the
// menus. 3D Edit works on the drawing or on the model: data-source marks which. What is lit is always read from the open documents, never remembered here.
const MODES={draw:'hifi-mode-draw',model:'hifi-btn-piping',edit:'hifi-tab-three-edit'};
export function createWorkBar({modes,showViewer,cancelTool,openProfile,openSections,room,status,orbit}){
 const byId=id=>document.getElementById(id),shell=byId('hifi-shell'),name=byId('hifi-active-file-pill'),state=byId('hifi-document-state'),inEdit=()=>activeWorkspace()==='threeEdit';
 drawIcons();const menus=placeMenus(document),rail=createToolRail(document.querySelector('#hifi-left-palette .hifi-rail-content'));
 const spaces=createWorkspaceSwitch({modes,status,openSections,changed:()=>refresh()});
 function refresh(){
  const tab=activeWorkspace(),source=modes.current(),mode=tab==='threeEdit'?'edit':tab==='viewer'?source:null;shell.dataset.mode=mode||'debug';
  for(const [id,el] of Object.entries(MODES)){const b=byId(el),on=id===mode;b.classList.toggle('active',on);b.setAttribute('aria-pressed',String(on));b.toggleAttribute('data-source',id===source);}
  const doc=modes.document();name.textContent=doc.name;name.title=doc.renameable?'Rename '+doc.name:doc.name;name.disabled=!doc.renameable;
  name.setAttribute('aria-haspopup',doc.renameable?'dialog':'false');
  state.textContent=doc.dirty?'Unsaved changes':'';state.hidden=!doc.dirty;
  if(mode!=='model')orbit?.set(false);spaces.refresh();if(mode==='draw'||mode==='model')rail.show(activeSettings().tools[mode],mode);
 }
 const on=(id,run)=>byId(id).addEventListener('click',run);
 on('hifi-active-file-pill',()=>{
  const doc=modes.document();
  if(!doc.renameable)return;
  const dialog=document.createElement('dialog'),form=document.createElement('form'),label=document.createElement('label'),input=document.createElement('input');
  const apply=document.createElement('button'),cancel=document.createElement('button'),feedback=document.createElement('p');
  dialog.className='engineering-dialog engineering-dialog--compact';dialog.setAttribute('aria-label','Rename project');
  label.append('Project name',input);input.required=true;input.maxLength=120;input.value=doc.name;
  apply.textContent='Rename';cancel.type='button';cancel.textContent='Cancel';cancel.onclick=()=>dialog.close();
  feedback.setAttribute('aria-live','polite');
  form.append(label,apply,cancel,feedback);dialog.append(form);document.body.append(dialog);
  ownWorkspaceDialog(dialog);dialog.addEventListener('close',()=>dialog.remove(),{once:true});
  form.onsubmit=event=>{event.preventDefault();try{modes.renameModel(input.value);dialog.close();}catch(error){feedback.textContent=error.message;}};
  dialog.showModal();input.select();
 });
 on(MODES.draw,()=>{showViewer();modes.showDrawing();});
 // The model view stays as it was left; only a first visit starts in plan view.
 byId(MODES.model).addEventListener('click',e=>{showViewer();if(modes.isPiping())e.stopImmediatePropagation();},true);
 byId('hifi-topbar').addEventListener('click',e=>{if(e.target.closest('[data-viewer]'))showViewer();},true);
 // At the very start nothing is open yet: the first drawing tool or drawing command opens a blank
 // drawing, because 2D Draw is what is lit. Otherwise the line would become a pipe.
 const startDrawing=()=>{if(shell.dataset.mode==='draw'&&!modes.hasDrawing())modes.showDrawing();};
 byId('hifi-left-palette').addEventListener('click',e=>{if(e.target.closest('[data-hifi-tool]'))startDrawing();},true);
 on('hifi-tool-select',cancelTool);on('hifi-tool-profile',openProfile);for(const [id,run] of Object.entries(room))on('hifi-tool-'+id,run);on('hifi-btn-new-model',()=>modes.newModel());on('hifi-btn-save',()=>modes.save());on('hifi-btn-save-as',()=>modes.save({as:true}));
 for(const [id,label] of [['hifi-btn-undo','Undo'],['hifi-btn-redo','Redo']])byId(id).addEventListener('click',e=>{if(!inEdit())return;e.stopImmediatePropagation();[...document.querySelectorAll('.three-edit-toolbar button')].find(b=>b.textContent===label)?.click();},true);
 const find=()=>inEdit()?document.querySelector('.three-edit-command-trigger').click():openFind();on('hifi-btn-find',find);
 const keys=e=>{
  if(!(e.ctrlKey||e.metaKey)||e.altKey||document.querySelector('dialog:modal'))return;const key=e.key.toLowerCase();
  if(key==='s'){e.preventDefault();e.stopPropagation();void modes.save({as:e.shiftKey});}
  else if(key==='k'){e.preventDefault();e.stopPropagation();find();}
 };
 const offKeys=onKey(keys),release=modes.subscribe(refresh);refresh();
 return {refresh,startDrawing,syncTools:rail.sync,destroy(){offKeys();release();spaces.destroy();menus.destroy();}};
}
