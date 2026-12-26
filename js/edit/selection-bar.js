// The bar beside the selection: press the object and drag it, pull an arrow, or type the distance.
// The same in 2D Draw, Smart 2D Model and 3D Edit. A subject says what is selected and how it changes;
// a drag that starts on empty canvas is never touched here.
import {attachNativeGizmo} from '../ui/cad/three-edit-gizmo.js';
import {createViewFrame,KEYS,add,minus,size} from './view-frame.js';
import {createDragSnap,niceStep,roundTo} from './drag-snap.js';
import {createDrawingSubject} from './drawing-subject.js';
import {constrainedDelta} from '../ui/cad/three-edit-intent.js';
import {createModelSubject} from './model-subject.js';
import {buildBar,buildBox} from './selection-bar-view.js';
import {createChangeTools} from './change-tools.js';
import {onKey} from '../commands/keys.js';
const START_PX=4,END_PX=11,zero=()=>({x:0,y:0,z:0}),AXES=['X','Y','Z'];

export function createSelectionBar(options){
 const {host,renderer,container,source,busy,panning=()=>false,snapOn=()=>true,status,select=()=>{}}=options,canvas=renderer._renderer.domElement;
 let subject=null,key=null,owner=null,frame=null,gizmo=null,mode=null,drag=null,running=false,swallow=false,queued=false,destroyed=false;
 let clicked=options.clicked||null;const mods={free:false,one:false},view=buildBar(host,{open:kind=>open(kind),remove,run:action=>{cancel();action.run();}}),box=buildBox(host,{changed:typed,apply:()=>void commit(),cancel});
 const changer=createChangeTools({host,renderer,source,components:options.components,resolver:options.resolver,choose:options.choose||(()=>{}),status,pickId:options.pickId,canvas,changed:()=>later()});
 const live=()=>Boolean(subject)&&!running&&!busy()&&!changer.isOpen();

 /* ---- what is selected ---- */
 function refresh(){
  if(destroyed)return;const s=source(),next=s&&[s.native,s.owner?.id??'',s.revision??'',...s.ids].join('|');
  if(!s||next!==key||s.owner!==owner){
   if(drag||running)return;if(next?.split('|').slice(3).join('|')!==key?.split('|').slice(3).join('|'))changer.close();end();subject?.destroy();subject=null;key=next||null;owner=s?.owner;
   if(s){
    frame=createViewFrame(renderer,s.native);
    try{subject=s.native?createDrawingSubject({session:s.session,ids:s.ids,renderer,container,commit:options.commitDrawing}):createModelSubject({engine:s.engine,ids:s.ids,components:options.components(),renderer,pickId:options.pickId,remove:options.removeModelPart});}catch(e){status(e.message,'error');}
    if(subject){arrows(s.native);const operator=subject.rotateOperator?[{label:'Turn valve operator 90°',icon:'rotate',run:()=>subject.rotateOperator()}]:[];view.fill(subject,[...changer.actions(subject),...operator,...options.actions(subject)]);}
   }
  }
  if(mode&&!live()&&!running)end();show();
 }
 const later=()=>{if(queued||destroyed)return;queued=true;requestAnimationFrame(()=>{queued=false;refresh();});};
 function show(){
  const on=live()&&!drag;view.show(on);if(on)place();if(!drag)gizmo?.refresh();
 }
 /** The screen rectangle around the selection, cut to the canvas. */
 function area(){
  const {min,max}=subject,r=frame.rect(),pts=[];for(let i=0;i<8;i++){const s=frame.screen({x:i&1?max.x:min.x,y:i&2?max.y:min.y,z:i&4?max.z:min.z},r);if(s)pts.push(s);}
  if(!pts.length)return null;return {left:Math.min(...pts.map(p=>p.x)),right:Math.max(...pts.map(p=>p.x)),top:Math.min(...pts.map(p=>p.y)),bottom:Math.max(...pts.map(p=>p.y)),canvas:r,anchor:frame.screen(subject.anchor,r)};
 }
 function place(){
  if(!subject||!frame)return;const a=area();view.place(a,subject.ends?.map(p=>frame.screen(p,a?.canvas))||[],clicked);if(mode&&!drag?.moved)box.place(a?.anchor&&{x:a.anchor.x,y:a.anchor.y},a?.canvas);
 }

 /* ---- arrows and rings ---- */
 function arrows(native){
  if(gizmo?.native===native)return;gizmo?.destroy();
  const session={get document(){return native?source()?.session?.document:source()?.engine?.getState().model;},hasDocument:()=>Boolean(subject),selectionManager:{getIds:()=>subject?['selection']:[]}};
  const visible=()=>{const f=frame.facing(),turning=mode?.kind==='rotate';const way=subject?.along?.axis;return AXES.filter(k=>turning?f[k]>.3:f[k]<.94&&(!way||Math.abs(way[k.toLowerCase()])>.999)).map(k=>turning?'R'+k:k);};
  // One element above the canvas host, so an arrow is seen before a selection rectangle can start.
  gizmo=attachNativeGizmo({stage:host.parentElement,renderer,session,cadOnly:native,axisBasis:frame.basis,sizePx:78,getModes:visible,getOperation:()=>mode?.kind==='rotate'?'rotate':'move',
   isActive:ev=>live()&&mode?.kind!=='scale'&&(mode?.kind==='rotate'?subject.can.rotate:mode?.kind==='stretch'||subject.can.move)&&!(ev&&(panning()||options.grip?.(ev))),getAnchor:()=>frame.vector(origin()),
   onDragStart(){grab({arrow:true,kind:mode?.kind||'move',end:mode?.end});},
   onDelta(d,axis){drag.moved=true;slide(frame.toModel(d),axis.toLowerCase());},
   onRotation(axis,degrees){drag.moved=true;turn(axis,degrees);},
   onDragEnd(){finish();},onCancel(){drag=null;show();}});
  gizmo.native=native;
 }
 const origin=()=>mode?.kind==='stretch'&&subject.ends?subject.ends[mode.end]:turnPoint();
 /** What a rotation turns about: the middle of the selection, or the point typed in 3D Edit. */
 const turnPoint=()=>mode?.kind==='rotate'&&mode.about||subject.anchor;
 const note=()=>mode?.about?'about '+KEYS.map(k=>Math.round(mode.about[k]*1000)/1000).join(', '):subject.note;

 /* ---- one change, whichever way it is entered ---- */
 function begin(kind,more={}){mode={kind,delta:zero(),along:0,axis:kind==='rotate'?AXES.reduce((a,b)=>frame.facing()[b]>frame.facing()[a]?b:a):null,angle:0,end:1,factor:1,typed:false,...more};subject.start?.(kind);view.press(kind);}
 function intent(){const {kind,delta,axis,angle,end}=mode;return kind==='scale'?{kind,factor:mode.factor}:kind==='rotate'?{kind,axis,angle,pivot:turnPoint()}:{kind,delta,...(kind==='stretch'?{end}:{})};}
 const changed=()=>mode.kind==='scale'?mode.factor>0&&Math.abs(mode.factor-1)>1e-9:mode.kind==='rotate'?Math.abs(mode.angle)>1e-9:size(mode.delta)>1e-9;
 /** Along the pipe there is one number, not three. */
 const along=mm=>{const a=subject.along.axis;mode.along=mm;return Object.fromEntries(KEYS.map(k=>[k,a[k]*mm]));},onPipe=()=>Boolean(subject?.along&&mode?.kind==='move');
 function preview(){try{if(changed())subject.preview(intent());else subject.clear();}catch(e){status(e.message,'error');}renderer.invalidatePresentation();}
 function open(kind,values=null){
  if(!live())return;if(kind==='delete')return remove();if(!subject.can[kind])return status('Select one part that can do this','active');if(mode)subject.clear();begin(kind,values||{});
  box.open(mode,{ends:subject.ends,note:note(),axes:AXES,along:onPipe()});gizmo?.refresh();place();if(values)preview();box.focus();
 }
 function typed(values){if(!mode)return;const end=mode.end;Object.assign(mode,values,{typed:true});if(values.along!==undefined)mode.delta=along(values.along);if(mode.kind==='stretch'&&mode.end!==end)gizmo?.refresh();preview();}
 function end(){if(!mode&&!drag)return;mode=null;drag=null;subject?.clear();box.close();view.press(null);}
 function cancel(){if(running)return;const was=Boolean(mode||drag);if(drag)swallow=true;end();show();if(was)status('Cancelled; nothing changed','idle');}
 async function commit(){
  if(!mode||running)return;const problem=box.problem();if(problem){status(problem,'error');return;}
  if(!changed()){end();show();return;}
  const what=intent();running=true;view.show(false);box.close();gizmo?.hide();
  try{const done=await subject.commit(what),text=done?.text??done;if(text)status(text+' · Ctrl+Z undoes it',done?.warning?'active':'ok');}
  catch(e){status(e.message,'error');}
  finally{running=false;mode=null;drag=null;subject?.clear();view.press(null);later();}
 }
 async function remove(){if(!live())return;end();begin('delete');mode.delta={x:1,y:0,z:0};await commit();}

 /* ---- pointer ---- */
 function grab(d){
  const fresh=!mode;if(fresh)begin(d.kind,d.end===undefined?{}:{end:d.end});drag={moved:false,fresh,...d};
  const own=mode.kind==='stretch'?[subject.ends[mode.end]]:subject.points;drag.origin=origin();drag.step=niceStep(3*frame.perPixel(drag.origin));
  drag.snap=mode.kind!=='rotate'&&snapOn()?createDragSnap(frame,own,subject.targets()):null;drag.pointer={...pointer};
 }
 function slide(raw,axis=null){
  if(!drag.shown){drag.shown=true;view.show(false);if(!drag.arrow)gizmo?.hide();box.open(mode,{ends:subject.ends,note:note(),axes:AXES,along:onPipe(),following:true});}
  if(onPipe()){const a=subject.along.axis,mm=raw.x*a.x+raw.y*a.y+raw.z*a.z;mode.delta=along(mods.free?mm:roundTo(mm,drag.step));drag.hit=null;return show2(null);}
  if(mods.one&&!axis){const k=KEYS.reduce((a,b)=>Math.abs(raw[b])>Math.abs(raw[a])?b:a);raw={...zero(),[k]:raw[k]};axis=k;}
  const hit=mods.free?null:drag.snap?.find(raw,axis);
  mode.delta=hit?hit.delta:Object.fromEntries(KEYS.map(k=>[k,mods.free?raw[k]:roundTo(raw[k],drag.step)]));
  drag.hit=hit;show2(hit&&frame.screen(hit.point));
 }
 function turn(axis,degrees){mode.axis=axis;mode.angle=mods.free?degrees:Math.round(degrees/5)*5;if(!drag.shown){drag.shown=true;view.show(false);box.open(mode,{note:note(),axes:AXES,along:onPipe(),following:true});}show2(null);}
 function show2(point){box.show(mode,note());box.follow(pointer,frame.rect());view.mark(point,drag.hit?.kind);preview();if(drag.arrow&&mode.kind!=='rotate')gizmo.moveAnchor(frame.vector(add(drag.origin,mode.delta)));}
 function finish(){view.mark(null);if(!drag)return show();const {moved}=drag;drag=null;swallow=true;if(moved&&changed())void commit();else{end();show();}}
 const own=ev=>{ev.stopPropagation();ev.stopImmediatePropagation();};
 let pointer={x:0,y:0};
 function endAt(ev){const e=subject.can.stretch&&subject.ends?.map(p=>frame.screen(p));if(!e||e.some(p=>!p)||Math.hypot(e[0].x-e[1].x,e[0].y-e[1].y)<END_PX*3)return -1;return e.findIndex(p=>Math.hypot(p.x-ev.clientX,p.y-ev.clientY)<=END_PX);}
 function down(ev){
  swallow=false;if(ev.target!==canvas||ev.button!==0||ev.shiftKey||ev.altKey||ev.ctrlKey||ev.metaKey||!live()||panning()||options.grip?.(ev))return;
  if(drag)return cancel();const e=mode&&mode.kind!=='stretch'?-1:endAt(ev),id=e>=0?subject.part.id:subject.hit(ev);
  if(id===null){if(mode)end();return;}
  if(e<0&&!subject.can.move){return;}
  const kind=e>=0?'stretch':['stretch','scale'].includes(mode?.kind)?null:mode?.kind||'move';if(!kind)return;
  own(ev);const axis=frame.dragAxis(),through=e>=0?subject.ends[e]:origin(),start=frame.pick(ev,through,axis);if(!start)return;
  drag={pending:{kind,end:e>=0?e:undefined},id,pointerId:ev.pointerId,x:ev.clientX,y:ev.clientY,axis,through,start,last:start};canvas.setPointerCapture?.(ev.pointerId);
 }
 function move(ev){
  if(!drag||drag.arrow||ev.pointerId!==drag.pointerId)return;own(ev);
  if(!drag.moved){if(Math.hypot(ev.clientX-drag.x,ev.clientY-drag.y)<START_PX)return;const {pending,...rest}=drag;if(pending.kind==='stretch')mode=null;grab({...rest,...pending});drag.moved=true;}
  const p=frame.pick(ev,drag.through,drag.axis);if(!p)return;
  if(mode.kind!=='rotate')return slide(minus(p,drag.start));
  const at=q=>{const d=minus(q,turnPoint());return drag.axis==='Z'?Math.atan2(d.y,d.x):drag.axis==='X'?Math.atan2(d.z,d.y):Math.atan2(d.x,d.z);};let step=(at(p)-at(drag.last))*180/Math.PI;step-=360*Math.round(step/360);drag.last=p;turnBy(step);
 }
 function turnBy(step){drag.total=(drag.total||0)+step;turn(drag.axis,drag.total);}
 function up(ev){if(!drag||drag.arrow||ev.pointerId!==drag.pointerId)return;own(ev);const {moved,id}=drag;if(moved)return finish();drag=null;tap(ev,id);show();}
 /** A press that was not pulled is a click on whatever is there. */
 function tap(ev,id){if(options.click)options.click(ev);else select(id);}
 /* ---- keys, and what the rest of the page must not see ---- */
 let clearable=false;
 const field=t=>/^(INPUT|TEXTAREA|SELECT)$/.test(t?.tagName||'')||t?.isContentEditable;
 function keys(ev){
  // Esc can come before the bar has seen the click that picked the part.
  if(ev.key==='Escape'&&!subject&&!mode&&!drag)refresh();
  if(!mode&&!drag&&live()&&changer.can(subject)&&changer.keys(ev))return own(ev);
  modifiers(ev);clearable=ev.key==='Escape'&&!mode&&!drag&&!subject?.native&&live()&&!field(ev.target)&&!document.querySelector(':popover-open,dialog[open]');if(!mode&&!drag)return;const inside=box.contains(ev.target);
  if(ev.key==='Escape'){own(ev);ev.preventDefault();return cancel();}
  if(field(ev.target)&&!inside)return;
  if(ev.key==='Enter'&&!ev.target.closest?.('button')){own(ev);ev.preventDefault();swallow=Boolean(drag);drag=null;return void commit();}
  if(!inside&&/^[-+.,\d]$/.test(ev.key)&&!ev.ctrlKey&&!ev.metaKey&&mode){
   // Typing while dragging: the drag gives the direction, the keys give the distance.
   own(ev);ev.preventDefault();const k=onPipe()?'along':mode.kind==='scale'?'factor':mode.kind==='rotate'?'angle':KEYS.reduce((a,b)=>Math.abs(mode.delta[b])>Math.abs(mode.delta[a])?b:a),back=(k==='angle'?mode.angle:k==='factor'?1:k==='along'?mode.along:mode.delta[k])<0;
   if(drag){swallow=true;drag=null;view.mark(null);gizmo?.refresh();if(!['angle','along'].includes(k))mode.delta={...zero(),[k]:mode.delta[k]};}
   box.open(mode,{ends:subject.ends,note:note(),axes:AXES,along:onPipe()});box.type(k,(back&&/[\d.,]/.test(ev.key)?'-':'')+ev.key);
  }
 }
 // Esc with nothing else to stop lets go of a selected part, as it does in the drawing.
 const letGo=ev=>{if(clearable&&ev.key==='Escape'){clearable=false;options.clear?.();}};
 function modifiers(ev){const was=mods.free+'|'+mods.one;mods.free=ev.ctrlKey||ev.metaKey;mods.one=ev.shiftKey;return was!==mods.free+'|'+mods.one;}
 const track=ev=>{if(ev.type==='pointerdown'){swallow=false;if(ev.target===canvas)clicked={x:ev.clientX,y:ev.clientY};}pointer={x:ev.clientX,y:ev.clientY};modifiers(ev);};
 // An arrow that was pressed but not pulled is a click on the part behind it; over empty canvas nothing changes.
 const lifted=ev=>{queueMicrotask(()=>{if(!drag?.arrow||drag.moved)return;const {fresh}=drag;drag=null;swallow=true;if(!fresh)return;end();const id=subject?.native?subject.hit(ev):options.pickId?.(ev);if(id==null)return;tap(ev,id);swallow=Boolean(options.click||subject?.native);});later();};
 const release=ev=>{if(swallow&&ev.type==='click'){swallow=false;if(ev.target===canvas){ev.stopPropagation();ev.preventDefault();}}later();};
 const listeners=[[host,'pointerdown',down],[host,'pointermove',move],[host,'pointerup',up],[host,'pointercancel',()=>drag&&cancel()],[window,'pointermove',track],[window,'pointerdown',track],[window,'keyup',ev=>{modifiers(ev);later();}],[window,'click',release],[window,'pointerup',lifted]];
 for(const [t,n,f] of listeners)t.addEventListener(n,f,true);const offKeys=[onKey(keys),onKey(letGo,{late:true})];
 let moving=false;const follow=()=>{clicked=null;if(moving||!subject)return;moving=true;requestAnimationFrame(()=>{moving=false;if(!destroyed&&subject&&!view.hidden())place();});};
 renderer._controls.addEventListener('change',follow);const resized=new ResizeObserver(follow);resized.observe(host);
 return {refresh:later,open,change(kind){
   if(kind==='match'&&subject?.part.type==='GUIDE')return options.guideMatch?.();
   if(!changer.can(subject))return status(subject?'This works on pipes, fittings and steel':'Pick a part first','active');
   if(kind==='swap'&&!(subject.kind==='attachment'&&['VALVE','ELBOW'].includes(subject.part.type)))return status('Pick a valve or an elbow to swap','active');
   return kind==='match'?changer.match():changer.open(kind==='swap'?{field:'subtype',scope:'PARTS'}:{});
  },close:()=>{changer.close();if(!running){end();show();}},isOpen:()=>Boolean(mode||drag||changer.isOpen()),
  captureDraft(){if(!mode||running||!subject?.native)return null;const s=source();return {engine:s.session,model:s.session.document,revision:s.session.document.revision,componentId:s.ids.at(-1),selectionIds:[...s.ids],intent:draftOf(mode,turnPoint())};},
  /** Goes on with a change begun in the numeric panel of 3D Edit, with the same point, axis lock and grid. */
  resume(d){
   if(d.kind==='delete')return status('Nothing deleted yet; press Delete to remove the selection','active');
   if(d.kind!=='rotate'){let delta=zero();try{delta=constrainedDelta(d.delta,d.lock||'XYZ',String(d.grid||'').trim()?d.grid:null);}catch{/* a number was still missing */}return open(d.kind,{delta});}
   const about=KEYS.every(k=>String(d.pivot?.[k]??'').trim()&&Number.isFinite(Number(d.pivot[k])))?Object.fromEntries(KEYS.map(k=>[k,Number(d.pivot[k])])):null,middle=!about||size(minus(about,subject.anchor))<1e-6;
   open('rotate',{axis:d.axis||'Z',angle:Number(d.angle)||0,...(middle?{}:{about})});
  },
  destroy(){changer.close();destroyed=true;mode=null;drag=null;for(const [t,n,f] of listeners)t.removeEventListener(n,f,true);for(const f of offKeys)f();renderer._controls.removeEventListener('change',follow);resized.disconnect();subject?.destroy();gizmo?.destroy();view.destroy();box.destroy();}};
}
// The form the numeric panel of 3D Edit reads, so an unfinished move goes along to the other view.
function draftOf(mode,anchor){
 const text=p=>Object.fromEntries(KEYS.map(k=>[k,String(p[k])]));
 return {operation:'native-transform',kind:mode.kind,lock:'XYZ',delta:text(mode.delta),axis:mode.axis||'Z',pivot:text(anchor),angle:String(mode.angle||''),nudge:'',grid:'',aperture:'',snapType:'All',enabled:true,previewed:mode.kind==='rotate'?Boolean(mode.angle):size(mode.delta)>0};
}
