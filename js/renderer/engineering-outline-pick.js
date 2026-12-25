// In the line view a part is drawn as an outline. A click inside it, away from every line, still
// means that part. The smallest outline around the pointer wins, so a column is found inside a beam.
import * as THREE from 'three';
import {isSolidType} from '../../core/engineering/shape-solid.js';
import {SCENE_PER_MM} from '../../core/engineering/scene-axes.js';
const WITHOUT_BODY=new Set(['GUIDE','ANNOTATION','DIMENSION','NOTE']),v=new THREE.Vector3();
/** The convex hull of points on the screen, counter-clockwise. */
export function screenHull(points){
 const p=[...points].sort((a,b)=>a.x-b.x||a.y-b.y);if(p.length<3)return p;const turn=(o,a,b)=>(a.x-o.x)*(b.y-o.y)-(a.y-o.y)*(b.x-o.x);
 const half=list=>{const h=[];for(const q of list){while(h.length>1&&turn(h.at(-2),h.at(-1),q)<=0)h.pop();h.push(q);}h.pop();return h;};
 return [...half(p),...half(p.reverse())];
}
/** The area of the hull if the point lies in it, else null. */
export function areaAround(hull,x,y){
 if(hull.length<3)return null;let area=0;
 for(let i=0;i<hull.length;i++){const a=hull[i],b=hull[(i+1)%hull.length];if((b.x-a.x)*(y-a.y)-(b.y-a.y)*(x-a.x)<0)return null;area+=a.x*b.y-b.x*a.y;}
 return area/2;
}
/** An upright member is a small outline among long beams. A click inside it means it, also where a beam's line is near. */
export function pickUpright(renderer,ndcX,ndcY,hit){
 if(hit?.comp?.type!=='STEEL-MEMBER')return hit;const near=(p,q)=>Math.abs(p-q)<.06,at=p=>{v.set(p.x,p.z,-p.y).multiplyScalar(SCENE_PER_MM).project(renderer._camera);return near(v.x,ndcX)&&near(v.y,ndcY);};
 return pickInsideOutline(renderer,ndcX,ndcY,c=>c.type==='STEEL-MEMBER'&&at(c.geometry.ep1)&&at(c.geometry.ep2))||hit;
}
export function pickInsideOutline(renderer,ndcX,ndcY,only=null){
 if(renderer._isCadMode||renderer._visualProfile==='3d')return null;
 const camera=renderer._camera,canvas=renderer._renderer.domElement,w=canvas.clientWidth/2,h=canvas.clientHeight/2;camera.updateMatrixWorld();let best=null;
 for(const root of [...renderer._meshGroup.children,...renderer._symbolGroup.children]){
  const comp=renderer._meshIndex.get(root.uuid)||renderer._compIndex.get(root.userData?.compId);if(!root.visible||!comp?.geometry||!(comp.geometry.ep1&&comp.geometry.ep2||isSolidType(comp.type))||WITHOUT_BODY.has(comp.type)||only&&!only(comp))continue;
  const points=[];root.updateWorldMatrix(true,true);
  root.traverse(o=>{const a=o.geometry?.attributes?.position;if(!a||o.isInstancedMesh)return;for(let i=0;i<a.count;i++){v.fromBufferAttribute(a,i).applyMatrix4(o.matrixWorld).project(camera);if(Math.abs(v.z)<=1)points.push({x:v.x*w,y:v.y*h});}});
  const area=areaAround(screenHull(points),ndcX*w,ndcY*h);if(area!==null&&(!best||area<best.area))best={area,comp,mesh:root};
 }
 return best&&{comp:best.comp,mesh:best.mesh};
}
