import {createPreviewIntent} from '../../editor/shared-preview-intent.js';
import {isVisualRouteCorner,NO_ELBOW_TO_DELETE} from '../../core/engineering/visual-route-corner.js';
import {resolveEngineeringEditOwner} from '../../editor/engineering-edit-owner.js';
import {uid} from '../../editor/route-engine-utils.js';
import {createCommand,CommandTypes} from '../../editor/command-types.js';
const el=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
export function openThreeEditScopeEditor(host,component,engine,operation,{isCurrent,onPreview,onClear,onChange,onResult,onCancel,initialIntent=null}){
 const model=engine.getState().model,a=component.attributes||{};
 const owner=resolveEngineeringEditOwner(model,component),{route,attachment,inline,guide}=owner||{};
 const context=owner?.kind==='span'?owner:null;
 if(operation==='copy'&&!context)throw Error('Select a source-backed pipe span to copy its connected network.');
 if(operation==='delete'&&!context&&!attachment&&!inline&&!guide)throw Error(isVisualRouteCorner(component)?NO_ELBOW_TO_DELETE:'Selected geometry has no editable deletion owner.');
 const root=el('section'),status=el('p'),scope=el('p');root.className='panel-section';root.setAttribute('role','region');root.setAttribute('aria-label',operation==='copy'?'Copy connected network':'Delete engineering scope');status.setAttribute('role','status');
 root.append(el('h3',operation==='copy'?'Copy connected network':'Delete engineering scope'),scope);
 scope.textContent=component.type+' · '+(a['SOURCE-ID']||component.id)+(context?' · '+context.route.id+'/'+context.segment.id:'');
 const live=()=>root.isConnected&&isCurrent()&&engine.getState().model===model;
 const preparation=createPreviewIntent();let generation=0,busy=false,copyIdentity=initialIntent?.copyId||null,captureFields=()=>({}),previewButton=null;
 const button=(label,fn)=>{const b=el('button',label);b.type='button';b.onclick=fn;root.append(b);return b;};
 const invalidate=()=>{generation++;preparation.invalidate();onClear();};
 const report=(kind,message)=>{status.textContent=message;onResult?.({kind,message});};
 const run=async(fn,apply=false)=>{if(busy){report('notice','Operation already running');return;}if(!live()){report('error','Selection or model changed; reopen command');return;}busy=true;if(apply)preparation.beginApply();try{await fn();}catch(e){if(live())report('error',e.message);}finally{if(apply)preparation.finishApply(engine.getState().model!==model);busy=false;}};
 if(operation==='copy'){
  root.append(el('p','Copies the connected network with new engineering identities and internal connections. Enter explicit displacement in mm.'));
  const fields=Object.fromEntries(['x','y','z'].map(k=>{const l=el('label','Δ'+k.toUpperCase()+' (mm) '),i=el('input');i.type='number';i.step='any';i.setAttribute('aria-label','Copy delta '+k.toUpperCase()+' mm');l.append(i);root.append(l);i.oninput=()=>{copyIdentity=null;invalidate();};return [k,i];}));
  const command=()=>{const values=Object.fromEntries(Object.entries(fields).map(([k,i])=>[k,i.value.trim()?Number(i.value):NaN]));if(!Object.values(values).every(Number.isFinite)||!Math.hypot(...Object.values(values)))throw Error('Enter finite XYZ and nonzero displacement');return {type:'copyNetwork',copyId:copyIdentity??=uid('copy'),routeId:context.route.id,dx:values.x,dy:values.y,dz:values.z};};
  captureFields=()=>({delta:Object.fromEntries(Object.entries(fields).map(([k,i])=>[k,i.value]))});if(initialIntent?.delta)for(const k of Object.keys(fields))fields[k].value=initialIntent.delta[k];
  previewButton=button('Preview copy',()=>run(async()=>{invalidate();const g=generation,c=command(),ticket=preparation.begin(c);let r;try{r=await engine.previewNetwork(c);}catch(e){preparation.fail(ticket);throw e;}if(!live()||g!==generation||!preparation.complete(ticket))return;onPreview(model,r,context.route.id);report(r.warnings?.length?'warning':'notice',['Copy preview: '+r.routes.length+' route(s)',...(r.warnings||[])].join('; '));}));
  button('Apply copy',()=>run(async()=>{const c=preparation.read()||command(),g=generation,r=await engine.executeNetwork(c,{isCurrent:()=>live()&&g===generation});if(!r||engine.getState().model===model){report('warning','Copy not applied; inspect current selection and model');return;}report(r.warnings?.length?'warning':'notice',['Copied connected network',...(r.warnings||[])].join('; '));onChange();},true));
 }else{
  const payload=context?{routeId:context.route.id,segmentId:context.segment.id}:attachment?{routeId:route.id,id:attachment.id,heal:false}:{id:(inline||guide).id};
  const type=context?CommandTypes.ROUTE_DELETE:attachment?CommandTypes.DELETE_PIPE_ATTACHMENT:guide?CommandTypes.GUIDE_DELETE:CommandTypes.DELETE_COMPONENT;
  const deleteCommand=context?{type:'deletePipeScope',...payload}:inline&&!attachment?{type:'deleteInlineOwner',ownerId:inline.id,disposition:'retain-open-ends'}:null;
  const hosted=context?(context.route.engineering||[]).filter(e=>e.type==='SUPPORT'&&!e.ports&&e.anchor?.segmentId===context.segment.id).length:0;
  if(hosted){deleteCommand.removeHostedSupports=true;const box=el('input');box.type='checkbox';box.checked=true;box.dataset.action='delete-hosted-supports';box.onchange=()=>{deleteCommand.removeHostedSupports=box.checked;invalidate();};const l=el('label',' Also delete the '+hosted+' support(s) on this span (otherwise they stay with no host pipe)');l.prepend(box);root.append(l);}
  if(deleteCommand)previewButton=button('Preview deletion',()=>run(async()=>{invalidate();const g=generation,ticket=preparation.begin(deleteCommand);let r;try{r=await engine.previewNetwork(deleteCommand);}catch(e){preparation.fail(ticket);throw e;}if(!live()||g!==generation||!preparation.complete(ticket))return;onPreview(model,r,context?.route.id);report(r.warnings?.length?'warning':'notice',['Deletion preview: selected owner highlighted for removal',...(r.warnings||[])].join('; '));}));
  root.append(el('p',context?'Remove selected span only; detach obsolete port references, retain surviving fittings and support positions. Undo restores the whole transaction.':attachment?'Remove selected fitting/assembly without stretching the adjacent pipes.':guide?'Remove the selected construction guide only.':'Remove selected inline occurrence; retain adjacent terminals and branch geometry at their current XYZ. No automatic reconnection.'));
  button('Apply deletion',()=>run(async()=>{const g=generation,c=createCommand(type,payload,{source:'3d-edit-scope'});const r=deleteCommand?await engine.executeNetwork(preparation.read()||deleteCommand,{isCurrent:()=>live()&&g===generation}):await engine.executeAsync(c,{isCurrent:()=>live()&&g===generation});if(!r||engine.getState().model===model){report('warning','Deletion not applied');return;}const warnings=engine.getState().diagnostics?.networkWarnings||[];report(warnings.length?'warning':'notice',['Deletion applied',...warnings].join('; '));onChange();},true));
 }
 const cancelDraft=()=>{invalidate();root.remove();onCancel?.();};button('Cancel',cancelDraft);root.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();cancelDraft();}});root.append(status);host.append(root);
 const dispose=()=>{invalidate();root.remove();};dispose.captureIntent=()=>!live()||preparation.committing?null:{operation,...captureFields(),copyId:copyIdentity,previewed:preparation.capture().previewed};if(initialIntent?.previewed&&previewButton)queueMicrotask(()=>{if(live())previewButton.click();});return dispose;
}
