import {topofixPortModel} from '../../core/engineering/topofix-port-audit.js';
import {sourceFeatureRows,rankSourceFeatures,eligibleSourceFeatures,sourceNdcToCss} from '../../editor/shared-source-feature-snap.js';
import {steelPointFeatures} from '../../core/engineering/steel-joints.js';
import {toThree} from '../../geometry/pipe-geometry.js';
const sourceCache=new WeakMap();
// Explicit pick mode: preserve the live form, expose the canvas and show exact source markers.
export function createEngineeringFeaturePicker({stage,renderer,getModel,getVisibleComponents}){
 const canvas=renderer._renderer.domElement;let request=null,pressed=null,consumeClick=false,previousCursor='',markers=null,banner=null;
 const stop=e=>{e.preventDefault();e.stopImmediatePropagation();};
 const visibleOwners=()=>getVisibleComponents?new Set(getVisibleComponents().map(c=>c.id)):null;
 function features(model){let list=sourceCache.get(model);if(!list){list=sourceFeatureRows(topofixPortModel(model));sourceCache.set(model,list);}return list;}
 // Steel edits may also pick steel ends and midpoints; pipe edits keep to pipe ports.
 const offered=(model,steel)=>steel?[...features(model),...steelPointFeatures(model.routes)]:features(model);
 function clearPresentation(){banner?.remove();banner=null;if(markers){renderer.removeOverlayGroup(markers);renderer._disposeObjectTree(markers);markers=null;renderer.invalidatePresentation();}}
 function finish(reason){const r=request;request=null;pressed=null;if(r){canvas.style.cursor=previousCursor;clearPresentation();r.onFinish?.(reason);}return r;}
 function cancel(){finish('cancelled');}
 function start(options){
  cancel();const model=getModel();if(!model)throw Error('No engineering source');if(!Number.isFinite(options.aperture)||options.aperture<=0)throw Error('Enter a positive snap aperture in CSS pixels');
  const list=eligibleSourceFeatures(offered(model,options.steel),options.anchor,options.plane,visibleOwners());if(!list.length)throw Error('No source features on the selected working plane');
  request={...options,model};previousCursor=canvas.style.cursor;
  try{
   const T=renderer.getThree();markers=new T.Group();markers.name='shared-source-feature-markers';markers.userData.featureCount=list.length;
   for(const role of ['ports','midpoints']){const points=list.filter(f=>(f.role==='MIDPOINT')===(role==='midpoints')).map(f=>toThree(f.point));if(!points.length)continue;const mesh=new T.Points(new T.BufferGeometry().setFromPoints(points),new T.PointsMaterial({color:role==='ports'?0xf59e0b:0x67e8f9,size:6,sizeAttenuation:false,depthTest:false,depthWrite:false}));mesh.raycast=()=>{};mesh.renderOrder=1003;markers.add(mesh);}
   renderer.addOverlayGroup(markers);banner=document.createElement('div');banner.className='shared-source-pick-banner';banner.dataset.geometryControls='true';banner.setAttribute('role','region');banner.setAttribute('aria-label','Source feature acquisition');const text=document.createElement('span');text.textContent=options.steel?'Pick an amber end or a cyan midpoint':'Pick amber port or cyan midpoint · '+list.length+' source features';const close=document.createElement('button');close.type='button';close.textContent='Cancel source pick';close.onclick=e=>{stop(e);cancel();};banner.append(text,close);for(const name of ['pointerdown','pointerup','click','dblclick','contextmenu'])banner.addEventListener(name,e=>e.stopPropagation());stage.append(banner);canvas.style.cursor='crosshair';options.onStart?.();renderer.invalidatePresentation();
  }catch(e){finish('cancelled');throw e;}
 }
 function down(e){consumeClick=false;if(!request||e.target!==canvas||e.button!==0)return;pressed={id:e.pointerId,x:e.clientX,y:e.clientY};stop(e);}
 function up(e){if(!request||!pressed||pressed.id!==e.pointerId)return;const r=request,p=pressed;stop(e);consumeClick=true;finish('picked');try{if(getModel()!==r.model||!r.live())throw Error('Source changed; pick again');if(Math.hypot(p.x-e.clientX,p.y-e.clientY)>4)throw Error('Click a source feature without dragging');const rect=canvas.getBoundingClientRect(),cam=renderer._camera;cam.updateMatrixWorld(true);const project=q=>{const world=toThree(q),ndc=world.clone().project(cam),depth=-world.clone().applyMatrix4(cam.matrixWorldInverse).z;return sourceNdcToCss(ndc,rect.width,rect.height,depth,cam.isPerspectiveCamera);};r.onCandidates(rankSourceFeatures(offered(r.model,r.steel),{x:e.clientX-rect.left,y:e.clientY-rect.top},r.aperture,project,r.anchor,r.plane,visibleOwners()));}catch(err){r.onError(err.message);}}
 function click(e){if(consumeClick){consumeClick=false;if(e.target===canvas)stop(e);}}
 function key(e){if(request&&e.key==='Escape'){stop(e);cancel();}}
 const listeners=[['pointerdown',down],['pointerup',up],['pointercancel',cancel],['click',click]];for(const [n,h] of listeners)stage.addEventListener(n,h,true);document.addEventListener('keydown',key,true);
 return {start,cancel,isArmed:()=>Boolean(request),destroy(){cancel();for(const [n,h] of listeners)stage.removeEventListener(n,h,true);document.removeEventListener('keydown',key,true);}};
}
