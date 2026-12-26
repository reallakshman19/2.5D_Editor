import * as THREE from 'three';
import {EngineeringCameraRevision} from './engineering-camera-revision.js';
import {RUNTIME_SETTINGS} from '../../core/engineering/runtime-settings.js';

// Use fixed-size screen buckets to keep tests local when many annotations share a view.
class DimensionLabelRectangles{
 constructor(){this.buckets=new Map();}
 keys(r){
  const keys=[];
  for(let y=Math.floor(r.top/64);y<=Math.floor(r.bottom/64);y++){
   for(let x=Math.floor(r.left/64);x<=Math.floor(r.right/64);x++)keys.push(x+','+y);
  }
  return keys;
 }
 intersects(r){
  return this.buckets.size>0&&this.keys(r).some(key=>this.buckets.get(key)?.some(b=>r.left<b.right&&r.right>b.left&&r.top<b.bottom&&r.bottom>b.top));
 }
 add(r){
  for(const key of this.keys(r)){
   if(!this.buckets.has(key))this.buckets.set(key,[]);
   this.buckets.get(key).push(r);
  }
 }
}

// Support labels are presentation-only. Retain each authored CSS2DObject,
// mount only the visible screen-cell representatives, and always preserve
// explicit message labels. No engineering records are changed.
export class EngineeringLabelPublication{
 constructor(group){this.group=group;this.supports=new Map();this.lines=new Map();this.dimensions=new Map();this.active=new Set();this.camera=new EngineeringCameraRevision();this.dirty=true;this.policy=null;this.stats={passes:0,skipped:0,scanned:0,mounted:0,dimensionLabelsHidden:0};}
 // WT-01 E-18: route line labels are thinned the same way, after the support labels.
 add(id,label,type){
  const map=type==='PIPE'?this.lines:type==='SUPPORT'?this.supports:label.userData.dimensionStatus?this.dimensions:null;
  if(map&&label.isCSS2DObject){map.set(id,label);this.active.add(label);}
  this.dirty=true;
 }
 remove(id){for(const map of [this.dimensions,this.supports,this.lines]){const label=map.get(id);if(label){map.delete(id);this.active.delete(label);}}this.dirty=true;}
 invalidate(){this.dirty=true;}
 clear(dispose){for(const map of [this.dimensions,this.supports,this.lines]){for(const label of map.values())if(label.parent!==this.group)dispose(label);map.clear();}this.active.clear();this.camera.invalidate();this.dirty=true;this.policy=null;this.stats.mounted=0;this.stats.dimensionLabelsHidden=0;}
 update(renderer,protectedIds,overview=false){
  const dedicated=!renderer._isCadMode&&!renderer.hasPipingOverlays()&&renderer._lastDomain?.name==='piping';
  const camera=renderer._camera,w=renderer._lastViewportW,h=renderer._lastViewportH,visible=this.group.visible;
  const spacing=renderer._engineeringSettings?.get().supportLabelSpacingPx??RUNTIME_SETTINGS.supportLabelSpacingPx.initial;
  const nativeStatic=renderer._isCadMode&&renderer._independentViewport&&renderer._externalOverlays?.size===0;
  const protectedOnly=overview&&dedicated&&spacing>0;
  const previous=this.policy,changed=!previous||previous.dedicated!==dedicated||previous.nativeStatic!==nativeStatic||previous.w!==w||previous.h!==h||previous.visible!==visible||previous.spacing!==spacing||previous.protectedOnly!==protectedOnly||previous.ids.size!==protectedIds.size||[...protectedIds].some(id=>!previous.ids.has(id));
  if((dedicated||nativeStatic)&&!this.dirty&&!changed&&!this.camera.changed(camera)){this.stats.skipped++;return false;}
  this.camera.capture(camera);this.policy={dedicated,nativeStatic,w,h,visible,spacing,protectedOnly,ids:new Set(protectedIds)};this.dirty=false;
  const next=new Set(),cells=new Set(),v=new THREE.Vector3(),rectangles=new DimensionLabelRectangles();
  this.stats.dimensionLabelsHidden=0;
  this.group.updateWorldMatrix(true,false);
  if(!dedicated){for(const map of [this.dimensions,this.supports,this.lines])for(const label of map.values())next.add(label);}
  else if(visible&&w&&h){
   const project=label=>{
    if(!label.visible)return false;
    v.copy(label.position).applyMatrix4(this.group.matrixWorld).project(camera);
    return [v.x,v.y,v.z].every(n=>Number.isFinite(n)&&Math.abs(n)<=1);
   };
   const bounds=(label,font,height)=>{
    const x=(v.x+1)*w/2,y=(1-v.y)*h/2,half=(String(label.element.textContent||'').length*font+8)/2;
    return {left:x-half,right:x+half,top:y-height/2,bottom:y+height/2};
   };
   const dimension=(label,selected)=>{
    if(!project(label))return;
    const font=parseFloat(label.element.style.fontSize)||10,r=bounds(label,font*.6,font*1.15+6);
    if(selected||!rectangles.intersects(r)){rectangles.add(r);next.add(label);}
    else this.stats.dimensionLabelsHidden++;
   };
   const ordinary=(label,selected)=>{
    if(spacing===0){next.add(label);return;}
    if(!project(label))return;
    // WT-01 E-18: a label holds every cell its text spans, so a wide line label can't overlap a support tag.
    const r=bounds(label,6.5,14),row=Math.floor((1-v.y)*h/2/spacing),keys=[];
    for(let c=Math.floor(r.left/spacing);c<=Math.floor(r.right/spacing);c++)keys.push(c+','+row);
    if(selected||!rectangles.intersects(r)&&!keys.some(k=>cells.has(k))){
     next.add(label);for(const k of keys)cells.add(k);
     if(selected)rectangles.add(r);
    }
   };
   // Selected and hovered labels always show. Broken references precede ordinary dimensions.
   for(const id of protectedIds){
    const label=this.dimensions.get(id),other=this.supports.get(id)??this.lines.get(id);
    if(label)dimension(label,true);else if(other)ordinary(other,true);
   }
   const drawingOrder=[...this.dimensions].filter(([id])=>!protectedIds.has(id)).sort(([a,x],[b,y])=>
    Number(y.userData.dimensionStatus==='BROKEN')-Number(x.userData.dimensionStatus==='BROKEN')||a.localeCompare(b));
   for(const [,label] of drawingOrder)dimension(label,false);
   if(!protectedOnly){
    for(const map of [this.supports,this.lines])for(const [id,label] of map)if(!protectedIds.has(id))ordinary(label,false);
    this.stats.scanned+=this.supports.size+this.lines.size;
   }else this.stats.scanned+=protectedIds.size;
  }
  for(const label of this.active)if(!next.has(label))this.group.remove(label);
  for(const label of next)if(label.parent!==this.group)this.group.add(label);
  this.active=next;this.stats.mounted=next.size;this.stats.passes++;
  renderer._css2dRenderer?.render?.(dedicated?this.group:renderer._scene,camera);
  return true;
 }
}
