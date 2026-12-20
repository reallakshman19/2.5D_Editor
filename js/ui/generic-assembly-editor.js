import {canvasModelPoint,startBodyGesture} from '../../geometry/generic-body-gesture.js';
import {authoredBodyInputs,GENERIC_ASSEMBLY,triple} from '../../core/engineering/generic-assembly.js';
import {createCommand,CommandTypes} from '../../editor/command-types.js';
import {IDENTITY_BASIS} from '../../vendor/geometry-contract/geometry-contract.mjs';
import {fitGenericAssembly,pickGenericAssemblyBody} from '../../geometry/generic-assembly-mesh.js';
import {ownWorkspaceDialog,activeWorkspace} from './workspace-overlay-lifecycle.js';

const make=(tag,text)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;return n;};
const kinds={box:'Box',cylinder:'Cylinder',sphere:'Sphere',snout:'Frustum',pyramid:'Pyramid',elbow:'Torus segment',extrusion:'Profile extrusion',sweep:'Placed-section sweep',mesh:'Indexed mesh'};
const scalarFields={box:['lengthX','lengthY','lengthZ'],cylinder:['radius','length'],sphere:['diameter'],snout:['radiusBottom','radiusTop','height','offsetX','offsetY'],pyramid:['bottomX','bottomY','topX','topY','offsetX','offsetY','height'],elbow:['bendRadius','tubeRadius','sweepAngleRad']};
const format=(type,p)=>type==='box'?{lengthX:p.lengths[0],lengthY:p.lengths[1],lengthZ:p.lengths[2]}:type==='pyramid'?{bottomX:p.bottom[0],bottomY:p.bottom[1],topX:p.top[0],topY:p.top[1],offsetX:p.offset[0],offsetY:p.offset[1],height:p.height}:p;
const parse=(type,p)=>type==='box'?{lengths:[p.lengthX,p.lengthY,p.lengthZ]}:type==='pyramid'?{bottom:[p.bottomX,p.bottomY],top:[p.topX,p.topY],offset:[p.offsetX,p.offsetY],height:p.height}:p;
const number=i=>{if(i.value.trim()===''||!Number.isFinite(i.valueAsNumber))throw Error('Explicit finite value required: '+i.getAttribute('aria-label'));return i.valueAsNumber;};
function vector(input){const a=input.value.split(',');if(a.length!==3||a.some(v=>!v.trim()||!Number.isFinite(Number(v))))throw Error('Explicit X,Y,Z required: '+input.getAttribute('aria-label'));return a.map(Number);}
const newWorker=()=>new Worker(new URL('../../runtime/engineering/generated-geometry-assembly.js',import.meta.url),{type:'module'});

