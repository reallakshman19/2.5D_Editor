// Reads a GLB file for placing: one mesh per material, in the file's own place and size, so that a
// chair of two hundred parts is drawn as a handful.
import * as THREE from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {accelerateStaticReferencePicking} from '../renderer/glb-reference-picking.js';
import {modelPoint} from '../../core/engineering/scene-axes.js';
const parse=async bytes=>{const {GLTFLoader}=await import('./gltf-addons.js');return new Promise((resolve,reject)=>new GLTFLoader().parse(bytes instanceof ArrayBuffer?bytes:bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),'',resolve,reject));};
const point=new THREE.Vector3();
/** The geometry of one mesh in scene directions, without skin, instances or shape keys. */
function* baked(node){
 const source=node.geometry,position=source?.attributes.position;if(!position)return;
 const make=(matrix,at)=>{
  let g=new THREE.BufferGeometry();const n=position.count,xyz=new Float32Array(n*3);for(let i=0;i<n;i++){at(i,point);point.applyMatrix4(matrix).toArray(xyz,i*3);}
  g.setAttribute('position',new THREE.BufferAttribute(xyz,3));
  for(const name of ['uv','uv1','color']){const a=source.attributes[name];if(!a)continue;const size=a.itemSize,out=new Float32Array(n*size);for(let i=0;i<n;i++)for(let k=0;k<size;k++)out[i*size+k]=a.getComponent(i,k);g.setAttribute(name,new THREE.BufferAttribute(out,size));}
  const still=!node.isSkinnedMesh&&!node.morphTargetInfluences?.some(v=>v);
  if(source.attributes.normal&&still){const m=new THREE.Matrix3().getNormalMatrix(matrix),a=source.attributes.normal,out=new Float32Array(n*3);for(let i=0;i<n;i++)point.fromBufferAttribute(a,i).applyMatrix3(m).normalize().toArray(out,i*3);g.setAttribute('normal',new THREE.BufferAttribute(out,3));}
  let index=source.index?Uint32Array.from(source.index.array):Uint32Array.from({length:n},(_,i)=>i);const {start,count}=source.drawRange;if(start||count!==Infinity)index=index.slice(start,start+Math.min(count,index.length-start));
  // Mirrored parts are turned the right way round.
  if(matrix.determinant()<0)for(let i=0;i+2<index.length;i+=3)[index[i+1],index[i+2]]=[index[i+2],index[i+1]];
  g.setIndex(new THREE.BufferAttribute(index,1));if(!g.attributes.normal)g.computeVertexNormals();return g;
 };
 if(node.isInstancedMesh){const m=new THREE.Matrix4();for(let i=0;i<node.count;i++){node.getMatrixAt(i,m);yield make(m.premultiply(node.matrixWorld).clone(),(k,p)=>p.fromBufferAttribute(position,k));}}
 else yield make(node.matrixWorld,(k,p)=>node.getVertexPosition(k,p));
}
function split(geometry,groups,materials){
 if(!Array.isArray(materials))return [[geometry,materials]];
 return groups.map(({start,count,materialIndex})=>{const g=geometry.clone();g.setIndex(new THREE.BufferAttribute(geometry.index.array.slice(start,start+count),1));return [g,materials[materialIndex]];}).filter(([,m])=>m);
}
const shared=resource=>{if(!resource||resource.userData?.sharedByFile&&Object.hasOwn(resource,'dispose'))return;resource.dispose=()=>{};if(resource.userData)resource.userData.sharedByFile=true;};
export async function readObjectParts(bytes){
 const {scene}=await parse(bytes),rows=new Map();scene.updateMatrixWorld(true);let triangles=0;
 scene.traverse(node=>{
  if(!node.isMesh||!node.visible)return;
  for(const whole of baked(node))for(const [g,material] of split(whole,node.geometry.groups,node.material)){
   triangles+=g.index.count/3;const key=[material.uuid,...Object.keys(g.attributes).sort()].join('|');if(!rows.has(key))rows.set(key,{material,list:[]});rows.get(key).list.push(g);
  }
 });
 const box=new THREE.Box3(),parts=[];
 for(const {material,list} of rows.values()){
  const geometry=list.length>1?mergeGeometries(list):list[0];if(!geometry)continue;if(list.length>1)for(const g of list)g.dispose();geometry.computeBoundingBox();geometry.computeBoundingSphere();box.union(geometry.boundingBox);
  // Shared by every place the file stands, so removing one of them must not free it.
  const textures=Object.values(material).filter(v=>v?.isTexture);for(const r of [geometry,material,...textures])shared(r);
  parts.push({geometry,material,name:material.name||'',accelerate:accelerateStaticReferencePicking,release(){for(const r of [geometry,material,...textures]){delete r.dispose;r.dispose();}}});
 }
 if(!parts.length||box.isEmpty())throw Error('There are no surfaces in this file');
 return {parts,box,triangles};
}
/** What a placed object needs to know of its file: the size and the middle of the foot, in model mm. */
export function objectMeasure(box){
 const p=[modelPoint(box.min),modelPoint(box.max)],lo=['x','y','z'].map(k=>Math.min(p[0][k],p[1][k])),hi=['x','y','z'].map(k=>Math.max(p[0][k],p[1][k])),tidy=v=>Math.round(v*1e4)/1e4+0;
 return {sizeMm:hi.map((v,i)=>tidy(v-lo[i])),footMm:[tidy((lo[0]+hi[0])/2),tidy((lo[1]+hi[1])/2),tidy(lo[2])]};
}
