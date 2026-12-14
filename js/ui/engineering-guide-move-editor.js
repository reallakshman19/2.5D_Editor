import {createCommand,CommandTypes} from '../../editor/command-types.js';
export function openGuideMoveEditor(host,component,engine,{isCurrent,onChange,onResult,initialIntent}){
 const base=engine.getState().model,guide=base.guides.find(g=>g.id===component.id);if(!guide)throw Error('Select an editable construction guide');
 const root=document.createElement('section');root.setAttribute('aria-label','Move construction guide');
 const title=document.createElement('h3');title.textContent='Move construction guide';root.append(title);
 let generation=0,busy=false;
 const fields=Object.fromEntries(['x','y','z'].map(k=>{const label=document.createElement('label'),input=document.createElement('input');label.textContent='Δ'+k.toUpperCase()+' mm ';input.type='number';input.step='any';input.value=initialIntent?.delta?.[k]??'';input.oninput=()=>generation++;label.append(input);root.append(label);return [k,input];}));
 const apply=document.createElement('button');apply.type='button';apply.textContent='Apply guide move';root.append(apply);host.append(root);
 const live=()=>root.isConnected&&isCurrent()&&engine.getState().model===base;
 apply.onclick=async()=>{if(busy||!live())return;const d=Object.fromEntries(Object.entries(fields).map(([k,i])=>['d'+k,i.value.trim()?Number(i.value):NaN]));if(!Object.values(d).every(Number.isFinite)||!Math.hypot(...Object.values(d))){onResult({kind:'warning',message:'Enter finite XYZ and nonzero displacement'});return;}
  busy=true;const g=generation;try{const result=await engine.executeAsync(createCommand(CommandTypes.GUIDE_MOVE,{id:guide.id,...d},{source:'shared-guide-move'}),{isCurrent:()=>live()&&g===generation});if(result&&engine.getState().model!==base){onResult({kind:'notice',message:'Construction guide moved'});onChange();}}catch(e){if(live())onResult({kind:'error',message:e.message});}finally{busy=false;}};
 const dispose=()=>{generation++;root.remove();};dispose.captureIntent=()=>live()&&!busy?{operation:'guide-move',delta:Object.fromEntries(Object.entries(fields).map(([k,i])=>[k,i.value]))}:null;return dispose;
}
