import * as THREE from 'three';
import {toThree,SCALE} from '../../geometry/pipe-geometry.js';
import {setUserData} from '../../js/vendor/buildDraftingScene.js';
// Render authoritative samples, with origin-relative vertices; WebGL lineweight is not guaranteed.
export function buildGuidePresentation(comp,themeColor,{legacyDashed=false}={}){
 const a=comp.attributes||{},g=comp.geometry||{},ann=g.annotation,points=g.points||[],anchor=points[0]||g.origin;if(!anchor)return null;
 const broken=a['ENGINEERING-DIMENSION-STATUS']==='BROKEN',origin=toThree(anchor),local=p=>toThree(p).sub(origin),
  color=broken?0xd98f2d:Number.isInteger(a.guideColor)?a.guideColor:themeColor,scale=Number.isFinite(a.guideLineTypeScale)&&a.guideLineTypeScale>0?a.guideLineTypeScale:1,
  dashed=broken||a.guideLineType==='R03_DASHED'||!a.guideLineType&&legacyDashed;
 const root=new THREE.Group();root.position.copy(origin);setUserData(root,comp);
 const material=()=>dashed?new THREE.LineDashedMaterial({color,dashSize:100*SCALE*scale,gapSize:50*SCALE*scale,depthWrite:false}):new THREE.LineBasicMaterial({color,depthWrite:false});
 const add=pts=>{if(pts.length<2)return;const line=new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts.map(local)),material());if(dashed)line.computeLineDistances();setUserData(line,comp);root.add(line);};
 if(ann){for(const seg of ann.segments)add(seg);if(ann.boundary){const b=ann.boundary.map(local),flat=ann.boundary.map(p=>new THREE.Vector2(p.x-anchor.x,p.y-anchor.y)),tri=THREE.ShapeUtils.triangulateShape(flat,[]),geometry=new THREE.BufferGeometry().setFromPoints(b);geometry.setIndex(tri.flat());geometry.computeVertexNormals();const mesh=new THREE.Mesh(geometry,new THREE.MeshBasicMaterial({color,side:THREE.DoubleSide,depthWrite:false}));setUserData(mesh,comp);root.add(mesh);}return root;}
 add(points);return root;
}
