// Change, Match and Swap for what is picked: the buttons, the keys and the change panel itself.
import {openChangePanel} from './change-panel.js';
import {partIndex} from './pick-scope.js';
import {pipingBasis,steelBasis} from '../../core/engineering/part-change-basis.js';
import {editStyle} from './edit-style.js';
import {isSteelRoute} from '../../core/engineering/steel-member-edit.js';
import {onKey} from '../commands/keys.js';
const ICON={change:'M4 8h14l-3-3M20 16H6l3 3',match:'M14 5l5 5M16.5 7.5L8 16l-4 4 1-5 8.5-8.5M12 5l7 7',swap:'M7 4v15M4 16l3 3 3-3M17 20V5M14 8l3-3 3 3'};
export function createChangeTools({host,renderer,source,components,resolver,choose,status,pickId,canvas,changed=()=>{}}){
 let panel=null,matching=null;
 const isOpen=()=>Boolean(panel?.isOpen()||matching);
 function open(want={}){
  const s=source();if(!s||s.native||panel?.isOpen())return false;stopMatch();
  panel=openChangePanel({host,renderer,engine:s.engine,resolver,components,ids:s.ids,select:choose,status,want,onClose:()=>{panel=null;changed();}});changed();return Boolean(panel);
 }
 /** What the clicked part has that the picked ones can take over. */
 async function valuesOf(model,part){
  const [ref]=partIndex(model,[part]).values(),route=ref?.routeId&&model.routes.find(r=>r.id===ref.routeId);if(!ref)return null;
  if(route&&isSteelRoute(route)){const now=steelBasis(model,[route.id]).now;return {group:'STEEL',to:{section:now.section[0],...(now.grade[0]?{grade:now.grade[0]}:{})}};}
  if(part.type==='SUPPORT')return null;const b=await pipingBasis(model,[ref],resolver()),one=k=>b.now[k].length===1?b.now[k][0]:undefined,line=part.type==='PIPE';
  const to=Object.fromEntries(Object.entries({size:line?one('size'):undefined,schedule:one('schedule'),rating:one('rating'),specId:line?one('spec'):undefined,subtype:b.component?one('type'):undefined}).filter(([,v])=>v!==undefined));
  return {group:'PIPING',to};
 }
 function match(){
  const s=source();if(!s||s.native)return;editStyle();status('Click the part to copy the values from. Esc cancels','active');host.classList.add('is-matching');
  const own=ev=>{ev.stopPropagation();ev.stopImmediatePropagation();ev.preventDefault();};
  const press=ev=>{if(ev.target!==canvas||ev.button!==0)return;own(ev);},lift=async ev=>{
   if(ev.target!==canvas||ev.button!==0)return;own(ev);const id=pickId(ev),part=id&&components().find(c=>c.id===id);if(!part)return status('Nothing there. Click a pipe, a fitting or steel','active');
   if(s.ids.includes(id))return status('That one is picked itself. Click another part','active');const model=s.engine.getState().model;
   try{const want=await valuesOf(model,part),steel=new Set(model.routes.filter(isSteelRoute).map(r=>r.id)),kinds=new Set([...partIndex(model,components().filter(c=>s.ids.includes(c.id))).values()].map(p=>steel.has(p.routeId)?'STEEL':'PIPING'));if(!matching)return;
    if(want&&!kinds.has(want.group))return status(want.group==='STEEL'?'That is steel, and the picked parts are pipes. Click a pipe or fitting':'That is a pipe part, and the picked parts are steel. Click steel','active');if(!want)return status('A support has no values to copy. Click a pipe, a fitting or steel','active');stopMatch();open({...want,scope:want.group==='STEEL'?'PICKED':'PARTS',match:true});}catch(e){status(e.message,'error');}
  },key=ev=>{if(ev.key==='Escape'){own(ev);stopMatch();status('Nothing changed','idle');}},rows=[['pointerdown',press],['pointerup',lift],['click',press]],offKey=onKey(key);
  for(const [n,f] of rows)window.addEventListener(n,f,true);matching=()=>{offKey();for(const [n,f] of rows)window.removeEventListener(n,f,true);};changed();
 }
 function stopMatch(){if(!matching)return;const off=matching;matching=null;host.classList.remove('is-matching');
  // The click that belongs to this press still comes; it must not pick anything.
  const last=ev=>{if(ev.target===canvas){ev.stopPropagation();ev.preventDefault();}};window.addEventListener('click',last,{capture:true,once:true});setTimeout(()=>window.removeEventListener('click',last,true),0);off();changed();}
 const can=subject=>Boolean(subject&&!subject.native&&subject.changeable);
 function keys(ev){
  if(!ev.altKey||ev.ctrlKey||ev.metaKey||!/^Arrow(Up|Down)$/.test(ev.key)||isOpen()||/^(INPUT|TEXTAREA|SELECT)$/.test(ev.target?.tagName||''))return false;ev.preventDefault();open({step:ev.key==='ArrowUp'?1:-1});return true;
 }
 return {open,match,isOpen,keys,can,close(){stopMatch();panel?.close();},
  actions(subject){if(!can(subject))return [];const type=subject.part.type,swap=subject.kind==='attachment'&&['VALVE','ELBOW'].includes(type);
   return [{label:'Change',icon:ICON.change,run:()=>open()},{label:'Match',icon:ICON.match,run:match},...(swap?[{label:'Swap',icon:ICON.swap,run:()=>open({field:'subtype',scope:'PARTS'})}]:[])];}};
}
