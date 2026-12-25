// The Export steel button. The dialog and the two file writers behind it are loaded when it is first used.
import {el} from './steel-fields.js';
export function addSteelExport(after,{getModel,getSelectedId,download,status}){
 const button=el('button','Export steel');button.type='button';button.className='hifi-btn';button.id='hifi-btn-export-steel';button.title='Steel members as IFC, or as a SteelSections analysis model';after.insertAdjacentElement('afterend',button);
 let close=null,removed=false;
 button.onclick=async()=>{
  try{const {openSteelExport}=await import('../popups/index.js');if(removed)return;close?.();close=openSteelExport({getModel,getSelectedId,download,status});}
  catch(e){if(!removed)status('Export steel could not be opened: '+e.message,'error');}
 };
 return ()=>{removed=true;close?.();button.remove();};
}
