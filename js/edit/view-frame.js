// What a pointer position means in the open view. Drawings are shown in their own units with Z up;
// the model is shown in metres with Y up, but every value here is in model millimetres.
import {setPreciseCadRay,projectPreciseCadPoint} from '../renderer/cad-camera-fit.js';
import {SCENE_PER_MM,MODEL_AXES_IN_SCENE,scenePoint,modelPoint} from '../../core/engineering/scene-axes.js';
const UNIT={X:{x:1,y:0,z:0},Y:{x:0,y:1,z:0},Z:{x:0,y:0,z:1}},same=p=>({x:p.x,y:p.y,z:p.z});
export const KEYS=['x','y','z'];
export const add=(a,b)=>({x:a.x+b.x,y:a.y+b.y,z:a.z+b.z});
export const minus=(a,b)=>({x:a.x-b.x,y:a.y-b.y,z:a.z-b.z});
export const size=d=>Math.hypot(d.x,d.y,d.z);

export function createViewFrame(renderer,native){
 const T=renderer.getThree(),canvas=renderer._renderer.domElement,ray=new T.Raycaster(),v=p=>new T.Vector3(p.x,p.y,p.z);
 const basis=native?UNIT:MODEL_AXES_IN_SCENE,toScene=native?same:scenePoint,toModel=native?same:modelPoint;
 const rect=()=>canvas.getBoundingClientRect(),camera=()=>renderer._camera;
 /** Client pixels, or null behind the camera. */
 function screen(p,r=rect()){
  const c=camera(),q=v(toScene(p));c.updateMatrixWorld(true);
  if(c.isPerspectiveCamera&&q.clone().applyMatrix4(c.matrixWorldInverse).z>=0)return null;
  const n=native?projectPreciseCadPoint(T,c,q):q.project(c);return {x:r.left+(n.x+1)*r.width/2,y:r.top+(1-n.y)*r.height/2};
 }
 /** How squarely each axis points at the viewer: 0 lies in the picture, 1 points straight out of it. */
 function facing(){const d=camera().getWorldDirection(new T.Vector3());return Object.fromEntries(Object.entries(basis).map(([k,a])=>[k,Math.abs(d.dot(v(a)))]));}
 /** The plane a free drag moves in: level, unless the view is close to a side view. */
 function dragAxis(){const f=facing();return f.Z>=.35?'Z':f.X>f.Y?'X':'Y';}
 function pick(ev,through,axis){
  const r=rect();if(!r.width||!r.height)return null;const x=(ev.clientX-r.left)/r.width*2-1,y=1-(ev.clientY-r.top)/r.height*2,c=camera();c.updateMatrixWorld(true);
  if(native)setPreciseCadRay(T,ray,c,x,y);else ray.setFromCamera({x,y},c);
  const hit=ray.ray.intersectPlane(new T.Plane().setFromNormalAndCoplanarPoint(v(basis[axis]),v(toScene(through))),new T.Vector3());return hit&&toModel(hit);
 }
 /** Model units under one screen pixel at a point. */
 function perPixel(p){
  const c=camera(),h=Math.max(canvas.clientHeight,1),depth=v(toScene(p)).sub(c.position).dot(c.getWorldDirection(new T.Vector3()));
  const span=c.isOrthographicCamera?(c.top-c.bottom)/c.zoom:2*Math.max(depth,1e-9)*Math.tan(c.getEffectiveFOV()*Math.PI/360);return span/h/(native?1:SCENE_PER_MM);
 }
 return {T,native,canvas,basis,rect,screen,facing,dragAxis,pick,perPixel,toScene,toModel,vector:p=>v(toScene(p))};
}
