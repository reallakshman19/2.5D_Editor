// Picking with a rectangle in the model: Smart 2D and 3D Edit.
// Dragged to the right it picks what is fully inside, to the left what it touches. Shift adds.
// A press on a picked part, its end or an arrow never gets here: the selection bar takes it first.
import {createViewFrame} from './view-frame.js';
import {partOutline,onScreen,inRectangle} from './part-outline.js';
import {onKey} from '../commands/keys.js';
const field=t=>/^(INPUT|TEXTAREA|SELECT)$/.test(t?.tagName||'')||t?.isContentEditable,START_PX=4,STYLE={inside:['1.5px solid #3b82f6','rgba(59,130,246,.14)'],touching:['1.5px dashed #22c55e','rgba(34,197,94,.14)']};

export function createModelMarquee({container,renderer,active,components,selected,select,search=null,native=()=>false,panning=()=>false,describe=null,status}){
 const canvas=renderer._renderer.domElement;let press=null,swallow=false,hinted=false;
 const box=document.createElement('div'),tag=document.createElement('span');box.className='model-marquee';box.setAttribute('aria-hidden','true');box.hidden=true;box.append(tag);
 box.style.cssText='position:fixed;z-index:60;pointer-events:none;box-sizing:border-box';tag.style.cssText='position:absolute;left:0;bottom:100%;padding:1px 6px;font:12px/18px system-ui,sans-serif;white-space:nowrap;color:#fff;background:rgba(15,23,42,.85);border-radius:4px 4px 0 0';
 document.body.append(box);
 const rectangle=ev=>({left:Math.min(press.x,ev.clientX),right:Math.max(press.x,ev.clientX),top:Math.min(press.y,ev.clientY),bottom:Math.max(press.y,ev.clientY)});
 function down(ev){
  swallow=false;if(ev.button!==0||ev.target!==canvas||ev.pointerType==='touch'||ev.altKey||press||!active()||panning())return;
  press={x:ev.clientX,y:ev.clientY,id:ev.pointerId,shapes:null};
 }
 /** Worked out once, when the drag starts: the view stands still while the rectangle grows. */
 function shapes(){
  const frame=createViewFrame(renderer,false),rect=frame.rect(),out=[];
  for(const c of components()){const s=onScreen(partOutline(c,renderer),frame,rect);if(s&&s.box.right>=rect.left&&s.box.left<=rect.right&&s.box.bottom>=rect.top&&s.box.top<=rect.bottom)out.push({id:c.id,s});}
  return out;
 }
 function found(ev){
  const rect=rectangle(ev),inside=ev.clientX>=press.x;if(native())return {inside,ids:search?.(rect,inside)||[]};
  press.shapes??=shapes();const hits=press.shapes.filter(p=>inRectangle(p.s,rect,inside)),solid=hits.filter(p=>!p.s.light);
  // Guides are helpers: they are picked only when nothing else is in the rectangle.
  return {inside,ids:(solid.length?solid:hits).map(p=>p.id)};
 }
 function move(ev){
  if(!press||ev.pointerId!==press.id)return;if(box.hidden&&Math.hypot(ev.clientX-press.x,ev.clientY-press.y)<START_PX)return;
  const {inside,ids}=found(ev),r=rectangle(ev),[border,fill]=STYLE[inside?'inside':'touching'];
  Object.assign(box.style,{left:r.left+'px',top:r.top+'px',width:r.right-r.left+'px',height:r.bottom-r.top+'px',border,background:fill});tag.textContent=(inside?'Inside: ':'Touching: ')+ids.length;box.hidden=false;
 }
 function take(ids){select(ids,ids.at(-1)||null);const text=ids.length&&describe?.(ids);if(text)status(text,'ok');}
 function stop(){press=null;box.hidden=true;}
 function up(ev){
  if(!press||ev.pointerId!==press.id)return;if(box.hidden){press=null;return;}
  const {ids}=found(ev),before=ev.shiftKey||ev.ctrlKey||ev.metaKey?selected():[],all=[...before.filter(id=>!ids.includes(id)),...ids];stop();swallow=true;setTimeout(()=>{swallow=false;},0);
  if(!ids.length&&before.length)return;take(all);
  if(!all.length&&!hinted){hinted=true;status('Nothing in the rectangle. To move the view: middle button, or Space and drag','active');}
 }
 const key=ev=>{
  if(ev.key==='Escape'&&press){if(!box.hidden){ev.preventDefault();ev.stopImmediatePropagation();swallow=true;}stop();return;}
  if((ev.ctrlKey||ev.metaKey)&&!ev.shiftKey&&!ev.altKey&&ev.key.toLowerCase()==='a'&&!native()&&!field(ev.target)&&!document.querySelector('dialog[open]')&&active()){ev.preventDefault();take(components().filter(c=>c.type!=='GUIDE').map(c=>c.id));}
 };
 const click=ev=>{if(swallow&&ev.target===canvas){swallow=false;ev.stopPropagation();ev.preventDefault();}};
 const listeners=[[container,'pointerdown',down,false],[window,'pointermove',move,true],[window,'pointerup',up,true],[window,'pointercancel',stop,true],[window,'blur',stop,false],[window,'click',click,true]];
 for(const [t,n,f,c] of listeners)t.addEventListener(n,f,c);const offKey=onKey(key);
 return {isOpen:()=>!box.hidden,destroy(){offKey();for(const [t,n,f,c] of listeners)t.removeEventListener(n,f,c);box.remove();}};
}
