// The small form of a drawing tool, and how its clicks become points: at the level of the form, in
// line with the last point when nearly so, and rounded to a value that is easy to read.
import {el} from '../ui/steel-fields.js';
import {modelSnapTolerance} from '../renderer/engineering-hud-snap.js';
import {niceStep,roundTo} from './drag-snap.js';
export const mm=n=>Math.round(n*10)/10+' mm';
export function toolPanel(host,name,{close}){
 host.querySelector('.edit-to-model')?.dispatchEvent(new Event('retire'));
 const root=el('section'),head=el('header'),x=el('button','×'),form=el('div'),hint=el('p'),problem=el('p'),title=el('strong',name);
 root.className='edit-to-model edit-profile';root.dataset.geometryControls='true';root.setAttribute('aria-label',name);
 for(const e of ['pointerdown','pointerup','click','dblclick','wheel'])root.addEventListener(e,ev=>ev.stopPropagation());
 // Typing in the form is not a shortcut for another tool; Esc still ends this one.
 root.addEventListener('keydown',ev=>{if(ev.key==='Escape'){ev.preventDefault();ev.stopPropagation();close();}else if(!ev.ctrlKey&&!ev.metaKey)ev.stopPropagation();});root.addEventListener('retire',close);
 x.type='button';x.setAttribute('aria-label','Close');x.onclick=close;hint.setAttribute('role','status');problem.setAttribute('role','alert');problem.className='edit-problem';
 head.append(title,x);root.append(head,hint,problem,form);host.append(root);movable(root,head,host);return {root,form,hint,problem};
}
/** The form can be pulled aside by its title when it covers the place to draw. */
export function movable(root,head,host){
 let from=null;head.addEventListener('pointerdown',e=>{if(e.button||e.target.closest('button'))return;const r=root.getBoundingClientRect();from={x:e.clientX-r.left,y:e.clientY-r.top};head.setPointerCapture(e.pointerId);});
 head.addEventListener('pointermove',e=>{if(!from)return;const h=host.getBoundingClientRect(),put=(v,size,all)=>Math.max(8,Math.min(v,all-size-8))+'px';root.style.right='auto';root.style.left=put(e.clientX-from.x-h.left,root.offsetWidth,h.width);root.style.top=put(e.clientY-from.y-h.top,Math.min(root.offsetHeight,120),h.height);});
 for(const n of ['pointerup','pointercancel'])head.addEventListener(n,()=>{from=null;});
}
export function drawnPoint(renderer,{point,snapped,straight,last},level){
 if(!point)return null;const p={x:point.x,y:point.y,z:level};if(snapped)return p;
 const canvas=renderer._renderer.domElement,step=niceStep(3*modelSnapTolerance(renderer,renderer._camera,canvas.clientHeight,1,point));
 if(last){const dx=p.x-last.x,dy=p.y-last.y,flat=Math.abs(dy)<=Math.abs(dx)?'y':'x',small=Math.min(Math.abs(dx),Math.abs(dy)),big=Math.max(Math.abs(dx),Math.abs(dy));if(straight||small<big*.05)p[flat]=last[flat];
  for(const k of ['x','y'])if(p[k]!==last[k])p[k]=last[k]+roundTo(p[k]-last[k],step);return p;}
 return {...p,x:roundTo(p.x,step),y:roundTo(p.y,step)};
}
export const same=(a,b,tol=1)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)<=tol;
/** Choices of the named materials for a form; what a part has now stays possible. */
export function materialChoices(names,now){return [['','None'],...(now&&!names.includes(now)?[[now,now]]:[]),...names.map(n=>[n,n])];}
