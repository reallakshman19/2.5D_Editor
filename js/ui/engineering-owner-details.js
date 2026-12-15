import {engineeringEditCapabilities} from '../../editor/engineering-edit-capabilities.js';
import {appendEquipmentEditor} from './designer-equipment-editor.js';
import {createCommand,CommandTypes} from '../../editor/command-types.js';
const el=(tag,text)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;return e;};
export function appendOwnerDetails(host,component,engine,{isCurrent,onChange,onResult=()=>{},initialIntent=null,onCatalogue,includeEquipmentControls=true}={}){
 const base=engine.getState().model,cap=engineeringEditCapabilities(base,component);if(!cap.owner)return null;
 const root=el('section');root.setAttribute('aria-label','Source geometry and ownership');root.append(el('h3','Source geometry and ownership'),el('p',cap.reason));
 const g=component.geometry||{};for(const k of ['origin','ep1','ep2','cp','bp'])if(g[k]&&['x','y','z'].every(a=>Number.isFinite(g[k][a])))root.append(el('p',k+' WCS mm: '+['x','y','z'].map(a=>g[k][a]).join(', ')));
 for(const k of ['odMm','wallThicknessMm','bore','length','bodyLengthMm'])if(Number.isFinite(g[k]))root.append(el('p',k+' : '+g[k]+' mm (source)'));
 if(onCatalogue&&['span','attachment'].includes(cap.owner.kind)){const action=el('button',cap.owner.kind==='span'?'Choose source pipe specification':'Choose compatible catalogue replacement');action.type='button';action.onclick=()=>{if(live())onCatalogue(component);};root.append(action);}
 const live=()=>root.isConnected&&isCurrent()&&engine.getState().model===base;
 let busy=false,fields=null;
 if(cap.equipment){if(includeEquipmentControls){appendEquipmentEditor(root,component,engine,{isCurrent:live,onChange,onStatus:message=>onResult({kind:'notice',message})});const detail=root.querySelector('details');if(detail)detail.open=true;}}
 else if(cap.placement&&component.type!=='GUIDE'){
  root.append(el('p','Explicit standalone displacement (no new host or strict port connection)'));fields=['x','y','z'].map((k,i)=>{const label=el('label','Δ'+k.toUpperCase()+' mm '),input=el('input');input.type='number';input.step='any';input.value=initialIntent?.delta?.[i]??'';label.append(input);root.append(label);return input;});
  const apply=el('button','Apply standalone placement');apply.type='button';root.append(apply);apply.onclick=async()=>{if(!live()||busy)return;const values=fields.map(n=>n.value.trim()===''?NaN:Number(n.value));if(!values.every(Number.isFinite)){onResult({kind:'warning',message:'Enter all three finite displacements'});return;}busy=true;try{const [x,y,z]=values;const result=await engine.executeAsync(createCommand(CommandTypes.EDIT_INLINE_COMPONENT,{id:component.id,operation:'translate',delta:{x,y,z}},{source:'owner-details-placement'}),{isCurrent:live});if(result&&engine.getState().model!==base){const warnings=engine.getState().diagnostics?.networkWarnings||[];onResult({kind:warnings.length?'warning':'notice',message:warnings.join('; ')||'Standalone placement applied'});onChange?.();}}catch(e){onResult({kind:'warning',message:e.message});}finally{busy=false;}};
 }
 host.append(root);const close=()=>root.remove();close.captureIntent=()=>live()&&!busy?{delta:fields?.map(n=>n.value)}:null;return close;
}
