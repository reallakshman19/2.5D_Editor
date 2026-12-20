import {sourceBoundBodies} from '../../formats/uxml/source-bound-body-edit.js';
import {buildEngineeringExportGraph} from '../../formats/engineering/export-graph.js';
import {buildGenericAssemblyMesh,fitGenericAssembly,pickGenericAssemblyBody} from '../../geometry/generic-assembly-mesh.js';
import {startBodyGesture} from '../../geometry/generic-body-gesture.js';
import {ASSEMBLY_SCHEMA} from '../../core/engineering/generic-assembly.js';
import {sceneXYZ} from '../../core/engineering/scene-axes.js';
import {FRAME} from '../../vendor/geometry-contract/geometry-contract.mjs';
import {createCommand,CommandTypes} from '../../editor/command-types.js';
import {ownWorkspaceDialog} from './workspace-overlay-lifecycle.js';

const el=(tag,t)=>{const n=document.createElement(tag);if(t!=null)n.textContent=t;return n;};
const key=r=>JSON.stringify([r.liveId,r.body.id]);
const expected=b=>({id:b.id,geometryRef:b.geometryRef,role:b.role,transform:b.transform});
function vector(s){const a=s.split(',');if(a.length!==3||a.some(x=>!x.trim()||!Number.isFinite(Number(x))))throw Error('Three finite model-mm coordinates required');return a.map(Number);}

