// Shared planar CAD triangle buffers. Only non-conflicting transparent geometry
// is admitted; other objects retain the exact existing render path.
import * as THREE from 'three';
import {SpatialIndex2D} from '../../core/spatial/spatial-index-2d.js';
import {changedSelection} from './engineering-selection-delta.js';
const axes=['x','y','z'],white=new THREE.Color(0xffffff),selectedColor=new THREE.Color(0xf59e0b),hoverColor=new THREE.Color(0x38bdf8);
const materialKey=(m,label)=>[label?'text':'fill',m.map?.uuid||'',m.color.getHex(),m.opacity,m.side,m.depthWrite,m.depthTest,m.alphaTest,m.blending,m.toneMapped].join('|');
function describe(mesh,owner){
 const g=mesh.geometry,m=mesh.material,a=g?.attributes?.position,uv=g?.attributes?.uv;
 if(!mesh.isMesh||!m?.transparent||!a||Array.isArray(m))return null;
 const label=Boolean(owner.userData.isCadLabel),candidate=owner.visible&&mesh.visible&&Boolean(owner.userData.sourceEntityId)&&m.isMeshBasicMaterial&&(!label?owner.userData.type==='hatch':Boolean(m.map?.userData?.sharedAtlas&&uv));
 const points=[],tex=[],index=g.index,vertex=new THREE.Vector3(),box=new THREE.Box3();
 let minSpan=Infinity,z=null,planar=true;
 const count=index?.count??a.count;if(count%3)return null;
 for(let i=0;i<count;i++){
  const j=index?index.getX(i):i;vertex.fromBufferAttribute(a,j).applyMatrix4(mesh.matrixWorld);
  if(!axes.every(k=>Number.isFinite(vertex[k])))return null;
  if(z===null)z=vertex.z;else if(vertex.z!==z)planar=false;
  const p=vertex.clone();box.expandByPoint(p);points.push(p);if(label&&uv)tex.push(uv.getX(j),uv.getY(j));
  if(i%3===2){const k=points.length-3;for(const [u,v] of [[k,k+1],[k+1,k+2],[k+2,k]]){const d=points[u].distanceTo(points[v]);if(d>0)minSpan=Math.min(minSpan,d);}}
 }
 return {mesh,owner,label,candidate,points,tex,box,z,planar,key:m.isMeshBasicMaterial?materialKey(m,label):null,tolerance:Math.max(1e-8,(Number.isFinite(minSpan)?minSpan:1)*1e-6)};
}
function fits(row,origin){return row.points.every(p=>axes.every(k=>Math.abs(Math.fround(p[k]-origin[k])-(p[k]-origin[k]))<=row.tolerance));}
const rect=r=>({minX:r.box.min.x,minY:r.box.min.y,maxX:r.box.max.x,maxY:r.box.max.y,row:r});
export class CadPlanarMeshPages{
 constructor(){this.root=new THREE.Group();this.root.name='cad-planar-pages';this.byMesh=new WeakMap();this.bySource=new Map();this.selected=new Set();this.hover=null;this.stats={entities:0,pages:0,triangles:0};}
 *packSteps(root,capacity,dispose){
  root.updateMatrixWorld(true);
  const rows=[];let i=0,unclassified=false;
  for(const owner of root.children){
   yield {phase:'Inspecting planar mesh batches',completed:i++,total:root.children.length};
   owner.traverse(mesh=>{
    if(!mesh.isMesh||!mesh.material?.transparent&&!Array.isArray(mesh.material))return;
    const r=describe(mesh,owner);if(r)rows.push(r);else unclassified=true;
   });
  }
  // Coplanarity is required for the order proof across camera changes.
  if(unclassified||!rows.length||rows.some(r=>!r.planar||r.z!==rows[0].z))return;
  const index=new SpatialIndex2D();index.load(rows.map(rect));
  const groups=new Map();i=0;
  for(const r of rows){
   yield {phase:'Checking transparent ordering',completed:i++,total:rows.length};
   if(!r.candidate||!r.key||!r.points.length||r.points.length>8192)continue;
   // Same-color solid hatch alpha compositing is order independent. Text
   // or another material with intersecting extents stays unbatched.
   if(index.search(rect(r)).some(({row:o})=>o!==r&&(r.label||o.label||r.key!==o.key)))continue;
   let group=groups.get(r.key);if(!group)groups.set(r.key,group=[]);group.push(r);
  }
  for(const rows of groups.values()){
   let page=[],count=0,origin=null;
   const flush=()=>{if(page.length>1)this.addPage(page,origin,dispose);page=[];count=0;origin=null;};
   for(const r of rows){
    yield {phase:'Packing planar mesh buffers'};
    if(page.length&&(page.length>=capacity||count+r.points.length>8192||!fits(r,origin)))flush();
    if(!page.length){origin=r.points[0];if(!fits(r,origin))continue;}
    page.push(r);count+=r.points.length;
   }
   flush();
  }
 }
 addPage(rows,origin,dispose){
  const positions=[],uvs=[],colors=[],entries=[];let first=0;
  for(const r of rows){
   const count=r.points.length;for(const p of r.points){positions.push(p.x-origin.x,p.y-origin.y,p.z-origin.z);colors.push(1,1,1);}
   if(r.label)uvs.push(...r.tex);
   const info={...r.owner.userData},entry={first,count,info};entries.push(entry);first+=count;
  }
  const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));g.setAttribute('color',new THREE.Float32BufferAttribute(colors,3).setUsage(THREE.DynamicDrawUsage));
  if(uvs.length)g.setAttribute('uv',new THREE.Float32BufferAttribute(uvs,2));g.computeBoundingBox();g.computeBoundingSphere();
  const material=rows[0].mesh.material.clone();material.vertexColors=true;
  const mesh=new THREE.Mesh(g,material);mesh.position.copy(origin);mesh.userData={cadPlanarPage:true,isCadLabel:rows[0].label};this.root.add(mesh);this.byMesh.set(mesh,entries);
  for(const e of entries){e.mesh=mesh;let set=this.bySource.get(e.info.sourceEntityId);if(!set)this.bySource.set(e.info.sourceEntityId,set=[]);set.push(e);}
  for(const r of rows){r.mesh.removeFromParent();dispose(r.mesh);}
  this.stats.entities+=rows.length;this.stats.pages++;this.stats.triangles+=first/3;
 }
 removeSource(id,dispose){
  const removed=this.bySource.get(id);
  if(!removed?.length)return;
  for(const mesh of new Set(removed.map(entry=>entry.mesh))){
   const entries=this.byMesh.get(mesh),keep=entries.filter(entry=>entry.info.sourceEntityId!==id);
   const old=mesh.geometry,vertices=keep.reduce((n,entry)=>n+entry.count,0);
   this.stats.triangles-=(old.getAttribute('position').count-vertices)/3;
   if(!vertices){
    mesh.removeFromParent();dispose(mesh);this.byMesh.delete(mesh);this.stats.pages--;continue;
   }
   const geometry=new THREE.BufferGeometry();
   const buffers=Object.entries(old.attributes).map(([name,attribute])=>({
    name,attribute,data:new attribute.array.constructor(vertices*attribute.itemSize),
   }));
   let first=0;
   for(const entry of keep){
    for(const {attribute,data} of buffers){
     const size=attribute.itemSize,start=entry.first*size;
     data.set(attribute.array.subarray(start,start+entry.count*size),first*size);
    }
    entry.first=first;first+=entry.count;
   }
   for(const {name,attribute,data} of buffers){
    geometry.setAttribute(name,new THREE.BufferAttribute(data,attribute.itemSize,attribute.normalized).setUsage(attribute.usage));
   }
   geometry.computeBoundingBox();geometry.computeBoundingSphere();
   mesh.geometry=geometry;old.dispose();this.byMesh.set(mesh,keep);
  }
  this.stats.entities-=removed.length;
  this.bySource.delete(id);this.selected.delete(id);if(this.hover===id)this.hover=null;
 }
 hit(intersection){
  const entries=this.byMesh.get(intersection.object);if(!entries||!Number.isInteger(intersection.faceIndex)||intersection.faceIndex<0)return null;const v=intersection.faceIndex*3;
  let lo=0,hi=entries.length;while(lo<hi){const m=(lo+hi)>>1,e=entries[m];if(v<e.first)hi=m;else if(v>=e.first+e.count)lo=m+1;else return {comp:e.info,mesh:{cadPlanarEntityId:e.info.sourceEntityId,userData:e.info}};}return null;
 }
 paint(id){const c=this.selected.has(id)?selectedColor:this.hover===id?hoverColor:white;for(const e of this.bySource.get(id)||[]){const a=e.mesh.geometry.attributes.color;for(let i=e.first;i<e.first+e.count;i++)a.setXYZ(i,c.r,c.g,c.b);a.needsUpdate=true;}}
 select(ids){const old=this.selected;this.selected=new Set(ids.filter(id=>this.bySource.has(id)));for(const id of changedSelection(old,this.selected))this.paint(id);return this.selected.size;}
 setHover(id){const old=this.hover;this.hover=this.bySource.has(id)?id:null;if(old!==this.hover)for(const x of new Set([old,this.hover]))this.paint(x);return this.hover?1:0;}
 clear(dispose){this.root.removeFromParent();dispose(this.root);this.root.clear();this.bySource.clear();this.selected.clear();this.hover=null;}
}
