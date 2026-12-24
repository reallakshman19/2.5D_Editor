// Finished solids for GLB, whatever the canvas shows: one named object per part,
// grouped by discipline and line, with shared geometry and named materials.
import * as THREE from 'three';
import {canBatchPipe,pipeInstanceMatrix} from '../renderer/engineering-pipe-batches.js';
import {pipeShapeKey,unitPipeGeometry} from '../../geometry/hollow-pipe-geometry.js';
import {objectLibrary} from '../../geometry/solid-record-mesh.js';
import {setUserData,themeColor} from '../vendor/buildDraftingScene.js';

const THEME='NavisDark',NOT_PARTS=new Set(['GUIDE','LINE_GUIDE','SPLINE_GUIDE','MESSAGE-CIRCLE','MESSAGE-SQUARE']);
const text=v=>String(v??'').trim();
const words=type=>{const s=text(type).replace(/[-_]+/g,' ').toLowerCase();return s.charAt(0).toUpperCase()+s.slice(1);};
export function exportPlace(c){
 const a=c.attributes||{},line=text(a['PIPELINE-REFERENCE']);
 if(c.type==='STEEL-MEMBER')return ['Steel',text(a['STEEL-SECTION'])||'No section'];
 if(/^(EQUIPMENT|EQUIPMENT-SHELL|NOZZLE)$/.test(c.type))return ['Equipment'];
 if(c.type==='SUPPORT')return ['Supports',...(line?[line]:[])];
 if(c.type==='SHAPE'||c.type==='PLACED-OBJECT'){const path=text(a.GROUP).split('/').map(text).filter(Boolean);return path.length?path:['Objects'];}
 if(c.type==='DERIVED-SOLID')return ['Solids'];
 return ['Piping',line||'No line'];
}
export function exportName(c){
 const a=c.attributes||{};
 if(c.type==='STEEL-MEMBER')return [text(a['STEEL-MARK'])||text(a.ROUTE_ID),text(a['STEEL-SECTION'])].filter(Boolean).join(' ')||'Steel member';
 if(c.type==='SHAPE'||c.type==='PLACED-OBJECT')return text(a.NAME)||text(c.label)||words(c.type);
 return [words(c.type),text(a['COMPONENT-NAME']||a.TAG||a.SUPPORT_NAME||a['SUPPORT-NAME'])||[text(a.ROUTE_ID),text(a.SEGMENT_ID||a.ENGINEERING_ATTACHMENT_ID)].filter(Boolean).join(' ')||text(c.id)].filter(Boolean).join(' ');
}
// Steel is coloured by section family on screen, so its material names say both.
const materialLabel=c=>c.type==='STEEL-MEMBER'?['Steel',text(c.attributes?.['MATERIAL-GRADE']||c.attributes?.MATERIAL),/^[A-Z]+/.exec(text(c.attributes?.['STEEL-SECTION']))?.[0]].filter(Boolean).join(' '):c.type==='SUPPORT'?'Support':/^(EQUIPMENT|EQUIPMENT-SHELL|NOZZLE)$/.test(c.type)?'Equipment':c.type==='PIPE'?'Pipe':'Fitting';

export async function buildExportScene(components,buildMesh,{name='Model',pipeSegments=24}={}){
 const root=new THREE.Group(),groups=new Map(),names=new Map(),materials=new Map(),labels=new Set(),partNames=new Map(),pipes=new Map(),geometries=new Set(),missing=[],boxes=[];let parts=0;
 root.name=name;await objectLibrary.ready(components);
 const unique=(map,key,label)=>{const n=(map.get(key)||0)+1;map.set(key,n);return n===1?label:label+' ('+n+')';};
 const groupFor=path=>{let parent=root,key='';for(const label of path){key+='\u0000'+label;let g=groups.get(key);if(!g){g=new THREE.Group();g.name=label;parent.add(g);groups.set(key,g);}parent=g;}return parent;};
 function material(source,label){
  // A placed file keeps its own materials and pictures.
  if(source?.userData?.sharedByFile)return source;
  if(source?.userData?.materialName)label=source.userData.materialName;
  const color=(source?.color??new THREE.Color(0xb6bcc4)).getHex(),opacity=source?.transparent?source.opacity:1,double=source?.side===THREE.DoubleSide,key=[label,color,opacity,double].join();let m=materials.get(key);
  if(!m){let title=label;for(let n=2;labels.has(title);n++)title=label+' '+n;labels.add(title);m=new THREE.MeshStandardMaterial({color,opacity,transparent:opacity<1,side:double?THREE.DoubleSide:THREE.FrontSide,metalness:source?.metalness??.2,roughness:source?.roughness??.6});m.name=title;materials.set(key,m);}
  return m;
 }
 const pipeColor={color:new THREE.Color(themeColor(THEME,'pipe'))};
 for(const c of components){
  if(!c||NOT_PARTS.has(c.type)||c.attributes?.SOURCE==='glb-reference')continue;
  let node=null;
  try{
   if(canBatchPipe(c)){
    const key=pipeShapeKey(c);let g=pipes.get(key);if(!g){g=unitPipeGeometry(c,pipeSegments);pipes.set(key,g);geometries.add(g);}
    node=new THREE.Mesh(g,material(pipeColor,'Pipe'));node.matrix.copy(pipeInstanceMatrix(c));node.matrix.decompose(node.position,node.quaternion,node.scale);
   }else{
    const built=buildMesh(c,THEME,{visualProfile:'3d'}),found=[];if(!built){missing.push(c.id);continue;}if(built.userData.awaitingFile)boxes.push(c.id);
    built.updateMatrixWorld(true);built.traverse(o=>{if(o.isMesh&&o.geometry?.getAttribute('position')?.count)found.push(o);else o.geometry?.dispose?.();});
    const old=new Set();
    const meshes=found.map(o=>{for(const m of [o.material].flat())old.add(m);const mesh=new THREE.Mesh(o.geometry,Array.isArray(o.material)?o.material.map(m=>material(m,materialLabel(c))):material(o.material,materialLabel(c)));o.matrixWorld.decompose(mesh.position,mesh.quaternion,mesh.scale);geometries.add(o.geometry);if(o.userData.partName)partNames.set(mesh,o.userData.partName);return mesh;});
    for(const m of old)m?.dispose?.();
    if(!meshes.length){missing.push(c.id);continue;}
    if(meshes.length===1)node=meshes[0];else{node=new THREE.Group();node.add(...meshes);}
   }
  }catch(error){missing.push(c.id+' ('+error.message+')');continue;}
  setUserData(node,c);const path=exportPlace(c),label=exportName(c);
  // Names are unique in the whole file: other programs find parts by name.
  node.name=unique(names,label,label);node.children.forEach((child,i)=>{child.name=node.name+' · '+(partNames.get(child)||i+1);});
  groupFor(path).add(node);parts++;
 }
 return {root,parts,missing,boxes,dispose(){for(const g of geometries)g.dispose();for(const m of materials.values())m.dispose();}};
}
