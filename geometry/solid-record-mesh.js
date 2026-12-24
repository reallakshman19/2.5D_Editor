// Walls, slabs, extrusions and placed objects on screen and for the export: a solid in its named
// material, the edges of the same solid for the drawing view, or one line for the line diagram.
import * as THREE from 'three';
import {wallGeometry} from './annular-fitting-geometry.js';
import {toThree} from './pipe-geometry.js';
import {sceneXYZ,SCENE_PER_MM} from '../core/engineering/scene-axes.js';
import {setUserData,themeColor} from '../js/vendor/buildDraftingScene.js';
import {shapeSolid,shapeProblem,shapeCorners,solidAxes,isWall,wallLine} from '../core/engineering/shape-solid.js';
import {placedBox,placedCorners,placedScale} from '../core/engineering/placed-object.js';
import {namedMaterial} from '../core/engineering/named-materials.js';
const PLAIN=new Set(['MonochromeTechnical','HighContrastReview']),DEFAULTS={WALL:'Plaster',SLAB:'Concrete',EXTRUSION:'White laminate'};
/** A new material for a name in the list; without one the colour given here. */
export function surface(name,theme,fallback=0xb6bcc4){
 const m=namedMaterial(name),color=PLAIN.has(theme)?themeColor(theme,'generic'):m?.color??fallback,out=new THREE.MeshStandardMaterial({color,roughness:m?.roughness??.7,metalness:m?.metalness??0,...(m?.opacity<1?{transparent:true,opacity:m.opacity,depthWrite:false}:{})});
 if(m)out.userData.materialName=m.name;return out;
}
function solidGeometry(positionsMm,indices,basis){
 const positions=new Float32Array(positionsMm.length);for(let i=0;i<positions.length;i+=3)positions.set(sceneXYZ(positionsMm[i],positionsMm[i+1],positionsMm[i+2]),i);
 const indexed=wallGeometry({positions,indices,basis});if(!indexed)return null;const g=indexed.toNonIndexed();indexed.dispose();g.computeVertexNormals();Object.assign(g.userData,{physicalWall:true,physicalSolid:true,geometryBasis:basis});return g;
}
// Six faces, corners numbered by bit: 1 along, 2 across, 4 up.
const BOX=[0,2,3,0,3,1,4,5,7,4,7,6,0,1,5,0,5,4,2,6,7,2,7,3,0,4,6,0,6,2,1,3,7,1,7,5];
function boxes(list,axes){
 const positions=[],indices=[];for(const [a,b] of list){const n=positions.length/3;for(let i=0;i<8;i++){const l=[i&1?b[0]:a[0],i&2?b[1]:a[1],i&4?b[2]:a[2]];for(const k of ['x','y','z'])positions.push(l[0]*axes.x[k]+l[1]*axes.y[k]+l[2]*axes.z[k]);}indices.push(...BOX.map(i=>i+n));}
 return {positions,indices:new Uint32Array(indices)};
}
const FRAME=50,PANE=12;
/** A plain frame, a post in the middle of a wide window, and the glass. */
function windowParts(g){
 const frames=[],panes=[],d=Math.min(70,g.thicknessMm)/2;
 for(const o of g.openings||[]){
  if(o.kind!=='WINDOW'||o.widthMm<FRAME*3||o.heightMm<FRAME*3)continue;const x0=o.alongMm,x1=x0+o.widthMm,z0=o.sillMm,z1=z0+o.heightMm,box=(a,b,c,e,t=d)=>[[a,-t,c],[b,t,e]];
  frames.push(box(x0,x1,z0,z0+FRAME),box(x0,x1,z1-FRAME,z1),box(x0,x0+FRAME,z0+FRAME,z1-FRAME),box(x1-FRAME,x1,z0+FRAME,z1-FRAME));
  const posts=[x0+FRAME,...(o.widthMm>1000?[(x0+x1-FRAME)/2,(x0+x1+FRAME)/2]:[]),x1-FRAME];if(posts.length===4)frames.push(box(posts[1],posts[2],z0+FRAME,z1-FRAME));
  for(let i=0;i<posts.length;i+=2)panes.push(box(posts[i],posts[i+1],z0+FRAME,z1-FRAME,PANE/2));
 }
 return {frames,panes};
}
function lines(points,color,comp,warning){
 const geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.Float32BufferAttribute(points.flatMap(p=>toThree(p).toArray()),3));
 const line=new THREE.LineSegments(geometry,new THREE.LineBasicMaterial({color}));setUserData(line,comp);const root=new THREE.Group();root.add(line);setUserData(root,comp);if(warning)root.userData.geometryWarning=warning;return root;
}
const ringPairs=ring=>ring.flatMap((p,i)=>[p,ring[(i+1)%ring.length]]);
const inkOf=(name,theme)=>{const m=!PLAIN.has(theme)&&namedMaterial(name);return m&&!['NavisDark','DraftDark','Blueprint'].includes(theme)?new THREE.Color(m.color).multiplyScalar(.45).getHex():themeColor(theme,'generic');};

