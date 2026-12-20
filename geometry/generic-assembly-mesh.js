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
export function fitGenericAssembly(renderer,uid){
 if(!renderer?._meshGroup||typeof renderer.fitBox!=='function')return false;
 renderer._meshGroup.updateMatrixWorld(true);const bounds=new THREE.Box3();
 renderer._meshGroup.traverse(mesh=>{if(mesh.isMesh&&mesh.userData.geometryOccurrenceId===uid)bounds.expandByObject(mesh,true);});
 if(bounds.isEmpty())return false;
 renderer.fitBox(bounds,.12,{preserveOrientation:true});renderer.invalidatePresentation?.();return true;
}
