import {appendOwnerDetails} from './engineering-owner-details.js';
import {createTeeWeldFitReview} from '../../core/engineering/tee-catalogue-fit.js';
import {hostSpanLabel} from './engineering-readable-labels.js';
import {readSupportPlacement} from './support-placement-intent.js';
import {prepareSupportPlacementPreview} from './support-placement-preview.js';
import {segmentFrame} from '../../core/engineering/pipe-attachments.js';
import {createCommand,CommandTypes} from '../../editor/command-types.js';
import {appendEngineeringNetworkEditor} from './engineering-network-editor.js';
import {appendFittingReplacement} from './engineering-fitting-replacement.js';
import {appendRestraintEditor} from './engineering-restraint-editor.js';
import {appendFittingFlip} from './fitting-flip-action.js';
const el=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
function input(label,type='number',value=''){
 const wrap=el('label',label+' '),control=el('input');control.type=type;control.value=String(value??'');control.style.width='100%';wrap.append(control);return {wrap,control};
}
export function appendEngineeringAttachmentEditor(container,component,engine,{onChange=()=>{},isCurrent=()=>true,querySpatial,onPreview,onResult=()=>{},initialIntent=null,includeEquipmentControls=true}={}){
 let running=false;const network=appendEngineeringNetworkEditor(container,component,engine,{onChange,isCurrent:()=>isCurrent()&&!running,querySpatial,onPreview,onResult,initialIntent:initialIntent?.network});
 const routeId=component?.attributes?.ROUTE_ID,id=component?.attributes?.ENGINEERING_ATTACHMENT_ID;
 if(!engine?.executePrepared)return;
 const inline=!id&&component?.type==='SUPPORT',record=inline?engine.getInlineComponents().find(c=>c.id===component.id):engine.getRoutes().find(r=>r.id===routeId)?.engineering?.find(e=>e.id===id);
 if(!record){const details=appendOwnerDetails(container,component,engine,{isCurrent,onChange,onResult,initialIntent,includeEquipmentControls});if(!network&&!details)return;const dispose=()=>{network?.();details?.();};dispose.captureIntent=()=>{const draft=network?.captureIntent?.(),owner=details?.captureIntent?.();return draft||owner?{operation:'attachment',network:draft,...owner}:null;};return dispose;}
 const root=el('div');root.className='panel-section';const openedModel=engine.getState().model;let capturePlacement=null,captureRestraints=null,captureReplacement=null,captureBranch=null;const status=el('div');status.setAttribute('aria-live','polite');const publish=(kind,message)=>{status.textContent=message;onResult({kind,message});};
 const button=(title,fn)=>{const b=el('button',title);b.type='button';b.addEventListener('click',fn);return b;};
 async function run(type,payload){
  if(running||network?.isCommitting?.()){publish('notice','Attachment operation already running');return;}running=true;
  try{if(engine.getState().model!==openedModel||!root.isConnected||!isCurrent())throw Error('Model changed; reopen attachment editor');const model=openedModel,current=()=>root.isConnected&&isCurrent()&&engine.getState().model===model,command=createCommand(type,{routeId,id:id||component.id,...payload},{source:'engineering-attachment-inspector'}),result=inline||type===CommandTypes.EDIT_INLINE_COMPONENT?await engine.executeAsync(command,{isCurrent:current}):await engine.executePrepared([command],{isCurrent:current});
   if(result&&engine.getState().model!==model){const warnings=engine.getState().diagnostics?.networkWarnings||[];publish(warnings.length?'warning':'notice',warnings.join('; ')||'Attachment edit applied');onChange();}else if(root.isConnected)publish('warning','No attachment change applied');
  }catch(e){publish('error',e.message);}finally{running=false;}
 }
 if(record.type==='TEE'&&record.ports?.branch){
  const fit=createTeeWeldFitReview(openedModel)(routeId,record);
  if(fit){const note=el('p',fit.message);note.setAttribute('aria-label','Current tee weld fit');root.append(note);}
  root.append(el('div','Extend tee branch (relative XYZ mm)'));
  const v=['X','Y','Z'].map(k=>input(k,'number',0));v.forEach((f,i)=>{if(initialIntent?.branch)f.control.value=initialIntent.branch[i];root.append(f.wrap);});captureBranch=()=>v.map(f=>f.control.value);
  root.append(button('Connect branch pipe',()=>run(CommandTypes.EXTEND_TEE_BRANCH,{dx:v[0].control.value,dy:v[1].control.value,dz:v[2].control.value})));
 }
 if(!inline&&!record.payload?.assemblyId)captureReplacement=appendFittingReplacement(root,record,run,initialIntent?.replacement);
 appendFittingFlip(root,{engine,model:openedModel,routeId,record,current:()=>!running&&root.isConnected&&isCurrent()&&engine.getState().model===openedModel,
  onPreview,onChange,publish});
 if(record.payload?.assemblyId){root.append(el('div','Catalogue assembly · '+record.payload.assemblyKind),el('p','Select a member and open Component catalogue to replace the whole assembly at its centre or terminal back face.'),button('Remove entire assembly; retain pipe ends',()=>run(CommandTypes.DELETE_PIPE_ATTACHMENT,{heal:false})),button('Remove entire assembly and heal pipe',()=>run(CommandTypes.DELETE_PIPE_ATTACHMENT,{heal:true,removeOnHealFailure:true})));}
 else if(record.ports)root.append(button('Remove fitting and heal straight pipe',()=>run(CommandTypes.DELETE_PIPE_ATTACHMENT,{heal:true,removeOnHealFailure:true})));
 if(record.type==='SUPPORT'&&!record.payload?.assemblyId&&!record.ports){
  const routeSelect=el('select'),spanSelect=el('select'),placement=el('select'),station=input('Explicit support station (mm)');station.control.step='any';station.control.setAttribute('aria-label','Support host station (mm)');
  const choice=(v,t)=>{const o=el('option',t);o.value=v;return o;};
  const label=(text,c)=>{const l=el('label',text+' ');c.style.width='100%';l.append(c);return l;};
  const routes=engine.getRoutes().filter(r=>r.segments.some(s=>['PIPE','LINE'].includes(s.kind||'PIPE')));
  routeSelect.append(choice('','Choose host route'),...routes.map(r=>choice(r.id,r.spec?.pipelineRef?r.spec.pipelineRef+' · '+r.id:r.id)));routeSelect.setAttribute('aria-label','Support host route');spanSelect.setAttribute('aria-label','Support host span');placement.setAttribute('aria-label','Support placement');placement.append(choice('','Choose placement'),choice('KEEP_POSITION','Keep original XYZ (must match station)'),choice('MOVE_TO_STATION','Move explicitly to selected station'),choice('KEEP_OFFSET_POSITION','Keep XYZ with explicit transverse offset'),choice('MOVE_WITH_OFFSET','Move with specified transverse XYZ offset'));
  const offsetFields=['X','Y','Z'].map((axis)=>{const f=input('Support offset '+axis+' (mm)');f.control.step='any';f.control.setAttribute('aria-label','Support offset '+axis+' (mm)');return f;});const offsetBox=el('div');offsetBox.hidden=true;offsetFields.forEach(f=>offsetBox.append(f.wrap));placement.onchange=()=>{offsetBox.hidden=placement.value!=='MOVE_WITH_OFFSET';};
  if(record.anchor?.offsetMm){const d=record.anchor.offsetMm;root.append(el('div','Current offset XYZ (mm): '+[d.x,d.y,d.z].join(', ')));}
  const extent=el('p','Choose a host span to inspect its station range');extent.setAttribute('aria-live','polite');const updateExtent=()=>{const r=routes.find(r=>r.id===routeSelect.value),frame=r&&segmentFrame(r,spanSelect.value);extent.textContent=frame?'Host station range: 0 to '+frame.length+' mm; measured from source start XYZ '+[frame.a.x,frame.a.y,frame.a.z].join(', '):'Choose a host span to inspect its station range';if(frame){station.control.min='0';station.control.max=String(frame.length);}else{station.control.removeAttribute('max');}};const refresh=()=>{const r=routes.find(r=>r.id===routeSelect.value);spanSelect.replaceChildren(choice('','Choose host span'),...(r?.segments||[]).filter(s=>['PIPE','LINE'].includes(s.kind||'PIPE')).map(s=>choice(s.id,hostSpanLabel(r,s))));updateExtent();};routeSelect.onchange=refresh;spanSelect.onchange=updateExtent;refresh();
  const read=()=>readSupportPlacement({routeId:routeSelect.value,segmentId:spanSelect.value,station:station.control.value,placement:placement.value,offsets:offsetFields.map(f=>f.control.value)});
  let previewed=false;const clear=()=>{previewed=false;onPreview?.(openedModel,{routes:[],components:[]},routeId);};for(const control of [routeSelect,spanSelect,station.control,placement,...offsetFields.map(f=>f.control)]){control.addEventListener('input',clear);control.addEventListener('change',clear);}
  const preview=()=>{try{if(engine.getState().model!==openedModel||!root.isConnected||!isCurrent())throw Error('Model changed; reopen attachment editor');const intent=read(),result=prepareSupportPlacementPreview(openedModel,component,inline,intent);const warnings=onPreview?.(openedModel,result,result.routeId)||[];previewed=true;publish('notice',['Support placement preview XYZ '+[result.point.x,result.point.y,result.point.z].join(', ')+' mm — source unchanged',...warnings].join('; '));}catch(e){clear();publish('warning',e.message);}};
  root.append(el('div',inline?'Attach standalone support to pipe':'Change support host or station'),label('Host route',routeSelect),label('Host span',spanSelect),extent,station.wrap,label('Placement',placement),offsetBox,button('Preview support placement',preview),button('Clear support preview',clear),button(inline?'Attach existing support':'Move existing support',()=>{try{const intent=read();clear();return run(CommandTypes.EDIT_INLINE_COMPONENT,{...intent,...(inline?{operation:'attachSupport'}:{operation:'moveHostedSupport',routeId,targetRouteId:intent.routeId})});}catch(e){publish('warning',e.message);}}));
  capturePlacement=()=>({operation:'attachment',placementDraft:{routeId:routeSelect.value,segmentId:spanSelect.value,station:station.control.value,placement:placement.value,offsets:offsetFields.map(f=>f.control.value)},previewed});
  if(initialIntent?.placementDraft){const d=initialIntent.placementDraft;routeSelect.value=d.routeId;refresh();spanSelect.value=d.segmentId;updateExtent();station.control.value=d.station;placement.value=d.placement;offsetBox.hidden=placement.value!=='MOVE_WITH_OFFSET';offsetFields.forEach((f,i)=>f.control.value=d.offsets[i]);if(initialIntent.previewed)queueMicrotask(()=>{if(root.isConnected&&isCurrent())preview();});}
  if(!inline)root.append(button('Detach support; retain XYZ and restraints',()=>run(CommandTypes.EDIT_INLINE_COMPONENT,{operation:'detachSupport'})));
 }
 if(record.type==='SUPPORT')captureRestraints=appendRestraintEditor(root,inline?record.metadata?.restraints||[]:record.restraints||[],inline?null:component.geometry?.pipeAxis,run,{type:inline?CommandTypes.SET_INLINE_SUPPORT_RESTRAINT:CommandTypes.SET_SUPPORT_RESTRAINT,initialIntent:initialIntent?.restraints});
 root.append(status);if(root.children.length>1)container.append(root);
 const dispose=()=>{network?.();root.remove();};dispose.captureIntent=()=>!running&&!network?.isCommitting?.()&&root.isConnected&&isCurrent()&&engine.getState().model===openedModel?{operation:'attachment',...capturePlacement?.(),network:network?.captureIntent?.()||null,restraints:captureRestraints?.()||null,replacement:captureReplacement?.()||null,branch:captureBranch?.()||null}:null;return dispose;
}
