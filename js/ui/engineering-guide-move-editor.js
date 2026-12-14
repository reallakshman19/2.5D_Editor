import {openGuideStyleEditor} from './engineering-guide-style-editor.js';
import {openLineGuideEditor} from './engineering-guide-line-editor.js';
import {createCommand,CommandTypes} from '../../editor/command-types.js';
import {uid} from '../../editor/route-engine-utils.js';
import {transformConstructionGuide} from '../../geometry/engineering-guide-transform.js';
const xyz=['x','y','z'],make=(tag,text)=>{const n=document.createElement(tag);if(text)n.textContent=text;return n;};
export function openGuideMoveEditor(host,component,engine,{isCurrent,onChange,onResult,initialIntent,operation='guide-move'}){
 const base=engine.getState().model,guide=base.guides.find(g=>g.id===component.id);if(!guide)throw Error('Select an editable construction guide');
 if(operation==='guide-style')return openGuideStyleEditor(host,component,engine,{isCurrent,onChange,onResult,initialIntent});
 if(!['guide-move','guide-copy','guide-array','guide-rotate','guide-scale','guide-mirror'].includes(operation))return openLineGuideEditor(host,component,engine,{operation,isCurrent,onChange,onResult,initialIntent});
 const kind=operation.slice(6),delta=['move','copy','array'].includes(kind),root=make('section');root.setAttribute('aria-label',kind==='move'?'Move construction guide':kind+' construction guide');root.append(make('h3',kind+' construction guide'));
 let generation=0,busy=false,ids=null;
 const fields={},add=(k,label)=>{const l=make('label',label+' '),i=make('input');i.type='number';i.step='any';i.setAttribute('aria-label',label);i.value=initialIntent?.values?.[k]??initialIntent?.delta?.[k]??'';i.oninput=()=>{generation++;ids=null;};l.append(i);root.append(l);fields[k]=i;};
 for(const k of xyz)add(k,(delta?'Δ':'Pivot ')+k.toUpperCase()+' mm');
 let axis=null;
 if(kind==='rotate'){const label=make('label','Rotation axis ');axis=make('select');axis.setAttribute('aria-label','Guide rotation axis');for(const k of xyz){const o=make('option',k.toUpperCase());o.value=k;axis.append(o);}axis.value=initialIntent?.axis||'z';label.append(axis);root.append(label);}
 if(kind==='rotate'||kind==='mirror')add('angle',kind==='mirror'?'XY mirror line angle degrees':axis.value.toUpperCase()+' rotation degrees');
 if(axis)axis.onchange=()=>{generation++;ids=null;const label=axis.value.toUpperCase()+' rotation degrees';fields.angle.setAttribute('aria-label',label);fields.angle.parentElement.firstChild.textContent=label+' ';};
 if(kind==='scale')add('factor','Uniform scale factor');
 if(kind==='array')add('count','Number of new copies');
 const read=()=>{const values=Object.fromEntries(Object.entries(fields).map(([k,i])=>[k,i.value.trim()?Number(i.value):NaN]));if(!Object.values(values).every(Number.isFinite))throw Error('Enter all required numeric values');const p=Object.fromEntries(xyz.map(k=>[k,values[k]]));const transform={kind,...(delta?{delta:p}:{pivot:p}),...('angle'in values?{angle:values.angle}:{}),...(axis?{axis:Object.fromEntries(xyz.map(k=>[k,Number(k===axis.value)]))}:{}),...('factor'in values?{factor:values.factor}:{}),...('count'in values?{count:values.count}:{})};transformConstructionGuide(guide,transform);const count=kind==='copy'?1:kind==='array'?values.count:0;if(!Number.isInteger(count)||count<0||count>1000||kind==='array'&&!count)throw Error('Enter 1–1000 new copies');if(count)ids??=Array.from({length:count},()=>uid('guide'));return {id:guide.id,transform,...(count?{copyIds:ids}:{})};};
 const apply=make('button',kind==='move'?'Apply guide move':'Apply guide '+kind);apply.type='button';root.append(apply);host.append(root);
 const live=()=>root.isConnected&&isCurrent()&&engine.getState().model===base;
 apply.onclick=async()=>{if(busy||!live())return;busy=true;const g=generation;try{const payload=read(),result=await engine.executeAsync(createCommand(CommandTypes.GUIDE_TRANSFORM,payload,{source:'shared-guide-transform'}),{isCurrent:()=>live()&&g===generation});if(result&&engine.getState().model!==base){onResult({kind:'notice',message:'Construction guide '+kind+' applied'});onChange();}}catch(e){if(live())onResult({kind:'error',message:e.message});}finally{busy=false;}};
 const dispose=()=>{generation++;root.remove();};dispose.captureIntent=()=>live()&&!busy?{operation,...(axis?{axis:axis.value}:{}),values:Object.fromEntries(Object.entries(fields).map(([k,i])=>[k,i.value]))}:null;return dispose;
}
