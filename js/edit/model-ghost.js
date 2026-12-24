// A see-through copy of what is being moved. Above a limit it is drawn as centre lines.
import {buildMesh} from '../../domains/piping/geometry-builder.js';
import {solidOutline} from '../../core/engineering/solid-outline.js';
import {scenePoint,MODEL_AXES_IN_SCENE} from '../../core/engineering/scene-axes.js';
const SOLIDS=60,COLOR=0x38bdf8,finite=p=>p&&[p.x,p.y,p.z].every(Number.isFinite);
export function createModelGhost(renderer){
 const T=renderer.getThree();let root=null,moving=null,fixed=null;
 const v=p=>{const q=scenePoint(p);return new T.Vector3(q.x,q.y,q.z);};
 function lines(list){const pts=[];for(const c of list){const o=solidOutline(c);if(o){for(const [a,b] of [...o.edges,...(o.line?[o.line]:[])])pts.push(v(a),v(b));continue;}const g=c.geometry||{},row=c.type==='GUIDE'?g.points||[]:[g.ep1,g.ep2];for(let i=1;i<row.length;i++)if(finite(row[i-1])&&finite(row[i]))pts.push(v(row[i-1]),v(row[i]));}
  if(!pts.length)return null;const o=new T.LineSegments(new T.BufferGeometry().setFromPoints(pts),new T.LineBasicMaterial({color:COLOR,depthTest:false,transparent:true}));o.renderOrder=1001;o.raycast=()=>{};return o;}
 function solids(list){const g=new T.Group();for(const c of list){let mesh=null;try{mesh=c.type==='GUIDE'?null:buildMesh(c,renderer._theme,{visualProfile:'3d'});}catch{/* shown as a line */}if(!mesh)continue;
   mesh.traverse(o=>{o.raycast=()=>{};if(o.material){for(const m of [o.material].flat())m.dispose?.();o.material=new T.MeshBasicMaterial({color:COLOR,transparent:true,opacity:.35,depthWrite:false});}});g.add(mesh);}return g;}
 const parts=list=>{const g=new T.Group(),l=lines(list);if(l)g.add(l);if(list.length<=SOLIDS&&renderer._visualProfile==='3d')g.add(solids(list));return g;};
 const free=o=>{o?.traverse(n=>{n.geometry?.dispose?.();for(const m of [n.material].flat())m?.dispose?.();});o?.parent?.remove(o);};
 function open(){if(root)return;root=new T.Group();root.name='Selection preview';renderer.addOverlayGroup(root,{quiet:true});}
 function clear(){if(!root)return;free(moving);free(fixed);moving=fixed=null;renderer.removeOverlayGroup(root);root=null;}
 return {clear,
  show(list,intent,pivot){
   if(!root||!moving){open();moving=parts(list);moving.matrixAutoUpdate=false;root.add(moving);}
   if(intent.kind==='rotate'){const p=v(pivot),a=MODEL_AXES_IN_SCENE[intent.axis];moving.matrix.makeTranslation(p.x,p.y,p.z).multiply(new T.Matrix4().makeRotationAxis(new T.Vector3(a.x,a.y,a.z),intent.angle*Math.PI/180)).multiply(new T.Matrix4().makeTranslation(-p.x,-p.y,-p.z));}
   else if(intent.kind==='scale'){const p=v(pivot),f=intent.factor;moving.matrix.makeTranslation(p.x,p.y,p.z).multiply(new T.Matrix4().makeScale(f,f,f)).multiply(new T.Matrix4().makeTranslation(-p.x,-p.y,-p.z));}
   else{const d=v(intent.delta);moving.matrix.makeTranslation(d.x,d.y,d.z);}
   moving.matrixWorldNeedsUpdate=true;renderer.invalidatePresentation();
  },
  extend(list){if(moving){moving.add(parts(list));renderer.invalidatePresentation();}},
  line(points){open();free(moving);moving=lines([{type:'GUIDE',geometry:{points}}]);if(moving)root.add(moving);renderer.invalidatePresentation();},
  follow(list){open();free(fixed);fixed=null;if(list.length){fixed=parts(list);root.add(fixed);}renderer.invalidatePresentation();},
 };
}
