import {clone} from 'three/addons/utils/SkeletonUtils.js';
import {componentFromUserData} from '../../core/component-model.js';
import {glbReferenceBytes} from '../../core/engineering/glb-reference.js';
import {accelerateStaticReferencePicking} from './glb-reference-picking.js';
import {buildGlbReferenceDisplay} from './glb-reference-display.js';
export class GlbReferenceScene{
 constructor(renderer){this.renderer=renderer;this.root=null;this.display=null;this.sharedSource=null;this.visible=true;this.epoch=0;}
 index(){
  if(!this.root)return;
  const r=this.renderer;
  this.root.traverse(node=>{
   if(!node.isMesh)return;
   accelerateStaticReferencePicking(node);
   const data=node.userData||{},original=data.originalCompId||data.compId||node.name||'mesh';
   if(!data.glbReference){data.originalCompId=original;data.compId='glb-ref:'+node.uuid;data.glbReference=true;node.userData=data;}
   const comp=data.originalCompId&&data.type?componentFromUserData(data)||{}:{type:'REFERENCE_MESH',geometry:{},attributes:{}};
   // Never expose authored route/attachment identity from a foreign GLB.
   const attrs={...comp.attributes,SOURCE:'glb-reference',REFERENCE_NAME:this.root.name};
   for(const key of ['ROUTE_ID','SEGMENT_ID','ENGINEERING_ATTACHMENT_ID'])delete attrs[key];
   const metadata={source:{type:'glb-reference',originalCompId:original}};
   r._meshIndex.set(node.uuid,{...comp,id:data.compId,attributes:attrs,metadata});r._compIndex.set(data.compId,r._meshIndex.get(node.uuid));
  });
 }
 attach(){
  if(!this.root)return;
  if(this.visible){
   this.renderer._meshGroup.add(this.root);
   if(this.display){this.root.updateWorldMatrix(true,false);this.display.matrix.copy(this.root.matrixWorld);this.display.matrixWorldNeedsUpdate=true;this.renderer._scene.add(this.display);}
  }
  this.index();
 }
 setVisible(visible){
  this.visible=visible;
  if(visible)this.attach();else this.detach();
  this.renderer._renderDirty=true;
 }
 detach(){this.root?.removeFromParent();this.display?.removeFromParent();}
 clear(){
  this.epoch++;
  if(!this.root)return;
  const r=this.renderer;this.root.traverse(n=>{r._meshIndex.delete(n.uuid);if(n.userData?.glbReference)r._compIndex.delete(n.userData.compId);});
  this.detach();if(!this.sharedSource){r._disposeObjectTree(this.root);this.display?.traverse(node=>node.geometry?.dispose());}this.sharedSource=null;this.root=null;this.display=null;r._renderDirty=true;
 }
 syncShared(source,display){
  if(source===this.sharedSource)return false;
  this.clear();
  if(source){
   this.sharedSource=source;
   // Object transforms and visibility belong to each viewport. Mesh data
   // remains owned by the renderer that loaded the reference.
   this.root=clone(source);
   this.display=display?.clone()??null;
   this.attach();this.renderer._renderDirty=true;
  }
  return true;
 }
 async load(ref,{isCurrent=()=>true}={}){
  const epoch=++this.epoch,bytes=glbReferenceBytes(ref);
  const {GLTFLoader}=await import('../glb/gltf-addons.js');
  if(epoch!==this.epoch||!isCurrent())return false;
  const gltf=await new Promise((resolve,reject)=>new GLTFLoader().parse(bytes.buffer,'',resolve,reject)),scene=gltf.scene;
  if(epoch!==this.epoch||!isCurrent()){this.renderer._disposeObjectTree(scene);return false;}
  this.clear();this.root=scene;this.root.name=ref.name;this.root.scale.multiplyScalar(ref.metresPerUnit??1);this.root.userData.engineeringReference=true;
  this.display=gltf.animations.length?null:buildGlbReferenceDisplay(scene);
  this.attach();this.renderer._renderDirty=true;return true;
 }
}
