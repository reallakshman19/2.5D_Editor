import {ownWorkspaceDialog} from './workspace-overlay-lifecycle.js';
import {saveDrawing} from '../tabs/save-work.js';
import {drawingName,resumeDrawing} from '../tabs/drawing-park.js';
// One question before unsaved work is closed: Save, Don't save or Cancel.
// Resolves true when the caller may go on. A failed save keeps the work open.
/** The same question for the open DXF drawing. A DWG is saved as a DXF copy. */
export const mayCloseDrawing=(coordinator)=>mayCloseWork({name:drawingName(coordinator),saveLabel:(coordinator.session.dwgBinding||coordinator.parked?.kept.dwgBinding)?'Save DXF copy':'Save',
 save:async()=>{if(!coordinator.hasDocument())resumeDrawing(coordinator);if(!coordinator.session.dwgBinding)return saveDrawing(coordinator,(text,tone)=>coordinator._ctx.setViewerStatus(text,tone));const out=await coordinator.submitSaveDxf();return Boolean(out)&&out.delivery!=='download-failed';}});
export async function mayCloseWork({name,save,saveLabel='Save'}){
 const answer=await new Promise(resolve=>{
  const dialog=document.createElement('dialog'),title=document.createElement('h3'),text=document.createElement('p'),row=document.createElement('div');
  dialog.className='engineering-dialog engineering-dialog--compact unsaved-work-dialog';dialog.setAttribute('aria-label','Unsaved changes');
  title.textContent='Save changes?';text.textContent=name+' has changes that are not saved to a file.';row.className='unsaved-work-actions';
  for(const [value,label] of [['save',saveLabel],['discard',"Don't save"],['cancel','Cancel']]){const b=document.createElement('button');b.type='button';b.textContent=label;b.dataset.answer=value;b.onclick=()=>dialog.close(value);row.append(b);}
  dialog.append(title,text,row);document.body.append(dialog);ownWorkspaceDialog(dialog);
  dialog.addEventListener('close',()=>{const v=dialog.returnValue;dialog.remove();resolve(v||'cancel');},{once:true});
  dialog.showModal();row.firstElementChild.focus();
 });
 if(answer==='save')return Boolean(await save());
 return answer==='discard';
}
