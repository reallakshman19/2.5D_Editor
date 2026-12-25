// A see-through copy of what is being moved, as the view shows it. Above a limit it is drawn as centre lines.
import {buildMesh} from '../../domains/piping/geometry-builder.js';
import {solidOutline} from '../../core/engineering/solid-outline.js';
import {scenePoint,MODEL_AXES_IN_SCENE} from '../../core/engineering/scene-axes.js';
import {isBareCorner,ShownCorners} from '../../core/engineering/shown-corners.js';
const SOLIDS=60,COLOR=0x38bdf8,finite=p=>p&&[p.x,p.y,p.z].every(Number.isFinite);
/** The centre line of a part: a bend follows its circle, everything else is straight. */
export function centreLine({type,geometry:g={}}){
 if(!/^(ELBOW|BEND)$/.test(type)||![g.ep1,g.cp,g.ep2].every(finite))return [g.ep1,g.ep2];
 // A circle through both ends, as a weighted curve: the weight is half the straight distance over the length of a leg.
 const leg=Math.hypot(g.cp.x-g.ep1.x,g.cp.y-g.ep1.y,g.cp.z-g.ep1.z),w=leg>0?Math.hypot(g.ep2.x-g.ep1.x,g.ep2.y-g.ep1.y,g.ep2.z-g.ep1.z)/2/leg:1;
 return Array.from({length:9},(_,i)=>{const t=i/8,a=(1-t)*(1-t),b=2*w*t*(1-t),c=t*t,p={};for(const k of ['x','y','z'])p[k]=(a*g.ep1[k]+b*g.cp[k]+c*g.ep2[k])/(a+b+c);return p;});
}
/** With `symbols`, the flat views show the parts as they will be drawn there, not only their centre lines. */
export function createModelGhost(renderer,{symbols=false}={}){
 const T=renderer.getThree();let root=null,moving=null,fixed=null,held=[];
 const v=p=>{const q=scenePoint(p);return new T.Vector3(q.x,q.y,q.z);};
 function lines(list){const pts=[];for(const c of list){const o=solidOutline(c);if(o){for(const [a,b] of [...o.edges,...(o.line?[o.line]:[])])pts.push(v(a),v(b));continue;}const g=c.geometry||{},row=c.type==='GUIDE'?g.points||[]:centreLine(c);for(let i=1;i<row.length;i++)if(finite(row[i-1])&&finite(row[i]))pts.push(v(row[i-1]),v(row[i]));}
  if(!pts.length)return null;const o=new T.LineSegments(new T.BufferGeometry().setFromPoints(pts),new T.LineBasicMaterial({color:COLOR,depthTest:false,transparent:true}));o.renderOrder=1001;o.raycast=()=>{};return o;}
 function solids(list){const g=new T.Group();for(const c of list){let mesh=null;try{mesh=c.type==='GUIDE'?null:buildMesh(c,renderer._theme,{visualProfile:'3d'});}catch{/* shown as a line */}if(!mesh)continue;
   mesh.traverse(o=>{o.raycast=()=>{};if(o.material){for(const m of [o.material].flat())m.dispose?.();o.material=new T.MeshBasicMaterial({color:COLOR,transparent:true,opacity:.35,depthWrite:false});}});g.add(mesh);}return g;}
 function flat(list){const g=new T.Group();for(const c of list){let mesh=null;try{mesh=c.type==='GUIDE'?null:buildMesh(c,renderer._theme,{lineDiagram:renderer._lineDiagram,visualProfile:renderer._visualProfile});}catch{/* its centre line is there */}if(!mesh)continue;
   mesh.traverse(o=>{o.raycast=()=>{};if(!o.material)return;for(const m of [o.material].flat())m.dispose?.();o.renderOrder=1001;o.material=o.isLine?new T.LineBasicMaterial({color:COLOR,depthTest:false,transparent:true}):new T.MeshBasicMaterial({color:COLOR,transparent:true,opacity:.3,depthTest:false,depthWrite:false,side:T.DoubleSide});});g.add(mesh);}return g;}
 // A bend goes with its pipes. A pipe that leaves the other one behind is straight to its end again.
 const parts=all=>{const own=new ShownCorners().load(all),list=[...all.map(c=>own.shown(c)).filter(c=>!isBareCorner(c)),...own.extra()],g=new T.Group(),l=lines(list);if(l)g.add(l);if(list.length<=SOLIDS&&renderer._visualProfile==='3d')g.add(solids(list));else if(symbols&&list.length<=SOLIDS)g.add(flat(list));return g;};
 const free=o=>{o?.traverse(n=>{n.geometry?.dispose?.();for(const m of [n.material].flat())m?.dispose?.();});o?.parent?.remove(o);};
 function open(){if(root)return;root=new T.Group();root.name='Selection preview';renderer.addOverlayGroup(root,{quiet:true});}
 function clear(){if(!root)return;free(moving);free(fixed);moving=fixed=null;renderer.removeOverlayGroup(root);root=null;}
 return {clear,
  show(list,intent,pivot){
   if(!root||!moving){open();moving=parts(held=list);moving.matrixAutoUpdate=false;root.add(moving);}
   if(intent.kind==='rotate'){const p=v(pivot),a=MODEL_AXES_IN_SCENE[intent.axis];moving.matrix.makeTranslation(p.x,p.y,p.z).multiply(new T.Matrix4().makeRotationAxis(new T.Vector3(a.x,a.y,a.z),intent.angle*Math.PI/180)).multiply(new T.Matrix4().makeTranslation(-p.x,-p.y,-p.z));}
   else if(intent.kind==='scale'){const p=v(pivot),f=intent.factor;moving.matrix.makeTranslation(p.x,p.y,p.z).multiply(new T.Matrix4().makeScale(f,f,f)).multiply(new T.Matrix4().makeTranslation(-p.x,-p.y,-p.z));}
   else{const d=v(intent.delta);moving.matrix.makeTranslation(d.x,d.y,d.z);}
   moving.matrixWorldNeedsUpdate=true;renderer.invalidatePresentation();
  },
  extend(list){if(!moving)return;const all=parts(held=[...held,...list]);all.matrixAutoUpdate=false;all.matrix.copy(moving.matrix);all.matrixWorldNeedsUpdate=true;free(moving);root.add(moving=all);renderer.invalidatePresentation();},
  line(points){open();free(moving);moving=lines([{type:'GUIDE',geometry:{points}}]);if(moving)root.add(moving);renderer.invalidatePresentation();},
  follow(list){open();free(fixed);fixed=null;if(list.length){fixed=parts(list);root.add(fixed);}renderer.invalidatePresentation();},
 };
}
