// Scene geometry is metres / Y-up. Editor body pose is mm / Z-up.
// Preview touches only the picked live mesh; commit remains a model transaction.
import * as THREE from 'three';
import {scenePoint,modelPoint,modelDirection} from '../core/engineering/scene-axes.js';
import {pickGenericAssemblyBody} from './generic-assembly-mesh.js';
const xyz=a=>({x:a[0],y:a[1],z:a[2]});
const triple=p=>[p.x,p.y,p.z];
const finite=a=>a.every(Number.isFinite);
const vector=p=>new THREE.Vector3(p.x,p.y,p.z);
export function canvasModelPoint(renderer,canvas,event,anchorMm=null){
 const b=canvas.getBoundingClientRect(),a=anchorMm?scenePoint(xyz(anchorMm)):null;
 const p=renderer.pickViewPlane?.((event.clientX-b.left)/b.width*2-1,1-(event.clientY-b.top)/b.height*2,a,{exactViewPlane:true});
 return p&&finite(triple(p))?triple(modelPoint(p)):null;
}
export function startBodyGesture({renderer,canvas,uid,bodyId,occurrenceMm,pose,mode,complete,cancel,meshGroup=renderer._meshGroup}){
 const camera=renderer._camera,meshes=[];
 meshGroup?.traverseVisible(m=>{if(m.isMesh&&m.userData.geometryOccurrenceId===uid&&m.userData.geometryBodyId===bodyId)meshes.push({m,p:m.position.clone(),q:m.quaternion.clone()});});
 if(!camera||!meshes.length)throw Error('Selected body is not currently rendered');
 const world=pose.originMm.map((v,i)=>v+occurrenceMm[i]),pivot=vector(scenePoint(xyz(pose.originMm))),worldPivot=vector(scenePoint(xyz(world)));
 const oldTouch=canvas.style.touchAction;canvas.style.touchAction='none';
 let active=null,result=null,retired=false;
 function restore(){for(const {m,p,q} of meshes){m.position.copy(p);m.quaternion.copy(q);}renderer.invalidatePresentation?.();}
 function retire(){if(retired)return;retired=true;if(active&&canvas.hasPointerCapture?.(active.id))canvas.releasePointerCapture(active.id);
  for(const [type,fn] of listeners)canvas.removeEventListener(type,fn,true);
  canvas.style.touchAction=oldTouch;restore();}
 function consume(e){e.preventDefault();e.stopImmediatePropagation();}
 function down(e){if(e.button!==0||active)return;consume(e);const b=canvas.getBoundingClientRect(),x=(e.clientX-b.left)/b.width*2-1,y=1-(e.clientY-b.top)/b.height*2;
  if(pickGenericAssemblyBody(renderer,uid,x,y,meshGroup)!==bodyId){cancel('Start the gesture on the selected visible body');return;}
  const point=canvasModelPoint(renderer,canvas,e,world),c=worldPivot.clone().project(camera),center=[b.left+(c.x+1)*b.width/2,b.top+(1-c.y)*b.height/2],angle=Math.atan2(center[1]-e.clientY,e.clientX-center[0]);
  if(!point){cancel('No view-plane intersection');return;}
  active={id:e.pointerId,point,center,angle,axis:camera.getWorldDirection(new THREE.Vector3()).negate().normalize()};canvas.setPointerCapture?.(e.pointerId);
 }
 function move(e){if(!active||e.pointerId!==active.id)return;consume(e);
  const p=canvasModelPoint(renderer,canvas,e,world);if(!p)return;
  if(mode==='move'){
   const d=p.map((v,i)=>v-active.point[i]);result={...pose,originMm:pose.originMm.map((v,i)=>v+d[i])};
   const delta=vector(scenePoint(xyz(d)));for(const {m,p} of meshes)m.position.copy(p).add(delta);
  }else{
   const angle=Math.atan2(active.center[1]-e.clientY,e.clientX-active.center[0])-active.angle;
   const q=new THREE.Quaternion().setFromAxisAngle(active.axis,angle),axisModel=modelDirection(active.axis),qm=new THREE.Quaternion().setFromAxisAngle(vector(axisModel),angle);
   result={...pose,basis:Object.fromEntries(Object.entries(pose.basis).map(([k,v])=>[k,vector(xyz(v)).applyQuaternion(qm).toArray()]))};
   for(const {m,p,q:original} of meshes){m.position.copy(p).sub(pivot).applyQuaternion(q).add(pivot);m.quaternion.copy(q).multiply(original);}
  }
  renderer.invalidatePresentation?.();
 }
 function up(e){if(!active||e.pointerId!==active.id)return;consume(e);move(e);const next=result;retire();if(next)complete(next);else cancel('No pose change');}
 function lost(e){if(active&&e.pointerId===active.id&&!retired)cancel('Gesture cancelled; original pose retained');}
 const listeners=[['pointerdown',down],['pointermove',move],['pointerup',up],['pointercancel',lost],['lostpointercapture',lost]];
 for(const [type,fn] of listeners)canvas.addEventListener(type,fn,{capture:true,passive:false});
 return retire;
}
