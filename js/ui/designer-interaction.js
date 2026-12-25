import {isViewportCanvasEvent} from './viewport-input-boundary.js';
import {onKey} from '../commands/keys.js';
// Keep the original viewport click aperture; a drag stays a drag even if it returns to its origin.
export function advanceRightGesture(start,event){if(!start||start.id!==event.pointerId)return start;return start.dragged||Math.hypot(event.clientX-start.x,event.clientY-start.y)>4?{...start,dragged:true}:start;}
export function isRightClick(start,event){return Boolean(start&&event.button===2&&start.id===event.pointerId&&!advanceRightGesture(start,event).dragged);}
// Shared pointer semantics for the live piping viewport; native CAD keeps its own tools.
export function installDesignerInteractions(container,{canPick,pick,select,showInspector,getCanvas,onCatalogue,onInsert,onDelete,onFit,getSelected,onEditEndpoint,onEditGeometry,toggle=null,whole=null}){
 let right=null,menu=null;
 const close=()=>{menu?.remove();menu=null;};
 const blocked=ev=>!isViewportCanvasEvent(ev,getCanvas?.()??container.querySelector('canvas'));
 const click=ev=>{if(!canPick()||blocked(ev)||ev.button!==0)return;const hit=pick(ev);if(toggle&&(ev.shiftKey||ev.ctrlKey||ev.metaKey)){if(hit?.comp)toggle(hit.comp);return;}select(hit?.comp||null,hit?.mesh||null,'pick');};
 const double=ev=>{if(!canPick()||blocked(ev))return;const hit=pick(ev);if(!hit?.comp)return;const alone=()=>{select(hit.comp,hit.mesh,'double-click-properties');showInspector();};if(whole)whole(hit.comp,alone);else alone();};
 const down=ev=>{if(!blocked(ev))close();right=ev.button===2&&canPick()&&!blocked(ev)?{x:ev.clientX,y:ev.clientY,id:ev.pointerId,dragged:false}:null;};
 const move=ev=>{right=advanceRightGesture(right,ev);};
 const up=ev=>{
  const start=right;right=null;if(!isRightClick(start,ev)||!canPick()||blocked(ev))return;
  close();const hit=pick(ev);if(hit?.comp)select(hit.comp,hit.mesh,'right-click-selection');else select(null,null,'right-click-empty');
  const comp=hit?.comp,items=comp?[['Properties',showInspector],...(onEditGeometry?(comp.type==='PIPE'?[['Move',()=>onEditGeometry(comp,'move')],['Rotate',()=>onEditGeometry(comp,'rotate')],['Copy connected network',()=>onEditGeometry(comp,'copy')],['Reroute',()=>onEditGeometry(comp,'reroute')]]:comp.type==='SUPPORT'?[['Move support',()=>onEditGeometry(comp,'move')]]:[]):[]),['Find in catalogue',()=>onCatalogue(comp.type)],...(comp.attributes?.ENGINEERING_ATTACHMENT_ID&&['VALVE','FLANGE','TEE','REDUCER'].includes(comp.type)?[['Replace from catalogue',()=>onCatalogue(comp.type,'replace')]]:[]),...(comp.type==='PIPE'?[...(onEditEndpoint?[['Edit endpoint XYZ',()=>onEditEndpoint(comp)]]:[]),['Insert valve',()=>onInsert('VALVE')],['Insert flange',()=>onInsert('FLANGE')],['Insert tee',()=>onInsert('TEE')],['Insert reducer',()=>onInsert('REDUCER')],['Insert support',()=>onInsert('SUPPORT')]]:[]),['Fit model',onFit],['Delete selected',()=>onEditGeometry?onEditGeometry(comp,'delete'):onDelete()]]:[['Open catalogue',()=>onCatalogue()],['Fit model',onFit]];
  menu=document.createElement('div');menu.className='designer-context-menu';menu.setAttribute('role','menu');
  for(const [label,action] of items){const b=document.createElement('button');b.type='button';b.setAttribute('role','menuitem');b.textContent=label;b.onclick=()=>{close();if(!comp||(canPick()&&getSelected?.()?.id===comp.id))action();};menu.append(b);}
  container.append(menu);const rect=container.getBoundingClientRect();menu.style.left=Math.max(0,Math.min(ev.clientX-rect.left,rect.width-menu.offsetWidth))+'px';menu.style.top=Math.max(0,Math.min(ev.clientY-rect.top,rect.height-menu.offsetHeight))+'px';
 };
 const context=ev=>{if(canPick()&&!blocked(ev))ev.preventDefault();};
 const key=ev=>{if(ev.key==='Escape')close();};
 const cancel=()=>{right=null;};
 const bindings=[['click',click],['dblclick',double],['pointerdown',down],['pointermove',move],['pointerup',up],['pointercancel',cancel],['contextmenu',context]];
 for(const [event,fn] of bindings)container.addEventListener(event,fn);
 const offKey=onKey(key,{late:true});
 return ()=>{close();for(const [event,fn] of bindings)container.removeEventListener(event,fn);offKey();};
}
