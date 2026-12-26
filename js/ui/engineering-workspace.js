import {attachExportReview} from './engineering-export-review.js';
import {hasUnsavedEngineeringRecovery} from './engineering-recovery-dirty.js';
import {ownWorkspaceDialog,workspaceOverlays,activeWorkspace} from './workspace-overlay-lifecycle.js';
import {forgetFile,projectFileName} from './work-files.js';
import {saveModel} from '../tabs/save-work.js';
import {mayCloseWork} from './unsaved-work-dialog.js';
import {attachEquipmentWorkspace} from './equipment-3d-workspace.js';
import {attachLafeaExport} from './engineering-lafea-export-dialog.js';
import {addSteelExport} from './steel-export-button.js';
import {el,select} from './steel-fields.js';
import {namedMaterial} from '../../core/engineering/named-materials.js';
import {OVERLAYS} from '../../core/overlays/index.js';
import {buildMarks} from '../../domains/piping/graphic-presentation.js';
import {shownParts} from '../../core/engineering/shown-corners.js';
import {attachMaterialRegistry} from './engineering-material-registry.js';
import {attachPropertySchema} from './engineering-property-schema.js';
import {attachProjectDefaults} from './engineering-project-defaults.js';
import {attachRuntimeSettings} from './engineering-runtime-settings.js';
import {attachDiagnosticsPanel} from './engineering-diagnostics-panel.js';
import {readEngineeringDxfProject} from '../../formats/dxf/engineering-project-record.js';
import {createProject} from '../../core/engineering/project-format.js';
import {isIndexedProject} from '../../formats/engineering/indexed-project-package.js';
import {DEFAULT_WORKSPACE,workspaceName} from '../../core/workspaces/index.js';
import {EngineeringProjectClient} from '../../runtime/engineering/project-client.js';
import {attachInventoryPanel} from './engineering-inventory-panel.js';
const download=(text,name,mime='application/json')=>{
 const url=URL.createObjectURL(text instanceof Blob?text:new Blob(Array.isArray(text)?text:[text],{type:mime})),a=document.createElement('a');
 a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
};
export function attachEngineeringWorkspace({engine,activate,isCadActive,subscribeCad,onSourceIntent,onRecoverNative,status,onRestore,restoreReference,relinkReference,scheduler,getExportSnapshot,getSolidSnapshot,getComponents,getDrawing,runtimeSettings,getSelectedId,onSelectContactSource,onFocusClearance,onEquipmentView,onEquipmentSelect,onEquipmentFit,onPipingPlanView,onChange,catalogueResolver}){
 const nodes=['hifi-btn-piping','hifi-btn-project-save','hifi-btn-project-open','hifi-btn-project-recover','hifi-input-project','hifi-project-state'].map(id=>document.getElementById(id));
 const [piping,save,open,recover,file,label]=nodes;
 if(nodes.some(n=>!n))return {dispose(){},isPiping:()=>false};
 const settingsAnchor=document.getElementById('hifi-settings-anchor')||piping;
 const disposeSettings=runtimeSettings?attachRuntimeSettings(settingsAnchor,runtimeSettings,status):()=>{};
 const disposeProjectDefaults=attachProjectDefaults(settingsAnchor,engine,status);
 const settings=document.createElement('details'),summary=document.createElement('summary'),menu=document.createElement('div'),anchor=document.createElement('span');summary.textContent='Project settings';summary.className='hifi-btn';settings.className='designer-project-settings';anchor.className='engineering-settings-anchor';menu.className='designer-project-settings-menu';menu.append(anchor);settings.append(summary,menu);settingsAnchor.insertAdjacentElement('afterend',settings);menu.addEventListener('click',e=>{if(e.target.closest('button'))settings.open=false;});
 let releaseSettings;const claimSettings=()=>{releaseSettings?.();releaseSettings=workspaceOverlays.register('viewer',settings,{isOpen:()=>settings.open,contains:t=>settings.contains(t),close:()=>{settings.open=false;}});};
 // Native details toggle is queued; claim ownership before the default click
 // action, and never reacquire from a delayed event in an inactive workspace.
 summary.addEventListener('click',()=>{if(!settings.open)claimSettings();});
 settings.addEventListener('toggle',()=>{if(!settings.open||activeWorkspace()!=='viewer'){settings.open=false;releaseSettings?.();releaseSettings=null;}else claimSettings();});
 const disposePropertySchema=attachPropertySchema(anchor,engine,status,runtimeSettings),disposeMaterials=attachMaterialRegistry(anchor,engine,status);
 let active=false,closed=false,epoch=0,opened=engine.getState(),filed=opened.model,filedWorkspace=null,filedName;const blank=opened;
 // Changed since the last project file: opened, saved, or an empty start.
 const isModelDirty=()=>{const m=engine.getState().model;return client.name!==filedName||(m!==filed||client.workspace!==filedWorkspace)&&Boolean(m.routes?.length||m.components?.length||m.guides?.length);};
 const relink=document.createElement('button'),relinkFile=document.createElement('input');
 relink.type='button';relink.id='hifi-btn-relink-glb';relink.className='hifi-btn';relink.textContent='Relink GLB';relink.hidden=true;
 relinkFile.type='file';relinkFile.accept='.glb';relinkFile.hidden=true;relinkFile.id='hifi-input-relink-glb';
 (document.getElementById('hifi-btn-open-glb')||label).after(relink,relinkFile);
 let relinkRequest=null;
 const client=new EngineeringProjectClient({deferWrites:true,scheduler,settings:runtimeSettings,onStatus:s=>{
  label.textContent=s.state==='saved'?(s.recoveryWarning?'Recovery copy saved r':'Recovery saved r')+s.revision+(s.referenceOmitted?' · large GLB omitted':''):s.state==='pending'?'Recovery saving…':'Recovery unavailable — use Save project';
  label.title=[s.recoveryWarning,s.referenceOmitted,s.message].filter(Boolean).join(' ')||'Local recovery contains authored engineering routes, fittings and supports';
  syncRelink();
 }});
 filedName=client.name;
 const listeners=[];
 let indexed=null;
 async function showIndexed(file,current=()=>true){
  const {openIndexedWorkspace}=await import('./indexed-project-workspace.js');
  if(closed||!current())return;
  if(indexed){if(file)await indexed.load(file);return;}
  indexed=openIndexedWorkspace({file,defaultLimit:runtimeSettings?.get().indexedWorkingSetMiB,onLimitChange:indexedWorkingSetMiB=>runtimeSettings?.update({indexedWorkingSetMiB}),
   getProject:()=>createProject(engine.getState(),client.name,client.workspace),catalogueResolver,download,onClose:()=>{indexed=null;}});
 }
 listeners.push(()=>indexed?.close());
 function syncRelink(){
  const missing=client.referenceRelink;
  relink.hidden=!(relinkReference&&active&&!isCadActive()&&missing&&!engine.getState().model.reference);
  relink.title=missing?'Relink '+missing.name+' at its saved scale':'';
 }
 const syncPiping=()=>{
  if(isCadActive())active=false;
  label.hidden=!active;
  syncRelink();onChange?.();
 };
 const unsubscribeCad=subscribeCad?.(syncPiping);
 if(unsubscribeCad)listeners.push(unsubscribeCad);
 syncPiping();
 const on=(n,event,fn)=>{n.addEventListener(event,fn);listeners.push(()=>n.removeEventListener(event,fn));};
 const indexedButton=document.getElementById('hifi-btn-indexed-project');
 if(indexedButton)on(indexedButton,'click',()=>showIndexed().catch(error=>status(error.message,'error')));
 on(relink,'click',()=>{
  if(relink.hidden||activeWorkspace()!=='viewer')return;
  relinkRequest={projectId:client.projectId,epoch,reference:client.referenceRelink};
  relinkFile.click();
 });
 on(relinkFile,'change',async()=>{
  const file=relinkFile.files?.[0],request=relinkRequest;
  relinkFile.value='';relinkRequest=null;
  if(!file||!request||closed||relink.hidden||request.epoch!==epoch||request.projectId!==client.projectId
    ||request.reference!==client.referenceRelink||activeWorkspace()!=='viewer')return;
  relink.disabled=true;
  try{await relinkReference(file,request.reference.metresPerUnit,request.reference.name);}
  catch(error){if(!closed&&!relink.hidden&&epoch===request.epoch)status(error.message,'error');}
  finally{relink.disabled=false;}
 });
 listeners.push(()=>{relink.remove();relinkFile.remove();});
 const switchPiping=(current)=>{
  if(current&&!current())return false;
  if(isCadActive()&&!activate())return false;
  if(!current)onSourceIntent?.();
  active=true;syncPiping();return true;
 };
 const restore=async({project,warnings=[],recovery,takeUxmlSourceOwnership=false,takeFreshUxmlModelOwnership=false,restoreMeta=null,sourceCurrent},resume=false)=>{
  const current=sourceCurrent||onSourceIntent?.()||(()=>true);
  if(closed||!current())return false;
  if(isModelDirty()&&!await mayCloseWork({name:client.name,save:()=>saveModel({saveProject,serializeProject,markFiled,projectName:()=>client.name},status)}))return false;if(closed||!current())return false;
  const fromDrawing=isCadActive();if(!switchPiping(current)||!current())return false;
  const restoring=++epoch;
  if(resume&&recovery)client.resume({project,recovery});else client.fork(project.name,recovery,workspaceName(project.workspace));
  engine.replaceProject(project,{takeUxmlSourceOwnership,takeFreshUxmlModelOwnership:takeFreshUxmlModelOwnership&&!resume});
  opened=engine.getState();filed=opened.model;filedWorkspace=client.workspace;filedName=client.name;forgetFile('model');
  client.sync(engine.getState());
  syncRelink();
  const notes=[...warnings];
  try{await restoreReference?.(project.model.reference||null,current);}
  catch(e){notes.push('Reference rendering unavailable: '+e.message);}
  if(closed||restoring!==epoch||!current())return false;
  onRestore?.(notes,restoreMeta);if(fromDrawing)onPipingPlanView?.();onChange?.();
  globalThis.requestAnimationFrame?.(()=>{if(!closed&&restoring===epoch&&current())onEquipmentFit?.();});
  return true;
 };
 on(piping,'click',()=>{if(switchPiping()){onChange?.();onPipingPlanView?.();status('Smart 2D Model — Plan view; plan input creates engineering pipes','ok');}});
 const serializeProject=async()=>{const state=engine.getState(),name=client.name,workspace=client.workspace;return {text:await client.serialize(state),model:state.model,name,workspace};};
 const markFiled=saved=>{filed=saved.model;filedName=saved.name;filedWorkspace=saved.workspace;client.retry();onChange?.();};
 const saveProject=async()=>{try{const saved=await serializeProject();if(closed)return false;download(saved.text,projectFileName(saved.name));markFiled(saved);return true;}catch(e){status(e.message,'error');return false;}};
 const renameProject=value=>{
  const name=String(value??'').trim();
  if(!name||name.length>120||/[\x00-\x1f]/.test(name))throw Error('Enter a project name of 1–120 characters on one line');
  if(closed||isCadActive()||name===client.name)return false;
  client.name=name;client.sync(engine.getState());onChange?.();return true;
 };
 on(save,'click',saveProject);
 on(open,'click',()=>file.click());
 const openProject=async f=>{
  const id=++epoch,current=onSourceIntent?.()||(()=>true),valid=()=>!closed&&id===epoch&&current();
  try{
   if(await isIndexedProject(f)){if(valid())await showIndexed(f,valid);return false;}
   const dxf=/\.dxf$/i.test(f.name),cap=runtimeSettings?.get().legacyProjectMaxMiB??64;
   if(!dxf&&f.size>cap*1024*1024)throw Error('This resident project exceeds the '+cap+' MiB file limit. Open an indexed copy or adjust the resident project limit in Runtime settings.');
   const text=await f.text();if(!valid())return false;
   const result=dxf?readEngineeringDxfProject(text):await client.parse(text,{allowFallback:f.size<=8*1024*1024});
   if(valid()){if(result.project)return await restore({...result,sourceCurrent:current});status(result.warnings.join('; '),'active');}
  }catch(e){if(valid())status(e.message,'error');}return false;
 };
 on(file,'change',()=>{const f=file.files?.[0];file.value='';if(f)void openProject(f);});
 let retireRecovery;
 listeners.push(()=>retireRecovery?.());
 on(recover,'click',async()=>{
  if(activeWorkspace()!=='viewer')return;
  retireRecovery?.();
  let valid=true,modal;
  const isCurrent=()=>valid&&!closed&&activeWorkspace()==='viewer';
  const release=workspaceOverlays.register('viewer',recover,{isOpen:()=>valid,contains:target=>modal?.contains(target),close:()=>retire()});
  const retire=()=>{valid=false;release();modal?.close();};
  retireRecovery=retire;
  try{
   const rows=await client.list();if(!isCurrent())return;
   if(!rows.length){try{if(onRecoverNative)return await onRecoverNative(isCurrent);status('No locally saved engineering recovery projects','idle');}finally{retire();}return;}
   const dialog=document.createElement('dialog'),heading=document.createElement('h3');dialog.className='engineering-dialog engineering-dialog--compact';heading.textContent='Recover authored piping project';dialog.append(heading);
   const select=document.createElement('select');
   for(const r of rows){const o=document.createElement('option');o.value=r.id;o.textContent=r.name+' · '+new Date(r.updatedAt).toLocaleString()+' · r'+r.revision+(r.recoveryLineage?' · recovered copy':'');select.append(o);}
   const load=document.createElement('button'),resume=document.createElement('button'),cancel=document.createElement('button');load.textContent='Restore copy';resume.textContent='Resume recovery';cancel.textContent='Cancel';dialog.append(select,load,resume,cancel);if(onRecoverNative){const native=document.createElement('button');native.textContent='Recover DXF';native.onclick=()=>{dialog.close();void onRecoverNative();};dialog.append(native);}
   modal=dialog;
   document.body.append(dialog);dialog.addEventListener('close',()=>{retire();dialog.remove();},{once:true});cancel.onclick=retire;
   const recoverSelected=async shouldResume=>{
    const sourceCurrent=onSourceIntent?.()||(()=>true);
    const current=()=>isCurrent()&&sourceCurrent();
    load.disabled=resume.disabled=true;
    try{const result=await client.load(select.value);if(current())await restore({...result,sourceCurrent:current},shouldResume);}
    catch(e){if(current())status(e.message,'error');}
    finally{retire();}
   };
   load.onclick=()=>recoverSelected(false);resume.onclick=()=>recoverSelected(true);
   dialog.showModal();
  }catch(e){try{if(isCurrent()){status('Engineering recovery unavailable: '+e.message,'error');if(onRecoverNative)await onRecoverNative(isCurrent);}}finally{retire();}}
 });
 const pcf=document.getElementById('hifi-btn-export-pcf'),nativeJobs=new Set(),cancelNative=document.createElement('button');
 cancelNative.className='hifi-btn engineering-cancel-export';cancelNative.type='button';cancelNative.textContent='Cancel native exports';cancelNative.hidden=true;cancelNative.id='hifi-btn-cancel-native-exports';(pcf||save).insertAdjacentElement('afterend',cancelNative);
 const cancelExports=()=>{for(const controller of nativeJobs)controller.abort();};
 on(cancelNative,'click',cancelExports);listeners.push(()=>{cancelExports();cancelNative.remove();});
 async function exportNative(kind,snapshot){
  const controller=new AbortController(),withWorkspace=client.workspace?{workspace:client.workspace}:{};nativeJobs.add(controller);cancelNative.hidden=false;
  try{const result=await client.exportFile(kind,{...snapshot,...withWorkspace,projectName:client.name,policy:runtimeSettings?.get()},{signal:controller.signal,parts:kind==='pcf'});if(!closed&&!controller.signal.aborted){download(result.blob??result.fileParts??result.bytes??result.text,result.filename,result.mime);status(result.warning+(result.warnings?.length?' · '+result.warnings.slice(0,3).join('; '):''),'active');}}
  catch(e){if(e.name==='AbortError'){if(!closed)status('Native export cancelled','active');return;}throw e;}
  finally{nativeJobs.delete(controller);cancelNative.hidden=!nativeJobs.size;}
 }
 if(pcf)on(pcf,'click',async()=>{try{await exportNative('pcf',getExportSnapshot());}catch(e){if(!closed)status(e.message,'error');}});
 const lafea=document.createElement('button');lafea.className='hifi-btn';lafea.type='button';lafea.textContent='Export LAFEA JSON';lafea.id='hifi-btn-export-lafea';
 (pcf||save).insertAdjacentElement('afterend',lafea);
 const disposeLafea=attachLafeaExport(lafea,{getModel:()=>engine.getState().model,getSelectedId,download,status});
 listeners.push(()=>{disposeLafea();lafea.remove();});
 const rvm=document.getElementById('hifi-btn-export-rvm');let closeRvm=null;
 if(rvm)on(rvm,'click',async()=>{try{const {openRvmExport}=await import('./rvm-export-dialog.js');if(closed)return;closeRvm?.();closeRvm=openRvmExport({getComponents,getSolidSnapshot,projectName:()=>client.name,download,status,start:{el,select,ownWorkspaceDialog,namedMaterial,OVERLAYS,shownParts}});}catch(e){if(!closed)status('RVM export could not be started: '+e.message,'error');}});
 listeners.push(()=>closeRvm?.());
 const dwf=document.getElementById('hifi-btn-export-dwf');let closeDwf=null;
 const uxmlText=async()=>{const now=getExportSnapshot(),r=await client.exportFile('uxml',{...now,...(client.workspace?{workspace:client.workspace}:{}),policy:runtimeSettings?.get()});return {text:r.text??await(r.blob??new Blob(r.fileParts??[r.bytes])).text(),model:now.model,warnings:r.warnings};};
 if(dwf)on(dwf,'click',async()=>{try{const {openDwfExport}=await import('../popups/index.js');if(closed)return;closeDwf?.();closeDwf=openDwfExport({getComponents,getSolidSnapshot,getSelectionIds,getDrawing,getUxml:uxmlText,projectName:()=>client.name,download,status,start:{el,select,ownWorkspaceDialog,namedMaterial,OVERLAYS,shownParts,buildMarks}});}catch(e){if(!closed)status('DWF export could not be started: '+e.message,'error');}});
 listeners.push(()=>closeDwf?.());
 listeners.push(addSteelExport(lafea,{getModel:()=>engine.getState().model,getSelectedId,download,status}));
 const getSelectionIds=()=>{const shared=globalThis.__viewerShell?.getSharedSelection?.();if(Array.isArray(shared)&&shared.length)return shared.filter(Boolean);const single=getSelectedId?.();return single?[single]:[];};
 const isoBtn=document.createElement('button');isoBtn.className='hifi-btn';isoBtn.type='button';isoBtn.textContent='Isometric Studio (Popup)…';isoBtn.id='hifi-btn-iso-studio';
 const planBtn=document.createElement('button');planBtn.className='hifi-btn';planBtn.type='button';planBtn.textContent='Plan Drawing Studio (Popup)…';planBtn.id='hifi-btn-plan-studio';
 const exportMenu=document.getElementById('hifi-menu-export'),popupAnchor=document.getElementById('hifi-btn-export-steel')||lafea;
 if(exportMenu&&popupAnchor.parentElement===exportMenu){popupAnchor.insertAdjacentElement('afterend',isoBtn);isoBtn.insertAdjacentElement('afterend',planBtn);}
 else if(exportMenu){exportMenu.append(isoBtn,planBtn);}
 else{lafea.insertAdjacentElement('afterend',isoBtn);isoBtn.insertAdjacentElement('afterend',planBtn);}
 let closeIsoPopup=null,closePlanPopup=null;
 on(isoBtn,'click',async()=>{try{const {openIsoStudioPopup}=await import('../popups/index.js');if(closed)return;closeIsoPopup?.();const handle=await openIsoStudioPopup({getComponents,getSolidSnapshot,getSelectionIds,projectName:()=>client.name,ownWorkspaceDialog,status});if(closed){handle?.close?.();return;}closeIsoPopup=handle?.close||null;}catch(e){if(!closed)status('ISO Studio could not be opened: '+e.message,'error');}});
 on(planBtn,'click',async()=>{try{const {openPlanStudioPopup}=await import('../popups/index.js');if(closed)return;closePlanPopup?.();const handle=await openPlanStudioPopup({getExportSnapshot,getSelectionIds,projectName:()=>client.name,ownWorkspaceDialog,status});if(closed){handle?.close?.();return;}closePlanPopup=handle?.close||null;}catch(e){if(!closed)status('Plan Studio could not be opened: '+e.message,'error');}});
 listeners.push(()=>{closeIsoPopup?.();closePlanPopup?.();isoBtn.remove();planBtn.remove();});
 const disposeEquipment=attachEquipmentWorkspace(document.getElementById('hifi-btn-equipment-3d'),engine,{activate:()=>{if(!switchPiping())return false;onEquipmentView?.();return true;},isCurrent:()=>!closed&&!isCadActive(),getSelectedId,select:onEquipmentSelect,fit:onEquipmentFit,exportLafea:id=>disposeLafea.openForSelection(id),status});
 listeners.push(disposeEquipment);
 const disposeDiagnostics=attachDiagnosticsPanel(document.getElementById('hifi-btn-engineering-diagnostics'),engine,scheduler,getSolidSnapshot,runtimeSettings,onSelectContactSource,onFocusClearance);
 const disposeInventory=attachInventoryPanel(document.getElementById('hifi-btn-engineering-inventory'),engine,scheduler,status,runtimeSettings);
 listeners.push(attachExportReview(document.getElementById('hifi-check-anchor')||save,{engine,isCadActive,download,catalogueResolver,
  getStamp:()=>({id:client.projectId,name:client.name,revision:engine.getModelRevision(),workspace:client.workspace||null}),
  getClearanceEvidence:(model,revision)=>disposeDiagnostics.evidence?.(model,revision),
  getInventory:(model,options)=>disposeInventory.report(model,options),
  prepareArtifact:(format,model,{signal})=>{
   if(model!==engine.getState().model)throw Error('Refresh checks for the current revision');
   if(format==='PROJECT')return client.serialize(engine.getState()).then(text=>({text,mime:'application/json'}));
   return client.exportFile(format.toLowerCase(),{...getExportSnapshot(),model,workspace:client.workspace,
    projectName:client.name,policy:runtimeSettings?.get()},{signal,parts:format==='PCF'});
  }}));
 const unsubscribe=engine.subscribe(state=>{if(state.model.routes?.length||state.model.components?.length||state.model.guides?.length||state.model.reference||state.model.projectDefaults||state.model.propertySchema||state.model.materials||active||client.latest)client.sync(state);onChange?.();});
 return {projectName:()=>client.name,renameProject,saveProject,serializeProject,markFiled,openProject,newProject:()=>restore({project:createProject(blank,'New model',client.workspace)}),workspace:()=>client.workspace||DEFAULT_WORKSPACE,
  // The model is left alone: only the project's own setting and its recovery copy change.
  setWorkspace(id){const next=workspaceName(id);if(next===client.workspace)return;client.workspace=next;if(client.latest)client.sync(engine.getState());onChange?.();},isModelDirty,hasUnsavedRecovery:()=>!closed&&(hasUnsavedEngineeringRecovery(engine.getState(),client.saved,opened)||client.name!==filedName&&client.name!==client.saved?.name),restoreProject:restore,encodeGlbProject:(buffer,state)=>client.embedGlb(buffer,client.workspace?{...state,workspace:client.workspace}:state),readGlbProject:buffer=>client.readGlb(buffer),isPiping:()=>active&&!isCadActive(),export:exportNative,dispose(){closed=true;epoch++;unsubscribe();listeners.forEach(fn=>fn());disposeProjectDefaults();disposePropertySchema();disposeMaterials();releaseSettings?.();settings.remove();disposeSettings();disposeInventory();disposeDiagnostics();client.dispose();}};
}
