// Finds the pipe under the pointer by its axis: from any side, also where the pipe is thin on the screen.
import {modelPoint,modelDirection,scenePoint} from '../../core/engineering/scene-axes.js';
const dot=(a,b)=>a.x*b.x+a.y*b.y+a.z*b.z,sub=(a,b)=>({x:a.x-b.x,y:a.y-b.y,z:a.z-b.z});
export const along=(f,s)=>({x:f.a.x+f.axis.x*s,y:f.a.y+f.axis.y*s,z:f.a.z+f.axis.z*s});
/** The place on a pipe that is nearest to a line of sight. A pipe seen end-on has no such place: its middle, marked. */
export function stationOnRay(frame,origin,dir){
 const w=sub(frame.a,origin),b=dot(frame.axis,dir),d=dot(frame.axis,w),e=dot(dir,w),den=1-b*b;
 if(den<1e-6)return {stationMm:frame.length/2,endOn:true};return {stationMm:Math.max(0,Math.min(frame.length,(b*e-d)/den)),endOn:false};
}
/** All pipes within reach of the pointer, the best one first: nearest on the screen, and of those that cover each other the front one. */
export function pipesUnder(renderer,frames,ev,{reach=14}={}){
 const T=renderer.getThree(),r=renderer._renderer.domElement.getBoundingClientRect(),cam=renderer._camera,ray=new T.Raycaster(),v=new T.Vector3();cam.updateMatrixWorld();
 ray.setFromCamera({x:(ev.clientX-r.left)/r.width*2-1,y:1-(ev.clientY-r.top)/r.height*2},cam);const o=modelPoint(ray.ray.origin),d=modelDirection(ray.ray.direction),out=[];
 const seen=p=>{const q=scenePoint(p);v.set(q.x,q.y,q.z).project(cam);return {x:r.left+(v.x+1)/2*r.width,y:r.top+(1-v.y)/2*r.height,z:v.z};};
 for(const frame of frames){
  const s=stationOnRay(frame,o,d),point=along(frame,s.stationMm),q=seen(point);if(!(q.z>-1&&q.z<1))continue;
  // Inside the body of a thick pipe counts as on its axis.
  const px=Math.hypot(q.x-ev.clientX,q.y-ev.clientY),od=Number(frame.segment.properties?.odMm??frame.route.spec?.odMm)||Number(frame.segment.properties?.size??frame.route.spec?.size)||0;let half=0;
  if(od&&px>reach&&px<200){const side=new T.Vector3(1,0,0).applyQuaternion(cam.quaternion),m=modelDirection(side),e=seen({x:point.x+m.x*od/2,y:point.y+m.y*od/2,z:point.z+m.z*od/2});half=Math.hypot(e.x-q.x,e.y-q.y);}
  const off=Math.max(0,px-half);if(off<=reach)out.push({frame,point,px:off,depth:q.z,...s});
 }
 return out.sort((a,b)=>Math.floor(a.px/5)-Math.floor(b.px/5)||a.depth-b.depth||a.px-b.px);
}
/** The pipe nearest to a typed point, within reachMm. */
export function pipeNear(frames,p,reachMm=100){
 let best=null;for(const frame of frames){const s=Math.max(0,Math.min(frame.length,dot(sub(p,frame.a),frame.axis))),q=along(frame,s),mm=Math.hypot(q.x-p.x,q.y-p.y,q.z-p.z);if(mm<=reachMm&&!(best?.mm<=mm))best={frame,stationMm:s,point:q,mm};}return best;
}
/** What is at an end of the pipe, and how far the point to measure from lies beyond it: the corner of an elbow, else the face. */
export function endOf(p,components,ownId){
 const at=q=>q&&Math.hypot(q.x-p.x,q.y-p.y,q.z-p.z)<.6;let pipe=null;
 for(const c of components){const g=c.geometry||{};if(c.id===ownId||c.type==='SUPPORT'||!(at(g.ep1)||at(g.ep2)||at(g.bp)))continue;
  if(/^(ELBOW|BEND)$/.test(c.type)&&g.cp)return {name:'corner',beyondMm:Math.hypot(g.cp.x-p.x,g.cp.y-p.y,g.cp.z-p.z)};if(c.type==='PIPE'){pipe=c;continue;}return {name:c.type.toLowerCase().replace(/[-_]+/g,' '),beyondMm:0};}
 return {name:pipe?'corner':'open end',beyondMm:0,open:!pipe};
}
