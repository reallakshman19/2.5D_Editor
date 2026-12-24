import {orderedSelection} from '../../../core/selection/shared-geometry-selection.js';
import {projectPreciseCadPoint} from '../../renderer/cad-camera-fit.js';
import {makeNativeCommand,constrainedDelta,readNumber,nudgeDelta} from './three-edit-intent.js';
import {axisDirection,isTopologyEditTextControl} from './aa3-interaction-keys.js';
import {createThreeEditPreview} from './three-edit-preview.js';
import {attachNativeGizmo} from './three-edit-gizmo.js';
import {createSpatialSnapIndex} from '../../../core/geometry/cad-spatial-snap-index.js';
import {SPATIAL_SNAP_KINDS} from '../../../core/geometry/cad-spatial-snap-features.js';
export function createNativeEditControls({host,canvas,renderer,getSession,selection,commit,status,active,onEngaged}){
 const n=(t,s)=>{const x=document.createElement(t);if(s!==undefined)x.textContent=s;return x;},preview=createThreeEditPreview(renderer),fieldset=n('fieldset'),legend=n('legend','Native transform · WCS');fieldset.className='common-native-wcs';fieldset.append(legend);host.append(fieldset);
 const select=(label,values,parent=fieldset)=>{const w=n('label',label),x=n('select');x.setAttribute('aria-label',label);for(const v of values){const o=n('option',v);o.value=v;x.append(o);}w.append(x);parent.append(w);return x;};
 const num=(label,value='',parent=fieldset)=>{const w=n('label',label),x=n('input');x.type='number';x.step='any';x.value=value;x.setAttribute('aria-label',label);w.append(x);parent.append(w);return x;};
 const button=(label,fn,parent=fieldset)=>{const b=n('button',label);b.type='button';b.className='hifi-btn';b.onclick=async()=>{try{await fn();}catch(e){if(active())status(e.message);}};parent.append(b);return b;};
 // The handles of this panel show only for a command chosen here; otherwise the selection bar has its own.
 let engaged=false,kind='move',prepared=null,index=null,enabled=true,draftBasis=null,staleDraft=false,busy=false;
 const deltaBox=n('div'),rotBox=n('div');fieldset.append(deltaBox,rotBox);
 const lock=select('Axis lock',['XYZ','X','Y','Z','XY','XZ','YZ'],deltaBox),delta=Object.fromEntries(['x','y','z'].map(k=>[k,num('Δ'+k.toUpperCase(),'0',deltaBox)]));
 const axis=select('Rotation axis',['X','Y','Z'],rotBox),pivot=Object.fromEntries(['x','y','z'].map(k=>[k,num('Pivot '+k.toUpperCase(),'',rotBox)])),angle=num('Angle (deg)','',rotBox);
 const details=n('details');details.append(n('summary','Snap and precision'));fieldset.append(details);
 const nudge=num('Keyboard nudge increment','',details),grid=num('Grid spacing','',details),aperture=num('Snap aperture (px)','',details),snapType=select('Snap feature',['All',...SPATIAL_SNAP_KINDS],details);
 const sessionProxy={get document(){return getSession()?.document;},hasDocument:()=>Boolean(getSession()?.hasDocument()),selectionManager:selection};
 const selectedIds=()=>orderedSelection(selection.getIds(),selection.primaryId);
 const context=()=>{const s=getSession(),ids=selectedIds();return s?.hasDocument()&&ids.length?{engine:s,model:s.document,revision:s.document.revision,componentId:ids.at(-1),selectionIds:[...ids]}:null;};
 const sameBasis=(a,b)=>Boolean(a&&b&&a.engine===b.engine&&a.model===b.model&&a.revision===b.revision&&a.componentId===b.componentId&&a.selectionIds.length===b.selectionIds.length&&a.selectionIds.every((id,i)=>id===b.selectionIds[i]));
 function clear(){prepared=null;preview.clear();}
 function cancel(){clear();draftBasis=null;staleDraft=false;}
 function disengage(){if(!engaged)return;engaged=false;cancel();gizmo.hide();onEngaged?.();}
 function mark(){draftBasis=context();staleDraft=false;}
 function intent(){if(kind==='delete')return {kind};if(kind==='rotate')return {kind,pivot:Object.fromEntries(Object.entries(pivot).map(([k,i])=>[k,readNumber(i.value,k)])),axis:axisDirection(axis.value),angle:readNumber(angle.value,'angle')};return {kind,delta:constrainedDelta(Object.fromEntries(Object.entries(delta).map(([k,i])=>[k,i.value])),lock.value,grid.value.trim()?grid.value:null)};}
 function prepare(value=intent()){if(staleDraft)throw Error('Source or selection changed; choose the operation again or revise its inputs');const s=getSession(),ids=selectedIds();if(!s?.hasDocument())throw Error('Open a native DXF drawing');const command=makeNativeCommand(ids,value);command.validate(s.document);preview.show(s.renderModel,ids,value);prepared={document:s.document,revision:s.document.revision,ids:JSON.stringify(ids),command};mark();if(!engaged){engaged=true;onEngaged?.();}status('Preview — Apply to commit shared DXF history');}
 async function apply(){if(busy||!active())return;if(!prepared)prepare();const s=getSession();if(prepared.document!==s.document||prepared.revision!==s.document.revision||prepared.ids!==JSON.stringify(selectedIds())){clear();throw Error('Geometry or selection changed; preview again');}const command=prepared.command;disengage();busy=true;try{await commit(command);if(active())status('Applied to shared DXF document');}finally{busy=false;}}
 function resolve(d,drag){if(!aperture.value.trim())return null;const s=getSession(),px=readNumber(aperture.value,'aperture');if(px<=0)return null;if(index?.document!==s.document||index?.revision!==s.document.revision)index=createSpatialSnapIndex(s.document);
  const T=renderer.getThree(),cam=renderer._camera,rect=renderer._renderer.domElement.getBoundingClientRect(),p=drag.anchor.clone().add(d),depth=p.clone().sub(cam.position).dot(cam.getWorldDirection(new T.Vector3())),u=cam.isOrthographicCamera?(cam.top-cam.bottom)/cam.zoom/rect.height:2*Math.max(depth,1e-9)*Math.tan(cam.getEffectiveFOV()*Math.PI/360)/rect.height;
  const project=q=>{const v=projectPreciseCadPoint(T,cam,new T.Vector3(q.x,q.y,q.z));return {x:(v.x+1)*rect.width/2,y:(1-v.y)*rect.height/2};};
  const r=index.resolve({point:p,anchor:drag.anchor,lock:drag.mode,acquire:px*u,release:px*u,activeId:drag.activeId,exclude:selection.getIds(),kinds:snapType.value==='All'?SPATIAL_SNAP_KINDS:[snapType.value],project,maxPx:px});
  return {...r,delta:r.candidate?Object.fromEntries(['x','y','z'].map(k=>[k,r.candidate.point[k]-drag.anchor[k]])):null};
 }
 const gizmo=attachNativeGizmo({stage:canvas,renderer,session:sessionProxy,getOperation:()=>kind,isActive:()=>active()&&engaged&&enabled&&['move','copy','rotate'].includes(kind),getAnchor:()=>kind==='rotate'&&Object.values(pivot).every(x=>x.value.trim()&&Number.isFinite(Number(x.value)))?Object.fromEntries(Object.entries(pivot).map(([k,i])=>[k,Number(i.value)])):null,resolveSnap:(d,drag)=>{try{return resolve(d,drag);}catch(e){status(e.message);return null;}},onDelta:(d,mode)=>{try{lock.value=mode;for(const k of Object.keys(delta))delta[k].value=String(d[k]);prepare(intent());}catch(e){status(e.message);}},onRotation:(a,degrees,p)=>{try{axis.value=a;for(const k of Object.keys(pivot))pivot[k].value=String(p[k]);angle.value=String(degrees);prepare(intent());}catch(e){status(e.message);}},onCancel:cancel});
 const toggle=button('Hide gizmo',()=>{enabled=!enabled;toggle.textContent=enabled?'Hide gizmo':'Show gizmo';gizmo.refresh();});button('Preview',prepare);button('Apply',apply);button('Cancel',disengage);
 function operation(value,track=true){if(!['move','copy','rotate','delete'].includes(value))throw Error('Unknown native transform');kind=value;cancel();if(track){mark();engaged=true;onEngaged?.();}deltaBox.hidden=!['move','copy'].includes(kind);rotBox.hidden=kind!=='rotate';legend.textContent='Native '+kind+' · WCS';gizmo.refresh();}
 function keydown(e){
  if(!active()||isTopologyEditTextControl(e.target))return;
  if(e.key==='Escape'){disengage();e.preventDefault();return;}
  if(e.key==='Enter'&&prepared){e.preventDefault();void apply().catch(err=>{if(active())status(err.message);});return;}
  if(!['move','copy'].includes(kind)||!selection.getIds().length||!nudge.value.trim())return;
  try{const step=nudgeDelta(e.key,nudge.value);if(!step)return;e.preventDefault();lock.value='XYZ';for(const k of Object.keys(delta))delta[k].value=String((prepared?Number(delta[k].value)||0:0)+step[k]);prepare(intent());}catch(err){status(err.message);}
 }
 canvas.addEventListener('keydown',keydown);fieldset.addEventListener('input',()=>{clear();mark();});fieldset.addEventListener('change',()=>{clear();mark();});operation('move',false);
 const values=fields=>Object.fromEntries(Object.entries(fields).map(([k,i])=>[k,i.value]));
 function captureDraft(){const current=context();if(!sameBasis(draftBasis,current))return null;return {...current,intent:{operation:'native-transform',kind,lock:lock.value,delta:values(delta),axis:axis.value,pivot:values(pivot),angle:angle.value,nudge:nudge.value,grid:grid.value,aperture:aperture.value,snapType:snapType.value,enabled,previewed:Boolean(prepared)}};}
 function restoreDraft(d){if(d.operation!=='native-transform'||!context())throw Error('Select native geometry');operation(d.kind);lock.value=d.lock;axis.value=d.axis;for(const k of Object.keys(delta)){delta[k].value=d.delta[k];pivot[k].value=d.pivot[k];}angle.value=d.angle;nudge.value=d.nudge;grid.value=d.grid;aperture.value=d.aperture;snapType.value=d.snapType;enabled=Boolean(d.enabled);toggle.textContent=enabled?'Hide gizmo':'Show gizmo';mark();if(d.previewed)prepare();else status('Native draft continued from another view');gizmo.refresh();}
 return {operation,isEngaged:()=>engaged,captureDraft,restoreDraft,refresh(){if(draftBasis&&!sameBasis(draftBasis,context())){disengage();cancel();staleDraft=true;status('Source or selection changed; previous native preview cleared');}if(index?.document!==getSession()?.document)index=null;fieldset.hidden=!getSession()?.hasDocument();gizmo.refresh();},hide(){cancel();gizmo.hide();},destroy(){canvas.removeEventListener('keydown',keydown);cancel();gizmo.destroy();fieldset.remove();}};
}
