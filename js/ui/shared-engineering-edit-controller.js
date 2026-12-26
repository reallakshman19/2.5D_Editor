import {isRoomPart} from '../../core/engineering/shape-solid.js';
import {openEngineeringAnnotation} from './engineering-annotation-editor.js';
import {openAssociativeDimension} from './associative-dimension-editor.js';
import {ASSOCIATIVE_DIMENSION} from '../../core/engineering/associative-dimension.js';
import {openGuideCreateEditor} from './engineering-guide-create-editor.js';
import {openGuideMoveEditor} from './engineering-guide-move-editor.js';
import {captureGeometrySource} from '../../editor/catalogue-source-custody.js';
import {createIndependentEngineeringEditor} from './three-edit-engineering-editor.js';
import {openThreeEditScopeEditor} from './three-edit-scope-editor.js';
import {appendEngineeringAttachmentEditor} from './engineering-attachment-editor.js';
import {openThreeEditCatalogueInsertion} from './three-edit-catalogue-insert.js';
import {openTopoFix} from './three-edit-topofix.js';
import {openThreeEditReplacement} from './three-edit-replacement-preview.js';
import {appendThreeEditProfileEditor} from './three-edit-profile-editor.js';
import {isVisualRouteCorner} from '../../core/engineering/visual-route-corner.js';
// Common engineering command UI adapter. Each view supplies its renderer and
// selected source owner; all commits use the existing ordered route engine.
export function createSharedEngineeringEditController({stage,renderer,getEngine,getSelected,getSourceContext,active,status,onChange,onClose,onAttachmentChange,querySpatial,getReferenceRoot,getVisibleComponents,onCatalogue,onSolid}){
 // Viewer owns a shared layout slot; independent 3D retains its own viewport host.
 const dock=stage.closest('#hifi-viewer-stage')?.querySelector('#hifi-stage-top-left')||null,formHost=dock||stage;
 let endpoint=null,dispose=null,box=null,current=null,scopeSession=null,attachmentOpen=false;
 const isOpen=()=>Boolean(current||scopeSession||box||dispose);
 let sessionEpoch=0;
 const close=()=>{sessionEpoch++;const wasOpen=isOpen(),wasAttachment=attachmentOpen;attachmentOpen=false;scopeSession=null;current=null;dispose?.();dispose=null;box?.remove();box=null;endpoint?.clearNetworkPreview();if(wasAttachment)onAttachmentChange?.();if(wasOpen)onClose?.();};
 const refresh=()=>{if(current&&!current()){close();return;}endpoint?.refresh();};
 function open(component,operation='endpoint',initialIntent=null){
  if(onSolid&&isRoomPart(component)&&!operation.startsWith('annotation-')&&operation!=='topofix'){close();onSolid(operation);return;}
  close();if((!component&&!['topofix','guide-create','annotation-create'].includes(operation))||!active())throw Error('Select an editable engineering component');
  const e=getEngine(),base=e.getState().model,modelWide=operation==='topofix',basis=captureGeometrySource(getSourceContext),epoch=sessionEpoch,isCurrent=()=>epoch===sessionEpoch&&active()&&getEngine()===e&&(modelWide||basis?.isCurrent()&&getSelected()?.id===component?.id&&e.getState().model===base);
  current=isCurrent;const result=r=>status(r.message,r.kind),changed=()=>{close();onChange?.();};
  endpoint??=createIndependentEngineeringEditor({host:formHost,stage,renderer,getEngine,getSelected,getSourceContext,active,status,onChange:changed,onClose:close,getReferenceRoot,getVisibleComponents});
  if(component?.type==='STEEL-MEMBER'&&!operation.startsWith('annotation-')&&!operation.startsWith('guide-')&&operation!=='topofix'){dispose=endpoint.open(component,operation,initialIntent);return;}
  if(operation==='move')operation=component.type==='SUPPORT'?'attachment':'connected';
  if(['endpoint','connected','branch','rotate','reroute'].includes(operation)){dispose=endpoint.open(component,operation,initialIntent);return;}
  box=document.createElement('div');box.className='designer-context-menu shared-engineering-edit-panel';box.dataset.geometryControls='true';box.setAttribute('aria-label','Shared geometry edit');if(!dock)Object.assign(box.style,{top:'12px',left:'12px',maxHeight:'calc(100% - 24px)',overflow:'auto'});formHost.append(box);
  const cancel=document.createElement('button');cancel.type='button';cancel.textContent='Close geometry edit';cancel.onclick=close;box.append(cancel);
  const host=document.createElement('div');box.append(host);
  const onPreview=(before,prepared,routeId)=>endpoint.previewNetwork(before,prepared,routeId),onClear=()=>endpoint.clearNetworkPreview();
  try{
   const dimensionCreation=operation==='annotation-create'&&['DIM_LINEAR','DIM_ALIGNED',ASSOCIATIVE_DIMENSION].includes(initialIntent?.kind);
   const staticIntent=initialIntent?.kind===ASSOCIATIVE_DIMENSION?{...initialIntent,kind:'DIM_LINEAR'}:initialIntent;
   if(operation==='guide-dimension'||dimensionCreation&&e.getRuntimeSettings?.()?.vesselAndDimensionAuthoring!==0){
    const options={isCurrent,onChange:changed,onResult:result,initialIntent,renderer,stage,querySpatial,selected:component};
    const edit=operation==='guide-dimension';
    const openStatic=edit?null:()=>{dispose?.();dispose=openEngineeringAnnotation(host,e,{...options,initialIntent:staticIntent});};
    dispose=openAssociativeDimension(host,e,{...options,guideId:edit?component.id:null,openStatic});scopeSession={basis};
   }
   else if(operation==='annotation-create'){dispose=openEngineeringAnnotation(host,e,{isCurrent,onChange:changed,onResult:result,initialIntent:staticIntent});scopeSession={basis};}
   else if(operation==='guide-create'){dispose=openGuideCreateEditor(host,e,{isCurrent,onChange:changed,onResult:result,initialIntent});scopeSession={basis};}
   else if(operation.startsWith('guide-')){dispose=openGuideMoveEditor(host,component,e,{isCurrent,onChange:changed,onResult:result,initialIntent,operation});scopeSession={basis};}
   else if(operation==='copy'||operation==='delete'){dispose=openThreeEditScopeEditor(host,component,e,operation,{isCurrent,onPreview,onClear,onChange:changed,onResult:result,onCancel:close,initialIntent});scopeSession={basis};}
   else if(operation==='attachment'){dispose=appendEngineeringAttachmentEditor(host,component,e,{isCurrent,onPreview,onChange:changed,onResult:result,querySpatial,initialIntent});if(!host.children.length)throw Error('No editable attachment for this selection');scopeSession={basis};attachmentOpen=true;onAttachmentChange?.();}
   else if(operation==='profile'){dispose=appendThreeEditProfileEditor(host,component,e,{isCurrent,status,onPreview:c=>endpoint.previewProfile(c),onClear,onChange:changed,onCancel:close,initialIntent,onCatalogue})||null;if(!dispose)throw Error('No editable authored profile');scopeSession={basis};}
   else if(operation==='catalogue-insert'){dispose=openThreeEditCatalogueInsertion(host,initialIntent.row,component,e,{isCurrent,status,onChange:changed,onCancel:close,onPreview,stage,renderer,initialIntent});scopeSession={basis};}
   else if(operation==='catalogue-replace'){dispose=openThreeEditReplacement(host,initialIntent.payload,component,e,{isCurrent,status,onChange:changed,onCancel:close,onPreview,onClear,initialIntent});scopeSession={basis};}
   else if(operation==='topofix'){dispose=openTopoFix(host,e,{isCurrent,initialIntent,onChange,onResult:result,onFocus:ids=>renderer.highlightEntityIds(ids.length?ids:(getSelected()?[getSelected().id]:[])),onPreview:(before,r,routeId)=>routeId||r.removedRouteIds?.length?onPreview(before,r,routeId||r.removedRouteIds[0]):onClear()});scopeSession={engine:e,modelWide:true};}
   else throw Error('Unknown geometry edit '+operation);
  }catch(err){close();throw err;}
 }
 return {open,close,refresh,isOpen,isAttachmentOpen:()=>attachmentOpen,isAcquiring:()=>Boolean(endpoint?.isAcquiring()),captureDraft:()=>{if(scopeSession){const intent=dispose?.captureIntent?.();return intent?scopeSession.modelWide?captureGeometrySource(getSourceContext)?.draft(intent)||null:scopeSession.basis?.draft(intent)||null:null;}return endpoint?.captureDraft()||null;},destroy(){close();endpoint?.destroy();endpoint=null;}};
}
/** The operations a part offers, as [label, operation]. */
export const sharedGeometryActions=component=>isVisualRouteCorner(component)?component.metadata?.source?.nodeId?[['Place elbow','elbow']]:[]:isRoomPart(component)?[['Move','move'],['Rotate','rotate'],['Copy','copy'],...(component.geometry?.kind==='WALL'?[['Stretch','stretch'],['Add opening','opening']]:[]),['Scale','scale'],['Array','array'],['Material','material'],['Delete','delete']]:component.type==='GUIDE'?component.metadata?.dimensionAssociation?[['Edit dimension references','guide-dimension'],['Style','guide-style'],['Delete','delete']]:[['Move','guide-move'],['Rotate','guide-rotate'],['Copy','guide-copy'],['Scale','guide-scale'],['Mirror','guide-mirror'],['Array','guide-array'],['Style','guide-style'],['Delete','delete']]:component.type==='STEEL-MEMBER'?[['Move','move'],['Stretch','stretch'],['Length','length'],['Rotate','rotate'],['Copy','copy'],['Cut back ends','fit'],['Delete','delete']]:component.type==='PIPE'?[['Move','move'],['Rotate','rotate'],['Copy','copy'],['Delete','delete'],['Edit endpoint','endpoint'],['Reroute','reroute'],['Edit attachment','attachment'],['Edit profile','profile']]:[['Delete','delete'],['Edit attachment','attachment'],...(component.type==='SUPPORT'&&!component.metadata?.vesselMount?[['Move','move']]:[]),['Edit profile','profile']];
export function appendSharedGeometryActions(host,component,open){
 const bar=document.createElement('div');bar.className='shared-geometry-actions';bar.setAttribute('aria-label','Common geometry commands');
 for(const [label,operation] of sharedGeometryActions(component)){const b=document.createElement('button');b.type='button';b.className='hifi-btn';b.textContent=label;b.onclick=()=>open(component,operation);bar.append(b);}
 host.prepend(bar);return bar;
}
