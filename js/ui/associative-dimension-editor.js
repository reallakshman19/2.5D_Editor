import {ASSOCIATIVE_DIMENSION,DIMENSION_MODES,DIMENSION_PLANES,dimensionDatumChoices,dimensionResolver,projectDimensionGuides} from '../../core/engineering/associative-dimension.js';
import {routeRecords} from '../../core/engineering/network-record-index.js';
import {routeDependencies,routeSegment} from '../../core/engineering/route-dependencies.js';
import {physicalAttachmentPorts} from '../../core/engineering/route-attachment-ports.js';
import {createCommand,CommandTypes} from '../../editor/command-types.js';
import {uid} from '../../editor/route-engine-utils.js';
import {cadPointerNdc} from '../renderer/cad-entity-pick.js';
import {branchPointerRegion} from '../renderer/engineering-port-pick.js';
import {buildGuidePresentation} from '../../domains/piping/guide-renderer.js';

const el=(tag,text)=>{const node=document.createElement(tag);if(text!==undefined)node.textContent=text;return node;};
const makeButton=(text,action)=>{const node=el('button',text);node.type='button';node.onclick=action;return node;};
const xyz=['x','y','z'];
function matchRefs(model,component,nearby=[]){
 const refs=[],routes=routeRecords(model.routes),a=component?.attributes||{};
 function pipe(routeId,segmentId){
  const r=routes.get(routeId),s=r&&routeSegment(r,segmentId);
  if(s&&(!s.kind||s.kind==='PIPE'))for(const ownerId of [s.from,s.to])refs.push({kind:'ROUTE_NODE',routeId,ownerId});
 }
 if(a.ROUTE_ID&&a.SEGMENT_ID)pipe(a.ROUTE_ID,a.SEGMENT_ID);
 if(a.ROUTE_ID&&a.ENGINEERING_ATTACHMENT_ID){
  const r=routes.get(a.ROUTE_ID),id=a.ENGINEERING_ATTACHMENT_ID,index=r&&routeDependencies(r),record=r?.engineering?.[index.attachments.get(id)];
  if(record)for(const {role} of physicalAttachmentPorts(record))refs.push({kind:'FITTING_PORT',routeId:r.id,ownerId:id,role});
 }
 const source=component?.metadata?.source;
 if(source?.routeId&&source.nodeId&&component.type==='ELBOW')refs.push({kind:'ROUTE_NODE',routeId:source.routeId,ownerId:source.nodeId});
 if(component?.id)refs.push(...dimensionDatumChoices(model,component.id).map(row=>row.ref));
 for(const hit of nearby)pipe(hit.routeId,hit.segmentId);
 const resolve=dimensionResolver(model),distinct=new Map(refs.map(ref=>[JSON.stringify(ref),ref]));
 return [...distinct.values()].map(ref=>({ref,...resolve.read(ref)})).filter(row=>row.point);
}

