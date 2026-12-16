import {listNamedBlockDefinitions,resolveBlockDefinition} from '../../../formats/dxf/model/block-registry.js';
// Explicit selection only; the captured session/document prevents a stale dialog
// from inserting into another drawing. No model mutation until placement.
export function openCadBlockChooser(coordinator,opts={}) {
 const session=coordinator.session,source=session?.document,blocks=listNamedBlockDefinitions(source),revision=source?.revision;
 const status=(s)=>coordinator._ctx?.setViewerStatus?.(s,'idle');
 if(!blocks.length){status('BLOCK: No named definitions. Right-click a selection to Create Block.');return false;}
 const host=coordinator._ctx?.container;
 if(!host?.ownerDocument){status('BLOCK: Choose a named definition with INSERT <name>.');return false;}
 const doc=host.ownerDocument,dialog=doc.createElement('dialog'),form=doc.createElement('form');
 dialog.className='cad-block-chooser';
 dialog.setAttribute('aria-label','Insert named block');
 Object.assign(dialog.style,{maxWidth:'min(90vw, 400px)',padding:'16px',border:'1px solid #64748b',borderRadius:'8px',background:'var(--bg-1, #141720)',color:'var(--text-primary, #e8eaf0)'});
 form.method='dialog';Object.assign(form.style,{display:'grid',gap:'12px'});
 const label=doc.createElement('label');label.textContent='Block definition';
 const select=doc.createElement('select');select.required=true;select.setAttribute('aria-label','Block definition');
 const placeholder=doc.createElement('option');placeholder.value='';placeholder.textContent='Select a block';placeholder.disabled=true;placeholder.selected=true;select.append(placeholder);
 for(const block of blocks){const option=doc.createElement('option');option.value=block.name;option.textContent=block.name;select.append(option);}
 label.append(select);
 const actions=doc.createElement('div');Object.assign(actions.style,{display:'flex',gap:'8px',justifyContent:'flex-end'});
 const cancel=doc.createElement('button');cancel.type='button';cancel.textContent='Cancel';
 const apply=doc.createElement('button');apply.type='submit';apply.textContent='Place block';apply.disabled=true;
 actions.append(cancel,apply);form.append(label,actions);dialog.append(form);doc.body.append(dialog);
 const dispose=()=>{if(coordinator._closeBlockChooser===dispose)coordinator._closeBlockChooser=null;dialog.remove();};
 coordinator._closeBlockChooser=dispose;
 cancel.addEventListener('click',dispose);dialog.addEventListener('cancel',dispose);
 select.addEventListener('change',()=>{apply.disabled=!select.value;});
 form.addEventListener('submit',event=>{
  event.preventDefault();const name=select.value;
  if(coordinator.session!==session||session.document!==source||source.revision!==revision||!resolveBlockDefinition(source,name)){dispose();status('BLOCK: Drawing or definition changed; select again.');return;}
  dispose();coordinator.activateBlockInsertTool(name,opts);
 });
 dialog.showModal();select.focus();return true;
}
