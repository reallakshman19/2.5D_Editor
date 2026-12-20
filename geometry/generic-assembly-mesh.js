// Render the actual authored body surface in the shared engineering scene.
// The model remains mm / Z-up; Three.js is metres / Y-up.
import * as THREE from 'three';
import {assemblyForRendering} from '../core/engineering/generic-assembly.js';
import {tessellateAsset} from '../core/engineering/geometry-solid-kernel.js';
import {sceneXYZ} from '../core/engineering/scene-axes.js';
import {RUNTIME_SETTINGS} from '../core/engineering/runtime-settings.js';
import {setUserData,themeColor} from '../js/vendor/buildDraftingScene.js';

const previewCache=new WeakMap();
export function buildGenericAssemblyMesh(component,theme,{visualProfile}={}){
 const assembly=assemblyForRendering(component);if(!assembly)return null;
 const stored=component.geometry.geometryAssembly;
 // Previously authored native assemblies may lack a saved preview setting.
 // Use the existing configurable editor defaults, never infer dimensions.
 const config=assembly.tessellation||{radialSegments:RUNTIME_SETTINGS.equipmentJointRadialSegments.initial,longitudinalSegments:RUNTIME_SETTINGS.bendLongitudinalSegments.initial};
 let cached=previewCache.get(stored);
 if(!cached){
  cached=assembly.bodies.map(body=>{
   const m=tessellateAsset(body.asset,config),{originMm,basis}=body.transform,positions=new Float32Array(m.positionsMm.length);
   for(let i=0;i<positions.length;i+=3){
    const [x,y,z]=m.positionsMm.slice(i,i+3),p=originMm.map((v,k)=>v+basis.x[k]*x+basis.y[k]*y+basis.z[k]*z);
    positions.set(sceneXYZ(...p),i);
   }
   return {body,positions,indices:Uint32Array.from(m.indices),topology:m.topology};
  });previewCache.set(stored,cached);
 }
 const root=new THREE.Group(),o=component.geometry.origin;root.position.set(...sceneXYZ(o.x,o.y,o.z));setUserData(root,component);
 for(const row of cached){
  const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.BufferAttribute(row.positions,3));g.setIndex(new THREE.BufferAttribute(row.indices,1));g.computeVertexNormals();
  const physical=row.body.role==='physical',material=new THREE.MeshStandardMaterial({color:themeColor(theme,'generic'),side:row.topology==='closed'?THREE.FrontSide:THREE.DoubleSide,transparent:!physical,opacity:physical?1:.45,wireframe:!physical||visualProfile==='wireframe'});
  // Roles are visual states, not assumptions about material thickness or MTO.
  const mesh=new THREE.Mesh(g,material);setUserData(mesh,component);mesh.userData.geometryOccurrenceId=component.id;mesh.userData.geometryBodyId=row.body.id;mesh.userData.geometryRole=row.body.role;
  g.userData.physicalSolid=physical&&row.topology==='closed';root.add(mesh);
 }
 return root;
}

// Fit the actual published surface, never a nominal catalogue envelope.
export function fitGenericAssembly(renderer,uid,bodyId=null){
 if(!renderer?._meshGroup||typeof renderer.fitBox!=='function')return false;
 renderer._meshGroup.updateMatrixWorld(true);const bounds=new THREE.Box3();
 renderer._meshGroup.traverse(mesh=>{if(mesh.isMesh&&mesh.userData.geometryOccurrenceId===uid&&(!bodyId||mesh.userData.geometryBodyId===bodyId))bounds.expandByObject(mesh,true);});
 if(bounds.isEmpty())return false;
 renderer.fitBox(bounds,.12,{preserveOrientation:true});renderer.invalidatePresentation?.();return true;
}

// Pick the actual visible authored mesh, not a nominal catalogue proxy or the
// occurrence's bounding box. Restrict custody to the currently edited owner.
export function pickGenericAssemblyBody(renderer,uid,ndcX,ndcY){
 if(!renderer?._meshGroup||!renderer._camera||![ndcX,ndcY].every(Number.isFinite))return null;
 const meshes=[];renderer._meshGroup.updateMatrixWorld(true);renderer._camera.updateMatrixWorld(true);
 renderer._meshGroup.traverseVisible(m=>{if(m.isMesh&&m.userData.geometryOccurrenceId===uid&&m.userData.geometryBodyId)meshes.push(m);});
 const ray=new THREE.Raycaster();ray.setFromCamera({x:ndcX,y:ndcY},renderer._camera);
 const hit=ray.intersectObjects(meshes,false)[0];return hit?hit.object.userData.geometryBodyId:null;
}
