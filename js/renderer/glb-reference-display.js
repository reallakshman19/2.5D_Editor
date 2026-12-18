import {Group,Mesh,Matrix4} from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';

export const GLB_SOURCE_MESH_LAYER=27;
const maximumVertices=100000;
const minimumMeshes=16;

function groupStaticMeshes(node,groups){
 if(!node.visible)return;
 const geometry=node.geometry,material=node.material;
 if(node.isMesh&&!node.isInstancedMesh&&!node.isSkinnedMesh&&!node.morphTargetInfluences?.length&&node.layers.mask===1&&node.matrixWorld.determinant()>0&&node.renderOrder===0&&!node.castShadow&&!node.receiveShadow&&material?.isMaterial&&!material.transparent&&material.opacity===1&&material.depthWrite&&geometry?.drawRange.start===0&&geometry.drawRange.count===Infinity){
  const attributes=Object.entries(geometry.attributes).sort(([a],[b])=>a.localeCompare(b));
  const vertices=geometry.attributes.position?.count;
  const layoutCompatible=attributes.every(([name,a])=>!a.isInterleavedBufferAttribute&&(!['position','normal','tangent'].includes(name)||a.array instanceof Float32Array));
  if(vertices>0&&vertices<=maximumVertices&&layoutCompatible&&!Object.keys(geometry.morphAttributes).length){
   const layout=JSON.stringify([material.uuid,Boolean(geometry.index),attributes.map(([name,a])=>[name,a.itemSize,a.normalized,a.array.constructor.name])]);
   if(!groups.has(layout))groups.set(layout,[]);
   groups.get(layout).push(node);
  }
 }
 for(const child of node.children)groupStaticMeshes(child,groups);
}

// Keep the original tree for picking, contact analysis and export. Only the
// viewport draws these merged, opaque, static copies.
export function buildGlbReferenceDisplay(root){
 root.updateMatrixWorld(true);
 const groups=new Map(),display=new Group();
 groupStaticMeshes(root,groups);
 const inverse=root.matrixWorld.clone().invert(),toRoot=new Matrix4();
 for(const nodes of groups.values()){
  const vertices=nodes.reduce((sum,node)=>sum+node.geometry.attributes.position.count,0);
  if(nodes.length<minimumMeshes||vertices>maximumVertices)continue;
  const local=nodes.map(node=>node.geometry.clone().applyMatrix4(toRoot.multiplyMatrices(inverse,node.matrixWorld)));
  const merged=mergeGeometries(local);
  for(const geometry of local)geometry.dispose();
  if(!merged)continue;
  const mesh=new Mesh(merged,nodes[0].material);
  mesh.raycast=()=>{};
  display.add(mesh);
  for(const node of nodes)node.layers.set(GLB_SOURCE_MESH_LAYER);
 }
 if(!display.children.length)return null;
 display.matrixAutoUpdate=false;
 return display;
}
