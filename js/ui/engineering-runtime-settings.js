import {ownWorkspaceDialog} from './workspace-overlay-lifecycle.js';
import {RUNTIME_SETTINGS} from '../../core/engineering/runtime-settings.js';
// Modeless application settings; changes apply to future work without restarting an active transaction.
export function attachRuntimeSettings(anchor,settings,status){
 const button=document.createElement('button');button.className='hifi-btn';button.type='button';button.textContent='Runtime settings';button.title='Configure engineering worker execution';anchor.insertAdjacentElement('afterend',button);
 const geometry=document.createElement('a');geometry.className='hifi-btn';geometry.href='./geometry-assembly.html';geometry.target='_blank';geometry.rel='noopener';geometry.textContent='Native geometry exchange';button.insertAdjacentElement('afterend',geometry);
 let dialog=null;
 button.onclick=()=>{
  if(dialog?.open){dialog.focus();return;}
  const d=dialog=document.createElement('dialog'),title=document.createElement('h3'),form=document.createElement('form');d.className='engineering-dialog engineering-dialog--form';title.textContent='Engineering runtime settings';d.append(title,form);
  const fields=new Map();
  for(const [key,def] of Object.entries(RUNTIME_SETTINGS)){
   const label=document.createElement('label'),input=document.createElement('input');label.textContent=def.label+' ';label.className='engineering-form-field';input.type='number';input.min=def.min;input.max=def.max;input.step='1';input.required=true;input.value=settings.get()[key];label.append(input);form.append(label);fields.set(key,input);
  }
  const apply=document.createElement('button'),reset=document.createElement('button'),close=document.createElement('button');apply.type='submit';apply.textContent='Apply';reset.type=close.type='button';reset.textContent='Restore defaults';close.textContent='Close';form.append(apply,reset,close);
  form.onsubmit=e=>{e.preventDefault();settings.update(Object.fromEntries([...fields].map(([k,i])=>[k,i.valueAsNumber])));status?.('Runtime settings applied to subsequent work','ok');};
  reset.onclick=()=>{for(const [key,input] of fields)input.value=RUNTIME_SETTINGS[key].initial;};
  close.onclick=()=>d.close();const retire=()=>{if(dialog===d)dialog=null;if(d.open)d.close();d.remove();};d.addEventListener('close',retire,{once:true});ownWorkspaceDialog(d,retire);document.body.append(d);d.show();
 };
 return ()=>{dialog?.remove();button.remove();geometry.remove();};
}
