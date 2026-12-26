import {changedSelection} from './engineering-selection-delta.js';
import {EngineeringPageRayIndex,hasIdentityWorld} from './engineering-page-ray-index.js';
import {upload} from './buffer-update-ranges.js';
import * as THREE from 'three';
import {toThree} from '../../geometry/pipe-geometry.js';
import {canBatchPipe} from './engineering-pipe-batches.js';
import {centreLinePieces,draftOutlinePieces,draftPipePalette,buildDraft2dBend,buildDraft2dPipe,isDraftVerticalRun,VERTICAL_MARK_VERTICES} from '../../domains/piping/draft2d-renderer.js';
import {stickPipePalette,buildBendStick,buildLineStick} from '../../domains/piping/line-diagram-symbols.js';
import {DraftOutlineMaterial,outlineRaycast} from '../../domains/piping/draft-outline.js';
import {isShownCurve} from '../../core/engineering/shown-corners.js';

// The curve at a corner without an elbow is drawn with the pipes: a model has as many corners as pipes.
const CURVE_PIECES=16,canBatch=c=>canBatchPipe(c)||isShownCurve(c),pieces=c=>c.type==='PIPE'?1:CURVE_PIECES;
const makeAttribute=(n,size)=>new THREE.BufferAttribute(new Float32Array(n*size),size).setUsage(THREE.DynamicDrawUsage);
export class EngineeringLineBatches{
 constructor(group,profile,{capacity=256,cellSize=20,theme='NavisDark'}={}){
  this.group=group;this.rayIndex=new EngineeringPageRayIndex();this.profile=profile;this.capacity=capacity;this.cellSize=cellSize;this.theme=theme;this.pages=new Set();this.available=new Map();this.entries=new Map();this.curves=0;this.byMesh=new WeakMap();this.selected=new Set();this.hover=null;this.dirty=new Set();this.field='none';this.scratchColor=new THREE.Color();this.navigationVersion=0;
 }
 /** The number of pipes. The curves between them are no pipes of the model. */
 get size(){return this.entries.size-this.curves;}
 key(c){const p=toThree(c.geometry.ep1);return [...[p.x,p.y,p.z].map(v=>Math.floor(v/this.cellSize)),pieces(c),this.profile==='draft2d'&&isDraftVerticalRun(c)?1:0].join(',');}
 resources(){
  if(this.edgeMaterial)return;
  this.edgeMaterial=new (this.profile==='draft2d'?DraftOutlineMaterial:THREE.LineBasicMaterial)({vertexColors:true,depthTest:true,depthWrite:false});
  if(this.profile==='draft2d')this.dashMaterial=new THREE.LineDashedMaterial({vertexColors:true,depthTest:true,depthWrite:false,dashSize:.12,gapSize:.06});
 }
 markAvailable(p){if(!this.available.has(p.key))this.available.set(p.key,new Set());this.available.get(p.key).add(p);}
 markFull(p){const set=this.available.get(p.key);set?.delete(p);if(!set?.size)this.available.delete(p.key);}
 createLayer(p,vertices,material,dashed=false){
  const g=new THREE.BufferGeometry();g.setAttribute('position',makeAttribute(p.allocated*vertices,3));g.setAttribute('color',makeAttribute(p.allocated*vertices,3));
  if(dashed)g.setAttribute('lineDistance',makeAttribute(p.allocated*vertices,1));const outline=this.profile==='draft2d'&&!dashed;
  if(outline)for(const name of ['axisPoint','outlineSide'])g.setAttribute(name,makeAttribute(p.allocated*vertices,3));
  g.setDrawRange(0,0);const mesh=new THREE.LineSegments(g,material);if(outline)mesh.raycast=outlineRaycast;mesh.position.copy(p.origin);mesh.updateMatrix();mesh.matrixAutoUpdate=false;
  mesh.userData.engineeringPipeBatch=true;this.group.add(mesh);const layer={mesh,vertices,dashed};
  this.byMesh.set(mesh,{page:p,layer});return layer;
 }
 makePage(c){
  const key=this.key(c),old=this.available.get(key)?.values().next().value;if(old)return old;
  this.resources();const p={key,origin:new THREE.Vector3(...key.split(',').slice(0,3).map(v=>Number(v)*this.cellSize)),items:[],allocated:Math.min(16,this.capacity),layers:[]};
  const n=pieces(c),outline=n>1?4*n:8+(isDraftVerticalRun(c)?VERTICAL_MARK_VERTICES:0);
  p.layers.push(this.createLayer(p,this.profile==='draft2d'?outline:2*n,this.edgeMaterial));
  if(this.dashMaterial)p.layers.push(this.createLayer(p,2*n,this.dashMaterial,true));
  this.pages.add(p);this.markAvailable(p);return p;
 }
 grow(p){
  const old=p.layers;p.allocated=Math.min(this.capacity,p.allocated*2);
  p.layers=old.map(layer=>{
   const next=this.createLayer(p,layer.vertices,layer.mesh.material,layer.dashed);
   for(const name of Object.keys(layer.mesh.geometry.attributes)){const a=layer.mesh.geometry.getAttribute(name),b=next.mesh.geometry.getAttribute(name);b.array.set(a.array.subarray(0,p.items.length*layer.vertices*a.itemSize));b.needsUpdate=true;}
   this.byMesh.delete(layer.mesh);this.group.remove(layer.mesh);layer.mesh.geometry.dispose();return next;
  });
  this.dirty.add(p);
 }
 setRanges(p){for(const l of p.layers)l.mesh.geometry.setDrawRange(0,p.items.length*l.vertices);}
 write(e){
  const {shown,page:p,slot}=e,line=centreLinePieces(shown.geometry,pieces(shown));let rows=[line];
  if(this.profile==='draft2d'){
   const {row,axis:places,sides,halfWidth}=draftOutlinePieces(shown,line),g=p.layers[0].mesh.geometry,axis=g.getAttribute('axisPoint'),side=g.getAttribute('outlineSide'),from=slot*row.length;rows=[row,line];
   for(let j=0;j<row.length;j++){const q=places[j],s=sides[j];axis.setXYZ(from+j,q.x-p.origin.x,q.y-p.origin.y,q.z-p.origin.z);side.setXYZ(from+j,s.x,s.y,s.z);}
   upload(axis,from*3,row.length*3);upload(side,from*3,row.length*3);p.reach=Math.max(p.reach||0,halfWidth);
  }
  for(let i=0;i<p.layers.length;i++){
   const l=p.layers[i],g=l.mesh.geometry,attr=g.getAttribute('position'),offset=slot*l.vertices;
   rows[i].forEach((v,j)=>attr.setXYZ(offset+j,v.x-p.origin.x,v.y-p.origin.y,v.z-p.origin.z));upload(attr,offset*3,l.vertices*3);
   if(l.dashed){const d=g.getAttribute('lineDistance');let run=0;for(let j=0;j<l.vertices;j+=2){d.setX(offset+j,run);d.setX(offset+j+1,run+=line[j].distanceTo(line[j+1]));}upload(d,offset,l.vertices);}
  }
  p.navigationVersion=++this.navigationVersion;
  this.color(e);this.dirty.add(p);
 }
 color(e){
  const {comp,page:p,slot}=e,pal=this.profile==='draft2d'?draftPipePalette(this.theme):stickPipePalette(this.theme);
  const selected=this.selected.has(comp.id)?0xf59e0b:this.hover===comp.id?0x38bdf8:null;
  for(const l of p.layers){const color=this.scratchColor.setHex(selected??(l.dashed?pal.centerline:pal.pipeEdge??pal.pipe)),a=l.mesh.geometry.getAttribute('color'),offset=slot*l.vertices;for(let j=0;j<l.vertices;j++)a.setXYZ(offset+j,color.r,color.g,color.b);upload(a,offset*3,l.vertices*3);}
 }
 // `shown` is the pipe with the ends it is drawn with: at a corner it stops where the curve starts.
 add(comp,shown=comp){
  if(!canBatch(shown))return false;if(this.entries.has(comp.id))return this.update(comp,shown);
  const p=this.makePage(shown),slot=p.items.length;if(slot===p.allocated)this.grow(p);
  const e={comp,shown,page:p,slot,handle:null};p.items.push(e);this.entries.set(comp.id,e);if(comp.type!=='PIPE')this.curves++;
  if(p.items.length===this.capacity)this.markFull(p);
  this.setRanges(p);this.write(e);return true;
 }
 update(comp,shown=comp){
  const e=this.entries.get(comp.id);if(!e||!canBatch(shown))return false;
  if(e.page.key!==this.key(shown)){const selected=this.selected.has(comp.id),hover=this.hover===comp.id;this.remove(comp.id);this.add(comp,shown);if(selected)this.selected.add(comp.id);if(hover)this.hover=comp.id;this.color(this.entries.get(comp.id));return true;}
  e.comp=comp;e.shown=shown;this.write(e);return true;
 }
 remove(id){
  const e=this.entries.get(id);if(!e)return false;
  const p=e.page,last=p.items.pop();p.navigationVersion=++this.navigationVersion;this.entries.delete(id);if(e.comp.type!=='PIPE')this.curves--;this.selected.delete(id);if(this.hover===id)this.hover=null;
  if(last!==e){p.items[e.slot]=last;last.slot=e.slot;this.write(last);}
  if(!p.items.length){for(const l of p.layers){this.byMesh.delete(l.mesh);this.group.remove(l.mesh);l.mesh.geometry.dispose();}this.pages.delete(p);this.rayIndex.delete(p);this.markFull(p);this.dirty.delete(p);}
  else{this.markAvailable(p);this.setRanges(p);this.dirty.add(p);}
  return true;
 }
 flushBounds(){
  // BufferGeometry.computeBoundingBox would include unused capacity. Limit
  // bounding geometry to active vertices, then conservatively bound raycasts.
  for(const p of this.dirty){const bounds=new THREE.Box3();for(const l of p.layers){
   const g=l.mesh.geometry,a=g.getAttribute('position'),box=new THREE.Box3(),v=new THREE.Vector3();
   for(let i=0;i<p.items.length*l.vertices;i++)box.expandByPoint(v.fromBufferAttribute(a,i));if(p.reach)box.expandByScalar(p.reach);
   g.boundingBox=box;g.boundingSphere=box.getBoundingSphere(new THREE.Sphere());bounds.union(box);
  }p.sceneBounds=bounds.translate(p.origin);this.rayIndex.set(p,p.sceneBounds);}
  this.dirty.clear();
 }
 pickCandidates(raycaster){if(!hasIdentityWorld(this.group))return null;this.flushBounds();return new Set(this.rayIndex.query(raycaster.ray,raycaster.params.Line.threshold).flatMap(page=>page.layers.map(l=>l.mesh)));}
 updateLod(){this.flushBounds();}
 hit(intersection){
  const hit=this.byMesh.get(intersection.object);if(!hit||!Number.isInteger(intersection.index))return null;
  const slot=Math.floor(intersection.index/hit.layer.vertices),e=hit.page.items[slot];return e?{comp:e.comp,mesh:e.handle||=({engineeringInstanceId:e.comp.id,userData:{compId:e.comp.id}})}:null;
 }
 select(ids=[]){const previous=this.selected;this.selected=new Set(ids.filter(id=>this.entries.has(id)));for(const id of changedSelection(previous,this.selected)){const e=this.entries.get(id);if(e)this.color(e);}return this.selected.size;}
 setHover(id){const old=this.hover;this.hover=this.entries.has(id)?id:null;if(old===this.hover)return this.hover?1:0;for(const key of new Set([old,this.hover])){const e=this.entries.get(key);if(e)this.color(e);}return this.hover?1:0;}
 // Existing 2D lines were not colored by the mesh-only heatmap.
 setHeatmap(field){this.field=field||'none';}
 exportGroup(){
  const group=new THREE.Group(),owned=[];
  for(const c of this.group.children)if(!c.userData?.engineeringPipeOverview&&!this.byMesh.has(c))group.add(c.clone(true));
  for(const e of this.entries.values()){const bend=pieces(e.shown)>1,obj=(this.profile==='draft2d'?bend?buildDraft2dBend:buildDraft2dPipe:bend?buildBendStick:buildLineStick)(e.shown,this.theme);group.add(obj);owned.push(obj);}
  return {group,dispose:()=>{for(const root of owned)root.traverse(n=>{n.geometry?.dispose?.();n.material?.dispose?.();});}};
 }
 clear(){
  for(const p of this.pages)for(const l of p.layers){this.group.remove(l.mesh);l.mesh.geometry.dispose();}
  this.rayIndex.clear();this.pages.clear();this.available.clear();this.entries.clear();this.curves=0;this.selected.clear();this.hover=null;this.byMesh=new WeakMap();this.dirty.clear();this.edgeMaterial?.dispose();this.dashMaterial?.dispose();this.edgeMaterial=this.dashMaterial=null;
 }
}