export function openSourceBodyEditor({engine,getRenderer,status=()=>{},settings,isCurrent=()=>true}){
 let model,rows=[],row,group,gestureClose,closed=false,release,visibility;
 const r=getRenderer?.(),canvas=r?._renderer?.domElement;if(!canvas)throw Error('Engineering canvas unavailable');
 const d=el('dialog');d.className='engineering-dialog engineering-dialog--form source-body-editor';d.setAttribute('aria-label','Source-bound geometry');d.style.cssText='width:min(520px,95vw);max-height:82vh;overflow:auto;box-sizing:border-box';
 const list=el('select'),role=el('select'),pose=el('input'),basis=el('textarea'),context=el('input'),msg=el('p'),info=el('pre');
 msg.setAttribute('role','status');info.style.cssText='white-space:pre-wrap;overflow-wrap:anywhere;max-height:150px;overflow:auto';
 const field=(name,input)=>{const label=el('label',name);input.setAttribute('aria-label',name);input.style.cssText='display:block;width:100%;box-sizing:border-box';label.append(input);d.append(label);};
 d.append(el('h3','Source-bound body editing'),el('p','Inspect actual explicit bodies and cyan source anchor markers. Body-only placement and role edits preserve engineering anchors and connections; the body-to-port relation is not automatically re-established.'));
 field('Source occurrence / body',list);d.append(info);context.type='checkbox';const contextLabel=el('label','Keep surrounding engineering model visible ');contextLabel.append(context);d.append(contextLabel);context.onchange=()=>preview(false);field('World body XYZ (mm)',pose);field('Right-handed basis (JSON)',basis);
 for(const v of ['physical','reference','annotation']){const o=el('option',v);o.value=v;role.append(o);}field('Body role',role);
 const actions=el('div');actions.style.cssText='display:flex;gap:6px;flex-wrap:wrap';d.append(actions,msg);
 const buttons=[];
 const button=(title,callback,requireRow=true)=>{const b=el('button',title);b.className='hifi-btn';b.type='button';b.onclick=()=>{try{callback();}catch(e){msg.textContent=e.message;}};actions.append(b);if(requireRow)buttons.push(b);return b;};
 function clearPreview(){
  if(group){r.removeOverlayGroup(group);r._disposeObjectTree(group);group=null;}
  if(visibility!==undefined){r._meshGroup.visible=visibility;visibility=undefined;}r.invalidatePresentation?.();
 }
 function preview(fit=true){
  clearPreview();if(!row)return;
  const policy=settings?.get?.()||{},body=row.body;
  const origin=body.transform.originMm,local={...body,transform:{...body.transform,originMm:[0,0,0]}};
  const component={id:row.liveId,type:'GENERIC-ASSEMBLY',label:row.sourceId,attributes:{},metadata:{},geometry:{origin:{x:origin[0],y:origin[1],z:origin[2]},geometryAssembly:{schema:ASSEMBLY_SCHEMA,frame:FRAME,bodies:[local],tessellation:{radialSegments:policy.equipmentJointRadialSegments,longitudinalSegments:policy.bendLongitudinalSegments}}}};
  group=buildGenericAssemblyMesh(component,r._theme,{visualProfile:'3d'});if(!group)throw Error('Source mesh cannot be rendered');
  const T=r.getThree(),anchorPositions=row.anchors.flatMap(a=>[a.point?.x,a.point?.y,a.point?.z].every(Number.isFinite)?sceneXYZ(a.point.x-origin[0],a.point.y-origin[1],a.point.z-origin[2]):[]);
  if(anchorPositions.length){const geometry=new T.BufferGeometry();geometry.setAttribute('position',new T.Float32BufferAttribute(anchorPositions,3));const points=new T.Points(geometry,new T.PointsMaterial({color:0x00d9e7,size:8,sizeAttenuation:false,depthTest:false}));points.name='retained-source-anchors';points.raycast=()=>{};group.add(points);}
  group.name='source-bound-body-preview';visibility=r._meshGroup.visible;r._meshGroup.visible=context.checked?visibility:false;r.addOverlayGroup(group);
  if(fit)fitGenericAssembly(r,row.liveId,body.id,group);r.renderNow();
 }
 function load(){
  row=rows.find(x=>key(x)===list.value);for(const b of buttons)b.disabled=!row;
  if(!row){info.textContent='No editable source-bound body. Publish resolved geometry from an original UXML in the native geometry workbench, then reopen the resulting UXML. Unresolved source records remain retained.';pose.value='';basis.value='';clearPreview();return;}
  pose.value=row.body.transform.originMm.join(',');basis.value=JSON.stringify(row.body.transform.basis);role.value=row.body.role;
  info.textContent=[row.sourceId+' · '+row.type+' · '+row.body.geometryRef,...row.anchors.map(a=>a.role+' '+a.id+' : '+[a.point?.x,a.point?.y,a.point?.z].join(', '))].join('\n');
  preview();
 }
 function refresh(preferred=list.value){
  model=engine.getState().model;const {uxmlSource,...editable}=model;
  rows=uxmlSource?sourceBoundBodies(uxmlSource,buildEngineeringExportGraph({model:editable})):[];
  list.replaceChildren(...rows.map(x=>new Option(x.sourceId+' · '+x.body.id+' · '+x.body.role,key(x))));
  if(rows.some(x=>key(x)===preferred))list.value=preferred;load();
 }
 function staged(){return {originMm:vector(pose.value),basis:JSON.parse(basis.value)};}
 function start(mode){
  if(engine.getState().model!==model||!isCurrent())throw Error('Model changed; refresh the source body editor');
  if(JSON.stringify(staged())!==JSON.stringify(row.body.transform))throw Error('Apply or discard staged pose before starting another canvas gesture');
  gestureClose?.();let handle;
  const note=el('button',(mode==='move'?'Drag':'Rotate')+' actual explicit body · Cancel');note.className='hifi-btn';note.style.cssText='position:fixed;top:8px;left:8px;z-index:2147483647';document.body.append(note);d.style.visibility='hidden';
  const finish=()=>{handle?.();document.removeEventListener('keydown',esc,true);note.remove();d.style.visibility='';gestureClose=null;};
  const cancel=(t='Gesture cancelled; source unchanged')=>{finish();msg.textContent=t;},esc=e=>{if(e.key==='Escape')cancel();};
  gestureClose=finish;note.onclick=()=>cancel();document.addEventListener('keydown',esc,true);
  try{handle=startBodyGesture({renderer:r,canvas,uid:row.liveId,bodyId:row.body.id,occurrenceMm:row.body.transform.originMm,pose:{...row.body.transform,originMm:[0,0,0]},mode,meshGroup:group,cancel,complete:p=>{finish();pose.value=p.originMm.map((v,i)=>v+row.body.transform.originMm[i]).join(',');basis.value=JSON.stringify(p.basis);msg.textContent='Actual mesh pose staged. Apply body edit to publish it.';}});}catch(e){cancel(e.message);}
 }
 list.onchange=load;
 button('Drag body on canvas',()=>start('move'));button('Rotate body on canvas',()=>start('rotate'));
 button('Fit actual source body',()=>fitGenericAssembly(r,row.liveId,row.body.id,group));
 button('Apply body edit',()=>{
  if(!row||engine.getState().model!==model||!isCurrent())throw Error('Model changed; refresh before applying');
  const keep=key(row);engine.execute(createCommand(CommandTypes.SET_SOURCE_BOUND_BODY,{liveId:row.liveId,sourceId:row.sourceId,expected:expected(row.body),pose:staged(),role:role.value},{source:'source-bound-body-editor'}));
  refresh(keep);msg.textContent='Applied scoped body edit; source port coordinates unchanged'+(settings?.get?.()?.exportUxmlResolvedGeometry===1?'':'. Physical UXML export is off; enable resolved geometry in runtime settings to exchange this pose.');status(msg.textContent,'ok');
 });
 button('Undo',()=>{if(engine.undo()){refresh();msg.textContent='Undone';}},false);
 button('Redo',()=>{if(engine.redo()){refresh();msg.textContent='Redone';}},false);
 button('Refresh',()=>{refresh();msg.textContent='Current source bodies loaded';},false);
 function close(){if(closed)return;closed=true;gestureClose?.();clearPreview();release?.();if(d.open)d.close();d.remove();}
 button('Close',close,false);d.addEventListener('close',close,{once:true});document.body.append(d);d.show();release=ownWorkspaceDialog(d,close,'viewer');
 try{refresh();}catch(e){msg.textContent=e.message;}return close;
}