export function openAssociativeDimension(host,engine,{isCurrent,onChange,onResult,initialIntent,renderer,stage,querySpatial,
 selected,guideId,openStatic}){
 const base=engine.getState().model,old=(base.guides||[]).find(g=>g.id===guideId);
 const defaults=initialIntent?.association||old?.association||{};
 const refs=[...(defaults.refs||[null,null])],root=el('section'),summary=el('p'),status=el('p'),choicesHost=el('div');
 root.className='associative-dimension-editor';root.setAttribute('aria-label','Associative dimension');status.setAttribute('role','status');
 root.append(el('h3',old?'Edit associative dimension':'Associative dimension'));
 const controls=el('div');controls.className='dimension-edit-fields';root.append(controls);
 const live=()=>root.isConnected&&isCurrent()&&engine.getState().model===base;
 const id=old?.id||uid('dimension'),resolve=dimensionResolver(base);
 let candidateIndex=null,ready=null,picking=null,busy=false,generation=0,previewGuide=null;
 const canvas=renderer?._renderer?.domElement;
 const field=(label,control,value)=>{
  const wrapper=el('label',label);control.setAttribute('aria-label',label);control.value=String(value);wrapper.append(control);controls.append(wrapper);return control;
 };
 const choice=(label,items,value)=>{
  const select=el('select');select.append(...items.map(([key,text])=>new Option(text,key)));return field(label,select,value);
 };
 const mode=choice('Dimension measurement',DIMENSION_MODES.map(key=>[key,key==='LINEAR'?'Projected linear distance':'Elevation difference']),defaults.mode||'LINEAR');
 const plane=choice('Dimension plane',DIMENSION_PLANES.map(key=>[key,key]),defaults.plane||'XY');
 const unit=choice('Dimension units',[['mm','mm'],['m','m']],defaults.unit||'mm');
 const numeric=(label,v)=>{const input=el('input');input.type='number';input.step='any';return field(label,input,v);};
 const offset=numeric('Dimension offset (mm)',defaults.offsetMm??200),labelOffset=numeric('Dimension label shift (mm)',defaults.labelOffsetMm??0),
  height=numeric('Dimension text height (mm)',defaults.heightMm??80);
 const labels=['A','B'],refLabels=[];
 for(const [i,label] of labels.entries()){
  const row=el('div'),state=el('p');refLabels.push(state);
  row.className='dimension-edit-reference';
  row.append(state,makeButton('Pick reference '+label+' in canvas',()=>{
   if(!canvas||!live())return;
   invalidate();picking=i;syncPick();candidateIndex=null;choicesHost.replaceChildren();
   status.textContent='Pick a pipe, fitting or equipment item for reference '+label+' in the canvas.';
  }),makeButton('Use selected part for '+label,()=>showChoices(i,matchRefs(base,selected))),
  makeButton('Use project origin for '+label,()=>set(i,{kind:'PROJECT_ORIGIN'})));
  root.append(row);
 }
 const preview=makeButton('Preview associative dimension',async()=>{
  if(!live()||busy)return;
  busy=true;invalidate();const ticket=generation;
  try{
   const association={mode:mode.value,plane:plane.value,unit:unit.value,offsetMm:Number(offset.value),
    labelOffsetMm:Number(labelOffset.value),heightMm:Number(height.value),refs:refs.slice()};
   const command=createCommand(CommandTypes.GUIDE_ASSOCIATE,{id,association,replace:Boolean(old)},{source:'associative-dimension'});
   const out=await engine.previewAuxiliary(command);
   if(!live()||ticket!==generation)return;
   const g=projectDimensionGuides(out.model.routes,out.model.components,out.model.guides).find(record=>record.id===id);
   if(renderer){
    previewGuide=buildGuidePresentation({id,type:'GUIDE',geometry:g},0x24cdda);
    previewGuide?.traverse(node=>{if(node.material){node.material.depthTest=false;node.renderOrder=999;}});
    renderer.addOverlayGroup(previewGuide,{quiet:true});
   }
   status.textContent=g.annotation.text+' · '+g.association.plane+' · ready to apply';
   ready=command;apply.disabled=false;
  }catch(error){if(live()&&ticket===generation)status.textContent=error.message;}
  finally{busy=false;}
 });
 const apply=makeButton('Apply associative dimension',async()=>{
  if(!live()||busy||!ready)return;
  const command=ready,ticket=generation;busy=true;apply.disabled=true;
  try{
   const done=await engine.executeAsync(command,{isCurrent:()=>live()&&ticket===generation&&command===ready});
   if(done&&engine.getState().model!==base){onResult({kind:'notice',message:'Associative dimension applied'});onChange();}
  }catch(error){if(live())status.textContent=error.message;}
  finally{busy=false;}
 });
 const actions=el('div');actions.className='dimension-edit-actions';
 actions.append(preview,apply);
 if(openStatic)actions.append(makeButton('Static drawing annotation',openStatic));
 choicesHost.className='dimension-edit-candidates';
 const cancelPick=makeButton('Cancel reference pick',()=>{
  picking=null;syncPick();status.textContent='Reference pick canceled.';
 });
 root.append(choicesHost,summary,status,cancelPick,actions);
 function syncPick(){
  const active=picking!==null;
  for(const node of [controls,...root.querySelectorAll('.dimension-edit-reference'),choicesHost,actions])node.hidden=active;
  cancelPick.hidden=!active;
 }
 function invalidate(){
  generation++;ready=null;apply.disabled=true;status.textContent='';
  if(previewGuide){
   renderer.removeOverlayGroup(previewGuide);
   previewGuide.traverse(node=>{node.geometry?.dispose();node.material?.dispose();});previewGuide=null;
  }
 }
 function updateLabels(){
  for(const [i,label] of refLabels.entries()){
   const row=refs[i]?resolve.read(refs[i]):null;
   label.textContent='Reference '+labels[i]+' · '+(row?.label||row?.error||'Choose a physical face or datum');
  }
  summary.textContent=refs.some(ref=>ref&&resolve.read(ref).error)?'Relink the unresolved reference before applying.':'';
 }
 function set(i,ref){
  refs[i]=ref;invalidate();choicesHost.replaceChildren();updateLabels();
  const point=resolve.read(ref).point;
  if(point)renderer?.setSnapGlyph({mode:'END',point});
  status.textContent='Reference '+labels[i]+' selected.';
 }
 function showChoices(i,candidates){
  invalidate();candidateIndex=i;choicesHost.replaceChildren();
  if(!candidates.length){status.textContent='Pick a visible pipe, fitting port or authored equipment datum.';return;}
  const choice=el('select');choice.setAttribute('aria-label','Datum for reference '+labels[i]);
  choice.append(new Option('Choose a face or datum',''));
  for(const [n,c] of candidates.entries())choice.append(new Option(c.label+' · '+xyz.map(k=>Number(c.point[k].toFixed(2))).join(', ')+' mm',String(n)));
  const confirm=makeButton('Set reference '+labels[i],()=>{
   if(choice.value!==''&&candidateIndex===i)set(i,candidates[Number(choice.value)].ref);
  });
  choicesHost.append(choice,confirm);
  status.textContent='Choose the exact face, datum and elevation.';
 }
 async function pick(event){
  if(picking===null||event.button!==0||!live())return;
  event.stopImmediatePropagation();event.preventDefault();
  const i=picking,ticket=++generation;picking=null;syncPick();
  const region=querySpatial&&branchPointerRegion(event,renderer,stage),p=cadPointerNdc(event,renderer,stage);
  if(!p)return;
  try{
   const hit=renderer.pick(p.x,p.y,{pixelTolerance:10})?.comp;
   const indexed=region&&await querySpatial(region.point,{mode:'plan',tolerance:region.tolerance,limit:24});
   if(!live()||generation!==ticket)return;
   if(indexed?.total>indexed?.hits.length){status.textContent='Zoom in to distinguish the intended pipe.';return;}
   showChoices(i,matchRefs(base,hit,indexed?.hits));
  }catch(error){if(live())status.textContent=error.message;}
 }
 function stop(event){if(picking!==null&&event.button===0){event.stopImmediatePropagation();event.preventDefault();}}
 canvas?.addEventListener('pointerdown',stop,true);canvas?.addEventListener('pointerup',stop,true);canvas?.addEventListener('click',pick,true);
 root.addEventListener('input',invalidate);
 mode.addEventListener('change',()=>{if(mode.value==='ELEVATION'&&plane.value==='XY')plane.value='XZ';});
 updateLabels();invalidate();syncPick();host.append(root);
 const dispose=()=>{
  invalidate();canvas?.removeEventListener('pointerdown',stop,true);canvas?.removeEventListener('pointerup',stop,true);
  canvas?.removeEventListener('click',pick,true);renderer?.clearSnapGlyph();root.remove();
 };
 dispose.captureIntent=()=>live()&&!busy?{operation:old?'guide-dimension':'annotation-create',kind:ASSOCIATIVE_DIMENSION,
  association:{refs:refs.slice(),mode:mode.value,plane:plane.value,unit:unit.value,offsetMm:Number(offset.value),labelOffsetMm:Number(labelOffset.value),heightMm:Number(height.value)}}:null;
 return dispose;
}
