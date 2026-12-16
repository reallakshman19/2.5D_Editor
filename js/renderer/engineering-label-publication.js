import * as THREE from 'three';
import {EngineeringCameraRevision} from './engineering-camera-revision.js';
import {RUNTIME_SETTINGS} from '../../core/engineering/runtime-settings.js';

// Support labels are presentation-only. Retain each authored CSS2DObject,
// mount only the visible screen-cell representatives, and always preserve
// explicit message labels. No engineering records are changed.
export class EngineeringLabelPublication{
 constructor(group){this.group=group;this.supports=new Map();this.lines=new Map();this.active=new Set();this.camera=new EngineeringCameraRevision();this.dirty=true;this.policy=null;this.stats={passes:0,skipped:0,scanned:0,mounted:0};}
 // WT-01 E-18: route line labels are thinned the same way, after the support labels.
 add(id,label,type){if(['SUPPORT','PIPE'].includes(type)&&label.isCSS2DObject){(type==='PIPE'?this.lines:this.supports).set(id,label);this.active.add(label);}this.dirty=true;}
 remove(id){for(const map of [this.supports,this.lines]){const label=map.get(id);if(label){map.delete(id);this.active.delete(label);}}this.dirty=true;}
 invalidate(){this.dirty=true;}
 clear(dispose){for(const map of [this.supports,this.lines])for(const label of map.values())if(label.parent!==this.group)dispose(label);this.supports.clear();this.lines.clear();this.active.clear();this.camera.invalidate();this.dirty=true;this.policy=null;this.stats.mounted=0;}
 update(renderer,protectedIds){
  const dedicated=!renderer._isCadMode&&!renderer.hasPipingOverlays()&&renderer._lastDomain?.name==='piping';
  const camera=renderer._camera,w=renderer._lastViewportW,h=renderer._lastViewportH,visible=this.group.visible;
  const spacing=renderer._engineeringSettings?.get().supportLabelSpacingPx??RUNTIME_SETTINGS.supportLabelSpacingPx.initial;
  const nativeStatic=renderer._isCadMode&&renderer._independentViewport&&renderer._externalOverlays?.size===0;
  const previous=this.policy,changed=!previous||previous.dedicated!==dedicated||previous.nativeStatic!==nativeStatic||previous.w!==w||previous.h!==h||previous.visible!==visible||previous.spacing!==spacing||previous.ids.size!==protectedIds.size||[...protectedIds].some(id=>!previous.ids.has(id));
  if((dedicated||nativeStatic)&&!this.dirty&&!changed&&!this.camera.changed(camera)){this.stats.skipped++;return false;}
  this.camera.capture(camera);this.policy={dedicated,nativeStatic,w,h,visible,spacing,ids:new Set(protectedIds)};this.dirty=false;
  const next=new Set(),cells=new Set(),v=new THREE.Vector3();
  this.group.updateWorldMatrix(true,false);
  if(!dedicated||spacing===0){for(const map of [this.supports,this.lines])for(const label of map.values())next.add(label);}
  else if(visible&&w&&h){
   // Selected/hovered labels take precedence; keep all selected labels,
   // even if multiple selected objects occupy the same screen cell.
   const project=(id,label,protectedLabel)=>{
    if(!label.visible)return;
    v.copy(label.position).applyMatrix4(this.group.matrixWorld).project(camera);
    if(![v.x,v.y,v.z].every(Number.isFinite)||Math.abs(v.x)>1||Math.abs(v.y)>1||Math.abs(v.z)>1)return;
    // WT-01 E-18: a label holds every cell its text spans, so a wide line label can't overlap a support tag.
    const sx=(v.x+1)*w/2,row=Math.floor((1-v.y)*h/2/spacing),half=(String(label.element?.textContent||'').length*6.5+8)/2,keys=[];
    for(let c=Math.floor((sx-half)/spacing);c<=Math.floor((sx+half)/spacing);c++)keys.push(c+','+row);
    if(protectedLabel||!keys.some(k=>cells.has(k))){next.add(label);for(const k of keys)cells.add(k);}
   };
   for(const id of protectedIds){const label=this.supports.get(id)??this.lines.get(id);if(label)project(id,label,true);}
   for(const map of [this.supports,this.lines])for(const [id,label] of map)if(!protectedIds.has(id))project(id,label,false);
   this.stats.scanned+=this.supports.size+this.lines.size;
  }
  for(const label of this.active)if(!next.has(label))this.group.remove(label);
  for(const label of next)if(label.parent!==this.group)this.group.add(label);
  this.active=next;this.stats.mounted=next.size;this.stats.passes++;
  renderer._css2dRenderer?.render?.(dedicated?this.group:renderer._scene,camera);
  return true;
 }
}