export function buildShape(comp,theme,view='solid'){
 const g=comp.geometry||{},solid=shapeSolid(comp),name=comp.attributes?.MATERIAL||DEFAULTS[g.kind],ink=inkOf(name,theme);
 if(!solid||view==='line'){
  const problem=shapeProblem(comp);let path=null;try{path=isWall(comp)?wallLine(comp):null;}catch{/* nothing to draw */}
  if(path)return lines(path,ink,comp,problem);const c=solid&&shapeCorners(comp);return c?lines(ringPairs(c.slice(0,c.length/2)),ink,comp,problem):null;
 }
 const geometry=solidGeometry(solid.positions,solid.indices,isWall(comp)?'Wall with openings':'Outline with height');if(!geometry)return null;
 const extra=isWall(comp)?windowParts(g):{frames:[],panes:[]},root=new THREE.Group();
 const part=(list,basis)=>{const b=boxes(list,solid.axes);return solidGeometry(b.positions,b.indices,basis);};
 if(view==='draft'){
  const edges=new THREE.EdgesGeometry(geometry,25),all=[edges];geometry.dispose();if(extra.panes.length){const p=part(extra.panes,'');all.push(new THREE.EdgesGeometry(p,25));p.dispose();}
  for(const e of all){const line=new THREE.LineSegments(e,new THREE.LineBasicMaterial({color:ink}));setUserData(line,comp);root.add(line);}
 }else{
  const add=(geo,material,partName)=>{const mesh=new THREE.Mesh(geo,material);setUserData(mesh,comp);if(partName)mesh.userData.partName=partName;root.add(mesh);};
  add(geometry,surface(name,theme));
  if(extra.frames.length){add(part(extra.frames,'Window frame'),surface('White paint',theme),'Window frames');add(part(extra.panes,'Window glass'),surface('Glass',theme),'Window glass');}
 }
 if(root.children.length===1&&view!=='draft'){const mesh=root.children[0];root.clear();mesh.position.copy(toThree(solid.origin));return mesh;}
 root.position.copy(toThree(solid.origin));setUserData(root,comp);return root;
}

/* ---- placed GLB files ---- */
// What js/glb/object-library.js has read: one set of meshes per file, shared by every place it stands.
const library=new Map(),waiting=new Map();
export const objectLibrary={
 has:id=>library.has(id),get:id=>library.get(id),
 set(id,parts){library.set(id,parts);const list=waiting.get(id);waiting.delete(id);let shown=0;for(const [root,comp] of list||[]){if(!root.userData.awaitingFile)continue;fillPlaced(root,comp,parts);shown++;}return shown;},
 // Set by js/glb/object-library-host.js: reads the file, on first use, and resolves when it is in.
 request:null,
 ready(components){const ids=new Set((components||[]).filter(c=>c?.type==='PLACED-OBJECT').map(c=>c.geometry?.fileId).filter(id=>id&&!library.has(id)));return ids.size&&this.request?Promise.all([...ids].map(id=>this.request(id))):null;},
 clear(keep=new Set()){for(const [id,parts] of library)if(!keep.has(id)){for(const p of parts)p.release?.();library.delete(id);}},
};
/** From the scene directions of the file to those of the scene, at the record's place. */
export function placedMatrix(g){
 const axes=solidAxes(g),s=placedScale(g),v=(a,k)=>new THREE.Vector3(...sceneXYZ(a.x*k,a.y*k,a.z*k)).divideScalar(SCENE_PER_MM);
 // As everywhere in this scene, a file's X is along, its Y is up and its Z is towards the front.
 const m=new THREE.Matrix4().makeBasis(v(axes.x,s[0]),v(axes.z,s[2]),v(axes.y,-s[1])),o=toThree(g.origin);m.setPosition(o.x,o.y,o.z);
 return m.multiply(new THREE.Matrix4().makeTranslation(...sceneXYZ(-g.footMm[0],-g.footMm[1],-g.footMm[2])));
}
function fillPlaced(root,comp,parts){
 for(const child of [...root.children]){root.remove(child);child.geometry.dispose();child.material.dispose();}delete root.userData.awaitingFile;delete root.userData.geometryWarning;
 const override=namedMaterial(comp.attributes?.MATERIAL);
 for(const p of parts){const mesh=new THREE.Mesh(p.geometry,override?surface(override.name):p.material);mesh.matrixAutoUpdate=false;p.accelerate?.(mesh);setUserData(mesh,comp);if(p.name)mesh.userData.partName=p.name;root.add(mesh);}
}
export function buildPlacedObject(comp,theme,view='solid'){
 const g=comp.geometry||{},corners=placedCorners(comp);if(!corners||!Array.isArray(g.footMm))return null;
 if(view!=='solid'){const [a,b,c,d,...top]=corners;return lines([...ringPairs([a,b,c,d]),...ringPairs(top),...[a,b,c,d].flatMap((p,i)=>[p,top[i]]),a,c,b,d],inkOf(comp.attributes?.MATERIAL,theme),comp);}
 const root=new THREE.Group(),parts=library.get(g.fileId);setUserData(root,comp);root.applyMatrix4(placedMatrix(g));
 if(parts)fillPlaced(root,comp,parts);
 else{
  // A box of the right size until the file is read, or when it is missing.
  const box=placedBox(g),k=v=>sceneXYZ(v[0]+g.footMm[0],v[1]+g.footMm[1],v[2]+g.footMm[2]),lo=k(box.min),hi=k(box.max),geometry=new THREE.BoxGeometry(...hi.map((v,i)=>Math.max(1e-4,Math.abs(v-lo[i]))));geometry.translate(...hi.map((v,i)=>(v+lo[i])/2));
  const mesh=new THREE.Mesh(geometry,new THREE.MeshStandardMaterial({color:themeColor(theme,'generic'),transparent:true,opacity:.35,depthWrite:false}));setUserData(mesh,comp);root.add(mesh);root.userData.awaitingFile=true;root.userData.geometryWarning='The GLB file of this object is not here; a box of its size is shown';
  if(!waiting.has(g.fileId))waiting.set(g.fileId,new Map());waiting.get(g.fileId).set(root,comp);void objectLibrary.request?.(g.fileId);
 }
 return root;
}