export function openGenericAssemblyEditor({engine,getSelectedId,settings,status=()=>{},isCurrent=()=>true,getRenderer,owner=activeWorkspace(),onApplied=()=>{}}){
 const existing=document.querySelector('.generic-assembly-editor[open]');if(existing)return ()=>existing.close();
 const model=engine?.getState().model;if(!model||!isCurrent())throw Error('Open an engineering model, not a native CAD document');
 const selected=model.components?.find(c=>c.id===getSelectedId?.()&&c.type===GENERIC_ASSEMBLY&&c.geometry?.geometryAssembly);
 const fields=new Map(),rows=selected?authoredBodyInputs(selected.geometry.geometryAssembly):[],d=make('dialog');d.className='engineering-dialog engineering-dialog--form generic-assembly-editor';d.setAttribute('aria-label','Generic geometry assembly');d.style.cssText='width:min(560px,95vw);max-height:85vh;overflow:auto;box-sizing:border-box;';
 let worker=null,closed=false,busy=false,editing=-1,retirePick=null;
 const msg=make('p');msg.setAttribute('role','status');msg.dataset.geometryAssemblyStatus='';const bodyList=make('select');bodyList.setAttribute('aria-label','Assembly bodies');bodyList.size=4;const dimHost=make('div');dimHost.className='generic-shape-dimensions';const types=make('select');for(const [value,label] of Object.entries(kinds)){const o=make('option',label);o.value=value;types.append(o);}
 const form=make('div');form.style.cssText='display:grid;gap:8px;';
 function field(parent,name,label,value='',type='text',opts=null){
  const l=make('label',label),input=opts||make(type==='textarea'?'textarea':'input');if(input.tagName==='INPUT'){input.type=type;if(type==='number')input.step='any';}input.value=value;input.setAttribute('aria-label',label);input.dataset.gaField=name;input.style.cssText='display:block;width:100%;min-width:0;box-sizing:border-box;';
  l.append(input);parent.append(l);fields.set(name,input);return input;
 }
 function button(parent,label,fn){const b=make('button',label);b.type='button';b.className='hifi-btn';b.onclick=fn;parent.append(b);return b;}
 const line=(...labels)=>{const h=make('div');h.style.cssText='display:flex;flex-wrap:wrap;gap:6px;';form.append(h);return h;};
 const title=make('h3',selected?'Edit generic assembly':'Create generic assembly');d.append(title,form,msg);
 const uid=field(form,'uid','Occurrence ID',selected?.id||'');uid.readOnly=Boolean(selected);
 const origin=field(form,'origin','Occurrence XYZ (mm)',selected?triple(selected.geometry.origin).join(','):'');const originRow=line();
 button(originRow,'Pick origin on canvas',()=>{
  if(busy)return;retirePick?.();const r=getRenderer?.(),canvas=r?._renderer?.domElement;if(!canvas){msg.textContent='Canvas unavailable; enter XYZ';return;}
  msg.textContent='Click a point on the active construction plane (existing canvas view).';
  const capture=e=>{if(e.button!==0)return;const point=canvasModelPoint(r,canvas,e);retirePick?.();if(point){origin.value=point.join(',');msg.textContent='Picked explicit model XYZ';}else msg.textContent='No plane intersection; use numeric XYZ';};
  canvas.addEventListener('pointerdown',capture,true);retirePick=()=>{canvas.removeEventListener('pointerdown',capture,true);retirePick=null;};
 });
 const attributes=field(form,'attrs','Catalogue / occurrence properties (JSON)',JSON.stringify(selected?.attributes||{}),'textarea');
 const bodyId=field(form,'body','Body ID'),kind=field(form,'kind','Geometry kind','box','text',types);form.append(dimHost);
 const offset=field(form,'offset','Local body XYZ (mm)','0,0,0'),basis=field(form,'basis','Right-handed basis (JSON)',JSON.stringify(IDENTITY_BASIS),'textarea');
 const roles=make('select');for(const v of ['physical','reference','annotation']){const o=make('option',v);o.value=v;roles.append(o);}
 const role=field(form,'role','Body role','physical','text',roles);let dimensionFields=[],advanced=null;
 function dimensions(p={}){
  dimHost.replaceChildren();dimensionFields=[];advanced=null;
  const f=scalarFields[kind.value];if(f){const v=Object.keys(p).length?format(kind.value,p):{};
   for(const name of f)dimensionFields.push([name,field(dimHost,'dimension-'+name,name+(name==='sweepAngleRad'?' (rad)':' (mm)'),v[name]??'','number')]);
  }else{advanced=field(dimHost,'parameters','Shape parameters (JSON; mm)',Object.keys(p).length?JSON.stringify(p):'','textarea');advanced.placeholder=kind.value==='extrusion'?'outer, holes, heightMm':kind.value==='sweep'?'outer, holes, sections (originMm and basis)':'positionsMm, indices, topology';}
 }
 kind.onchange=()=>dimensions();dimensions();
 function refresh(){bodyList.replaceChildren(...rows.map((b,i)=>{const o=make('option',b.id+' · '+kinds[b.kind]+' · '+b.role);o.value=String(i);return o;}));bodyList.selectedIndex=editing;}
 function load(i){const b=rows[i];if(!b)return;editing=i;bodyId.value=b.id;kind.value=b.kind;dimensions(b.parameters);offset.value=b.transform.originMm.join(',');basis.value=JSON.stringify(b.transform.basis);role.value=b.role;bodyList.selectedIndex=i;msg.textContent='Editing '+b.id;}
 bodyList.onchange=()=>load(bodyList.selectedIndex);
 function stage(){
  if(busy)return;
  try{const id=bodyId.value.trim();if(!id||rows.some((b,i)=>b.id===id&&i!==editing))throw Error('Unique body ID required');const input={id,kind:kind.value,parameters:advanced?JSON.parse(advanced.value):parse(kind.value,Object.fromEntries(dimensionFields.map(([n,i])=>[n,number(i)]))),role:role.value,transform:{originMm:vector(offset),basis:JSON.parse(basis.value)},...(editing>=0&&rows[editing].sourceBody?{sourceBody:rows[editing].sourceBody}:{})};
   if(editing<0)rows.push(input);else rows[editing]=input;editing=-1;refresh();bodyId.value='';msg.textContent='Staged '+id;
  }catch(e){msg.textContent=e.message;}
 }
 const commands=line();button(commands,'Add / update body',stage);button(commands,'New body',()=>{editing=-1;bodyId.value='';bodyList.selectedIndex=-1;dimensions();msg.textContent='New body';});button(commands,'Remove selected body',()=>{if(bodyList.selectedIndex>=0){rows.splice(bodyList.selectedIndex,1);editing=-1;refresh();bodyId.value='';}});form.append(bodyList);refresh();
 if(selected){
  const bodyActions=line();
  function captureCanvas(canvas,instruction,fn){
   retirePick?.();const note=make('button',instruction+' · Cancel');note.type='button';note.className='hifi-btn';note.style.cssText='position:fixed;top:8px;left:8px;z-index:2147483647;max-width:calc(100vw - 16px);';document.body.append(note);d.style.visibility='hidden';
   const cancel=()=>retirePick?.(),key=e=>{if(e.key==='Escape')cancel();};const capture=e=>{if(e.button!==0)return;e.preventDefault();e.stopImmediatePropagation();cancel();fn(e);};
   note.onclick=cancel;document.addEventListener('keydown',key,true);canvas.addEventListener('pointerdown',capture,true);retirePick=()=>{canvas.removeEventListener('pointerdown',capture,true);document.removeEventListener('keydown',key,true);note.remove();d.style.visibility='';retirePick=null;};
  }
  button(bodyActions,'Pick body on canvas',()=>{
   if(busy)return;if(bodyId.value.trim()){msg.textContent='Stage or clear the active body first';return;}
   retirePick?.();const r=getRenderer?.(),canvas=r?._renderer?.domElement;if(!canvas){msg.textContent='Canvas unavailable; use assembly body list';return;}
   msg.textContent='Click a visible body of this assembly to edit its dimensions, local origin, basis or role.';
   captureCanvas(canvas,'Pick the rendered body',e=>{const box=canvas.getBoundingClientRect();const id=pickGenericAssemblyBody(r,selected.id,(e.clientX-box.left)/box.width*2-1,1-(e.clientY-box.top)/box.height*2);const i=rows.findIndex(b=>b.id===id);if(i>=0){load(i);msg.textContent='Picked actual body '+id;}else msg.textContent='No matching published body; select from the list';});
  });
  function gesture(mode){
   if(busy||editing<0){msg.textContent='Select a published body first';return;}
   const r=getRenderer?.(),canvas=r?._renderer?.domElement;if(!canvas){msg.textContent='Canvas unavailable; use explicit pose fields';return;}
   const b=rows[editing],published=selected.geometry.geometryAssembly.bodies.find(x=>x.id===b.id);
   try{const p={originMm:vector(offset),basis:JSON.parse(basis.value)},o=vector(origin);if(!published||JSON.stringify(p)!==JSON.stringify(published.transform)||o.some((v,i)=>v!==triple(selected.geometry.origin)[i])){msg.textContent='Apply staged pose first to align the rendered body and gesture datum';return;}}catch(e){msg.textContent=e.message;return;}
   retirePick?.();let dispose=null;const note=make('button',(mode==='move'?'Drag':'Rotate')+' on selected body · Cancel');
   note.type='button';note.className='hifi-btn';note.style.cssText='position:fixed;top:8px;left:8px;z-index:2147483647;max-width:calc(100vw - 16px);';document.body.append(note);d.style.visibility='hidden';
   const cancel=(message='Gesture cancelled; original pose retained')=>{retirePick?.();msg.textContent=message;},key=e=>{if(e.key==='Escape')cancel();};
   retirePick=()=>{dispose?.();document.removeEventListener('keydown',key,true);note.remove();d.style.visibility='';retirePick=null;};
   note.onclick=()=>cancel();document.addEventListener('keydown',key,true);
   try{dispose=startBodyGesture({renderer:r,canvas,uid:selected.id,bodyId:b.id,occurrenceMm:vector(origin),pose:{originMm:vector(offset),basis:JSON.parse(basis.value)},mode,cancel,complete:p=>{retirePick?.();offset.value=p.originMm.join(',');basis.value=JSON.stringify(p.basis);msg.textContent='Canvas pose staged in fields; Add / update body then Apply';}});}catch(e){cancel(e.message);}
  }
  button(bodyActions,'Drag selected body',()=>gesture('move'));
  button(bodyActions,'Rotate selected body',()=>gesture('rotate'));
  button(bodyActions,'Fit selected body',()=>{const b=rows[bodyList.selectedIndex];msg.textContent=b&&fitGenericAssembly(getRenderer?.(),selected.id,b.id)?'Fit actual body '+b.id:'Select a published body to fit';});
  button(bodyActions,'Move body origin on view plane',()=>{
   if(busy||editing<0){msg.textContent='Select a body to move';return;}
   const r=getRenderer?.(),canvas=r?._renderer?.domElement;if(!canvas){msg.textContent='Canvas unavailable; enter local XYZ';return;}
   retirePick?.();msg.textContent='Pick body origin on the active view plane; stage the resulting local XYZ before applying.';
   captureCanvas(canvas,'Pick the new body origin',e=>{const p=canvasModelPoint(r,canvas,e,vector(origin).map((v,i)=>v+vector(offset)[i]));try{const a=vector(origin);if(!p)throw Error('No plane intersection; use numeric XYZ');offset.value=p.map((v,i)=>v-a[i]).join(',');msg.textContent='Picked local body XYZ; stage to apply';}catch(error){msg.textContent=error.message;}});
  });
 }
 const saved=selected?.geometry.geometryAssembly.tessellation,policy=settings?.get?.()||{};
 const cfg=make('details');cfg.append(make('summary','Tessellation and material settings'));form.append(cfg);
 const radial=field(cfg,'radial','Radial segments',saved?.radialSegments??policy.equipmentJointRadialSegments??'','number'),longitudinal=field(cfg,'longitudinal','Longitudinal segments',saved?.longitudinalSegments??policy.bendLongitudinalSegments??'','number'),tolerance=field(cfg,'tolerance','Material tolerance (mm)',policy.solidBooleanToleranceMicrometres!=null?policy.solidBooleanToleranceMicrometres/1000:'','number'),work=field(cfg,'work','Validation work limit',policy.solidBooleanMaxWork??'','number');
 const chord=field(cfg,'chord','Facet chord error budget (mm, optional; segments become caps)',saved?.chordErrorMm??'','number');
 const fitLabel=make('label','Fit actual assembly after apply'),fit=make('input');fit.type='checkbox';fit.setAttribute('aria-label','Fit actual assembly after apply');fitLabel.prepend(fit);form.append(fitLabel);
 const footer=line();
 const apply=button(footer,selected?'Apply assembly edit':'Create assembly',()=>{
  if(busy||closed)return;
  try{if(engine.getState().model!==model||!isCurrent())throw Error('Model changed; reopen assembly editor');if(bodyId.value.trim())throw Error('Stage or clear the active body before applying');if(!uid.value.trim()||!rows.length)throw Error('Enter occurrence ID and stage at least one body');
   if(engine.getDerivedComponents?.().some(c=>c.id===uid.value.trim())&&!selected)throw Error('Duplicate live occurrence ID');
   const a={id:uid.value.trim(),originMm:vector(origin),attributes:JSON.parse(attributes.value),bodies:structuredClone(rows),label:selected?.label||uid.value.trim()},config={tessellation:{radialSegments:number(radial),longitudinalSegments:number(longitudinal),...(chord.value.trim()?{chordErrorMm:number(chord)}:{})},toleranceMm:number(tolerance),maxWork:number(work)};
   worker=newWorker();busy=true;apply.disabled=true;msg.textContent='Validating explicit geometry…';worker.onerror=e=>{finish();msg.textContent='Geometry worker: '+e.message;};worker.onmessage=async({data})=>{
    finish();if(closed)return;if(data.error){msg.textContent=data.error;return;}
    try{const current=()=>!closed&&isCurrent()&&engine.getState().model===model;if(!current())throw Error('Model changed; staged geometry not applied');busy=true;apply.disabled=true;const result=await engine.executeAsync(createCommand(CommandTypes.SET_GENERIC_ASSEMBLY,{mode:selected?'edit':'create',record:data.record},{source:'generic-geometry-canvas'}),{isCurrent:current});if(!result)throw Error('Assembly publication cancelled');status('Applied generic assembly '+a.id,'ok');retire();onApplied(a.id);if(fit.checked){let attempts=0;const focus=()=>{if(!isCurrent())return;if(!fitGenericAssembly(getRenderer?.(),a.id)&&++attempts<10)requestAnimationFrame(focus);};requestAnimationFrame(focus);}}
    catch(e){if(!closed){msg.textContent=e.message;busy=false;apply.disabled=false;}}
   };worker.postMessage({operation:'prepare-assembly',assembly:a,config});
  }catch(e){finish();msg.textContent=e.message;}
 });
 function finish(){worker?.terminate();worker=null;busy=false;apply.disabled=false;}
 function retire(){if(closed)return;closed=true;retirePick?.();finish();if(d.open)d.close();d.remove();}
 button(footer,'Cancel',retire);d.addEventListener('close',retire,{once:true});ownWorkspaceDialog(d,retire,owner);document.body.append(d);d.show();return retire;
}
