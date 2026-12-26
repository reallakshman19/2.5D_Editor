// The before/after list of a change, for pipe and for steel. Every value is tried on the model first;
// nothing changes before Apply, and Apply is one undo step.
import {planPartChange} from '../../core/engineering/part-change-plan.js';
import {pipingBasis,steelBasis,nextSize,nextSection} from '../../core/engineering/part-change-basis.js';
import {planSteelChange,steelChangeRows} from '../../core/engineering/steel-change-plan.js';
import {newFindings} from '../../core/engineering/parts-agree.js';
import {isSteelRoute} from '../../core/engineering/steel-member-edit.js';
import {routeRecords} from '../../core/engineering/network-record-index.js';
import {routeModelToComponents} from '../../editor/route-engine-utils.js';
import {createCommand,CommandTypes} from '../../editor/command-types.js';
import {partIndex} from './pick-scope.js';
import {createModelGhost} from './model-ghost.js';
import {movable} from './tool-panel.js';
import {editStyle} from './edit-style.js';
import {scenePoint} from '../../core/engineering/scene-axes.js';
import {onKey} from '../commands/keys.js';
const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;},GHOST_PARTS=600;
const keyOf=p=>(p.routeId||'')+'\n'+p.id,plural=(n,w)=>n+' '+w+(n===1?'':'s');
const SCOPE={PARTS:b=>b.one?'this part':'picked parts',TO_REDUCER:()=>'to next reducer',LINE:()=>'whole line',CLASS:()=>'whole class',PICKED:b=>b.one?'this '+b.name.toLowerCase():'picked parts',ALIKE:b=>'all alike',LEVEL:()=>'alike on this level',FRAME:()=>'alike in this frame'};

/** want: {to, scope, keep, group, field} – values to start with. Returns {close, replan}. */
export function openChangePanel({host,renderer,engine,resolver,components,ids,select,status,want={},onDone=()=>{},onClose=()=>{}}){
 host.querySelector('.change-panel')?.dispatchEvent(new Event('retire'));editStyle();
 const model=engine.getState().model,routes=routeRecords(model.routes),chosen=new Set(ids),index=partIndex(model,components()),refs=ids.map(id=>index.get(id)).filter(Boolean),steel=refs.filter(p=>p.routeId&&isSteelRoute(routes.get(p.routeId))),pipes=refs.filter(p=>!steel.includes(p)&&!isSupport(p));
 function isSupport(p){return Boolean(p.routeId&&routes.get(p.routeId)?.engineering?.some(e=>e.id===p.id&&e.type==='SUPPORT'));}
 if(!steel.length&&!pipes.length){status(refs.length?'Supports follow their pipe. Pick a pipe, a fitting or steel to change':'Pick a pipe, a fitting or steel first','active');return null;}
 const root=el('section',undefined,'change-panel'),head=el('header'),title=el('h2','Change'),x=el('button','×'),group=el('div',undefined,'change-group'),fields=el('div',undefined,'change-fields'),options=el('div',undefined,'change-options'),list=el('div',undefined,'change-list'),foot=el('footer'),note=el('p'),cancel=el('button','Cancel'),apply=el('button','Apply','is-main');
 root.dataset.geometryControls='true';root.setAttribute('role','dialog');root.setAttribute('aria-label','Change picked parts');note.setAttribute('role','status');for(const b of [x,cancel,apply])b.type='button';x.setAttribute('aria-label','Close');
 head.append(title,x);foot.append(note,cancel,apply);root.append(head,group,fields,options,list,foot);host.append(root);movable(root,head,host);head.addEventListener('pointermove',()=>{if(root.style.left)root.classList.add('is-moved');});
 for(const e of ['pointerdown','pointerup','click','dblclick','wheel','contextmenu'])root.addEventListener(e,ev=>ev.stopPropagation());
 const ghost=createModelGhost(renderer),state={group:want.group||(pipes.length?'PIPING':'STEEL'),to:{},scope:null,keep:want.keep||'CENTRE',answers:{}},component=new Map([...index].map(([id,p])=>[keyOf(p),id]));let basis=null,plan=null,ticket=0,busy=false,gone=false;
 const shown=parts=>{renderer.highlightEntityIds(parts?parts.map(p=>component.get(typeof p==='string'?p+'\nmember':keyOf(p))??component.get('\n'+p.id)).filter(Boolean):[...chosen]);renderer.invalidatePresentation?.();};

 /* ---- the fields ---- */
 function field(name,label,now,choices,{typed=false,long=false}={}){
  const w=el('label'),c=el(typed?'input':'select'),present=now.length?now.join(', '):typed?'':'as now';w.append(el('span',label),c);c.setAttribute('aria-label',label);c.dataset.field=name;
  if(typed){const data=el('datalist');data.id='change-'+name;for(const [v,text] of choices){const o=el('option');o.value=v;if(text)o.label=text;data.append(o);}c.setAttribute('list',data.id);c.placeholder=present;c.autocomplete='off';c.spellcheck=false;c.classList.toggle('is-long',long);w.append(data);}
  else for(const [v,text] of [['',present],...choices.filter(([v])=>!(now.length===1&&now[0]===v))]){const o=el('option',text);o.value=v;c.append(o);}
  c.value=state.to[name]??'';w.classList.toggle('is-new',c.value!=='');
  c.onchange=()=>{const v=c.value.trim(),known=!v||!typed||choices.some(([id])=>id.toUpperCase()===v.toUpperCase());
   if(!known){const near=nearest(v,choices.map(([id])=>id));say(label+' '+v+' is not in the catalogue.'+(near.length?' Near: '+near.join(', '):''),true);c.select?.();return;}
   const id=v&&typed?choices.find(([id])=>id.toUpperCase()===v.toUpperCase())[0]:v;c.value=id;if(id&&!(now.length===1&&now[0]===id))state.to[name]=id;else delete state.to[name];w.classList.toggle('is-new',name in state.to);void replan();};
  fields.append(w);return c;
 }
 function fill(){
  fields.replaceChildren();options.replaceChildren();group.replaceChildren();group.hidden=!(steel.length&&pipes.length);
  if(!group.hidden)for(const [id,text] of [['PIPING','Change '+plural(pipes.length,'pipe part')],['STEEL','Change '+plural(steel.length,'steel member')]]){const b=el('button',text);b.type='button';b.setAttribute('aria-pressed',String(state.group===id));b.onclick=()=>{state.group=id;state.to={};state.scope=null;state.answers={};void start();};group.append(b);}
  if(basis.kind==='PIPING'){
   field('size','Size DN',basis.now.size,basis.sizes.map(v=>[v]),{typed:true});field('schedule','Schedule',basis.now.schedule,basis.schedules.map(v=>[v,v]));field('rating','Pressure class',basis.now.rating,basis.ratings.map(v=>[v,v]));
   if(basis.classes.length)field('specId','Piping class',basis.now.spec,basis.classes.map(v=>[v,v]));
   if(basis.types.length>1)field('subtype',basis.component==='VALVE'?'Valve':'Elbow',basis.now.type.map(t=>basis.types.find(([id])=>id===t)?.[1]||t),basis.types.filter(([id])=>!(basis.now.type.length===1&&basis.now.type[0]===id)));
  }else{field('section',basis.trays?'Size':'Section',basis.now.section,basis.sections.map(s=>[s.id,s.massKgM+' kg/m']),{typed:true,long:true});field('grade','Grade',basis.now.grade,basis.grades.map(g=>[g,g]));}
  radios('For','scope',Object.entries(basis.scopes).map(([k,v])=>{const n=Array.isArray(v)?v.length:v;return [k,SCOPE[k](basis)+(['PARTS','PICKED'].includes(k)&&basis.one?'':' ('+n+')')];}),state.scope);
  if(basis.kind==='PIPING'||basis.level)radios('Keep','keep',basis.kind==='PIPING'?[['CENTRE','centreline'],['BOTTOM','bottom of pipe']]:[['CENTRE','centre'],['TOP','top of steel']],state.keep);
 }
 function radios(label,name,choices,value){
  const f=el('fieldset'),id='change-'+name;f.append(el('legend',label));for(const [v,text] of choices){const w=el('label'),r=el('input');r.type='radio';r.name=id;r.value=v;r.checked=v===value;r.onchange=()=>{state[name]=v;void replan();};w.append(r,text);f.append(w);}options.append(f);
 }
 /** At the side of the view where it hides less of the picked parts. */
 function settle(){
  const r=renderer._renderer.domElement.getBoundingClientRect(),v=renderer._camera&&renderer.getThree().Vector3,ys=[];if(!v)return;
  for(const c of components())if(chosen.has(c.id))for(const p of [c.geometry?.ep1,c.geometry?.ep2,c.geometry?.origin])if(p&&Number.isFinite(p.x)){const q=scenePoint(p),n=new v(q.x,q.y,q.z).project(renderer._camera);if(Math.abs(n.x)<1&&Math.abs(n.y)<1)ys.push((1-n.y)/2*r.height);}
  if(!ys.length)return;ys.sort((a,b)=>a-b);const tall=Math.min(r.height*.62,460),hidden=(from,to)=>ys.filter(y=>y>=from&&y<=to).length;root.classList.toggle('is-top',hidden(52,52+tall)<hidden(r.height-14-tall,r.height));
 }
 const say=(text,problem=false)=>{note.textContent=text;note.classList.toggle('is-problem',problem);};

 /* ---- the list ---- */
 async function start(){
  basis=state.group==='STEEL'?steelBasis(model,steel.map(p=>p.routeId)):await pipingBasis(model,pipes,resolver());if(gone)return;
  const scopes=Object.keys(basis.scopes);state.scope=scopes.includes(want.scope)?want.scope:basis.kind==='STEEL'?(basis.one&&scopes.includes('ALIKE')?'ALIKE':'PICKED'):!scopes.includes('PARTS')||basis.one&&!basis.types.length&&!want.parts?'LINE':'PARTS';
  if(want.to){const names={specId:'spec',subtype:'type'};state.to=Object.fromEntries(Object.entries(want.to).filter(([k,v])=>!(basis.now[names[k]||k]?.length===1&&basis.now[names[k]||k][0]===v)&&(k!=='subtype'||basis.types.some(([id])=>id===v))));want.to=null;if(want.match&&!Object.keys(state.to).length)say('The picked parts have these values already');}if(want.step){const v=basis.kind==='PIPING'?nextSize(basis,want.step):nextSection(basis,want.step);if(v)state.to[basis.kind==='PIPING'?'size':'section']=v;else say('There is no '+(want.step>0?'bigger':'smaller')+' one in the catalogue',true);want.step=0;}
  fill();await replan();const first=want.field&&fields.querySelector('[data-field="'+want.field+'"]')||fields.querySelector('input,select');first?.focus({preventScroll:true});first?.select?.();
 }
 function changes(){
  const {to}=state,now=basis.now,from=(a,pre='')=>a.length===1?pre+a[0]+' → ':'→ ';if(basis.kind==='STEEL')return [to.section&&from(now.section)+to.section,to.grade&&from(now.grade)+to.grade].filter(Boolean).join(', ');
  return [to.size&&from(now.size,'DN ')+'DN '+to.size,to.schedule&&from(now.schedule,'S')+(/^\d/.test(to.schedule)?'S':'')+to.schedule,to.rating&&from(now.rating,'CL')+'CL'+to.rating,to.specId&&from(now.spec)+to.specId,to.subtype&&basis.types.find(([id])=>id===to.subtype)?.[1].toLowerCase()].filter(Boolean).join(', ');
 }
 async function replan(){
  const mine=++ticket;plan=null;apply.disabled=true;const what=changes(),name=basis.kind==='STEEL'?basis.name.toLowerCase()+(basis.scopes[state.scope].length===1?'':'s'):basis.name;title.textContent='Change '+name+(what?': '+what:'');
  if(!what){list.replaceChildren(el('p','Choose a new value above. The list shows what follows before anything changes.','edit-why'));list.firstChild.style.cssText='padding:12px 14px;margin:0';ghost.clear();shown(null);say('');return;}
  say('Working out what follows…');
  try{
   let next;
   if(basis.kind==='STEEL'){
    const payload={operation:'assign',routeIds:basis.scopes[state.scope],values:{...state.to},answers:state.answers,...(state.keep==='TOP'?{keep:'TOP'}:{})},p=planSteelChange(model.routes,payload),rows=steelChangeRows(p);
    next={rows,blocked:rows.some(r=>r.status==='ASK'&&!r.answer),after:p.routes,components:[],count:payload.routeIds.length,routeIds:payload.routeIds,run:record=>engine.executeAsync(createCommand(CommandTypes.EDIT_STEEL_MEMBERS,{...payload,record},{source:'change-panel'}),{isCurrent:current})};
   }else{
    const to={...state.to,...(state.to.subtype?{component:basis.component}:{})},p=await planPartChange(model,{parts:pipes,scope:state.scope,to,keep:state.keep},resolver(),{answers:state.answers});
    next={...p,count:p.rows.filter(r=>['OK','ASK'].includes(r.status)).reduce((n,r)=>n+r.count,0),routeIds:p.lines,run:record=>engine.executeNetwork({...p.command,record},{isCurrent:current})};
   }
   if(mine!==ticket||gone)return;plan=next;draw();
  }catch(e){if(mine!==ticket||gone)return;list.replaceChildren();ghost.clear();say(e.message,true);}
 }
 function draw(){
  const table=el('table'),body=el('tbody');table.append(body);
  for(const r of plan.rows){
   const tr=el('tr');tr.dataset.status=r.status;tr.append(el('td',r.status),el('td',r.what),el('td',String(r.count??'')),el('td',r.change||''));const last=el('td');
   if(r.choices&&(r.status!=='OK')){const s=el('select');s.setAttribute('aria-label',r.what);if(!r.answer)s.append(new Option('choose…',''));for(const [v,text] of r.choices)s.append(new Option(text,v));s.value=r.answer||'';s.onchange=()=>{for(const k of r.ends||[r.key])state.answers[k]=s.value;void replan();};last.append(s);if(r.effect)last.append(el('small',r.effect));}
   else{last.textContent=r.effect||'';if(r.detail)last.append(el('small',r.detail));}
   tr.append(last);tr.onpointerenter=()=>shown(r.parts);tr.onpointerleave=()=>shown(null);body.append(tr);
  }
  const impact=plan.impact,summary=impact&&el('p',[impact.matched+' matched',impact.changed+' proposed changes',impact.unchanged+' unchanged',
   impact.waiting+' blocked or awaiting a choice',impact.dependentRoutes.length+' additional dependent routes'].join(' · '),'edit-why');
  list.replaceChildren(...(summary?[summary]:[]),table);
  const estimated=plan.after.reduce((n,r)=>n+2*r.segments.length+(r.engineering?.length||0),plan.components.length);
  const drawn=estimated<=GHOST_PARTS?routeModelToComponents(plan.after,[]):[];
  if(drawn.length||estimated<=GHOST_PARTS&&plan.components.length)ghost.follow([...drawn,...plan.components]);else ghost.clear();
  const asks=plan.rows.filter(r=>r.status==='ASK'&&!r.answer).length,stops=plan.rows.filter(r=>r.status==='STOP').length,short=plan.totals?.after.shortest,left=Number.isFinite(short)&&!stops?'Shortest pipe left: '+Math.round(short)+' mm. ':'';
  if(stops)say('Not possible like this. See the '+(stops===1?'row':'rows')+' marked STOP',true);else if(asks)say(plural(asks,'choice')+' to make first',true);else if(plan.nothing)say('Nothing changes with this',true);else say(left+'One undo step.');
  apply.disabled=plan.blocked||Boolean(plan.nothing);
 }

 /* ---- apply ---- */
 const current=()=>engine.getState().model===model;
 async function commit(){
  if(busy||!plan||apply.disabled)return;busy=true;apply.disabled=true;const p=plan,name=basis.kind==='STEEL'?basis.name+(p.count===1?'':'s'):basis.name,what=changes();
  try{
   const done=await p.run({at:new Date().toISOString(),what:name,change:what,count:p.count,notes:p.rows.filter(r=>r.note).map(r=>r.note)});if(!done||done.applied===false)throw Error('Not changed: the model changed meanwhile');
   const kept=[...chosen],after=engine.getState(),added=p.rows.filter(r=>r.status==='ADD').reduce((n,r)=>n+r.count,0),notes=after.diagnostics?.networkWarnings||[],lines=basis.kind==='STEEL'?p.after.map(r=>r.id):p.routeIds;
   // Supports that were kept on purpose are in the notes already.
   const fresh=newFindings(model,after.model,{routeIds:lines}).filter(f=>f.kind!=='SUPPORT'&&f.level!=='note');
   close();select(kept.filter(id=>components().some(c=>c.id===id)));
   status([name+': '+what+' · '+plural(p.count,'part')+(added?', '+plural(added,'new reducer'):''),...notes,fresh.length?plural(fresh.length,'joint')+' to check: '+fresh[0].text:'',' Ctrl+Z undoes it'].filter(Boolean).join(' · ').replace('·  ','· '),fresh.length||notes.length?'active':'ok');onDone();
  }catch(e){if(!gone){say(e.message,true);apply.disabled=false;}else status(e.message,'error');}finally{busy=false;}
 }
 let offKeys=null;
 function close(){if(gone)return;gone=true;ticket++;ghost.clear();shown(null);off?.();offKeys?.();root.remove();onClose();}
 // Typing in the panel is for the panel. Esc and Enter also work when the focus is on the drawing.
 // The first Enter ends what was typed, also in a list of choices. Only the next one applies: the person has seen then what follows.
 let typedIn=null;
 function keys(ev){
  const inside=root.contains(ev.target),field=/^(INPUT|TEXTAREA|SELECT)$/.test(ev.target?.tagName||'');if(ev.key==='Escape'){ev.preventDefault();ev.stopImmediatePropagation();close();status('Nothing changed','idle');return;}
  if(ev.altKey&&/^Arrow(Up|Down)$/.test(ev.key)){ev.preventDefault();ev.stopImmediatePropagation();return step(ev.key==='ArrowUp'?1:-1);}
  if(inside&&ev.target.tagName==='SELECT'){if(ev.key==='Enter'&&typedIn===ev.target){typedIn=null;ev.preventDefault();ev.stopImmediatePropagation();return;}typedIn=ev.key.length===1&&ev.key!==' '||/^Arrow/.test(ev.key)&&!ev.altKey?ev.target:null;}
  if(ev.key==='Enter'&&(inside||!field)&&ev.target?.tagName!=='BUTTON'){ev.preventDefault();ev.stopImmediatePropagation();const f=ev.target;if(inside&&f.dataset.field&&f.tagName==='INPUT'&&f.value.trim().toUpperCase()!==(state.to[f.dataset.field]||'').toUpperCase())f.onchange();else void commit();return;}
  // After a click on a choice, or on the drawing, the next value goes straight to the first field.
  const text=ev.target?.tagName==='SELECT'||field&&!/^(radio|checkbox)$/.test(ev.target.type||''),first=fields.querySelector('input');
  if(!text&&first&&ev.key.length===1&&ev.key!==' '&&!ev.ctrlKey&&!ev.metaKey&&!ev.altKey){first.focus({preventScroll:true});first.value='';ev.stopImmediatePropagation();return;}
  if(inside&&!ev.ctrlKey&&!ev.metaKey)ev.stopImmediatePropagation();
 }
 /** Alt and an arrow: one size up or down from what is chosen now. */
 function step(by){if(!basis)return;const k=basis.kind==='PIPING'?'size':'section',from={...basis,now:{...basis.now,[k]:state.to[k]?[state.to[k]]:basis.now[k]}},v=k==='size'?nextSize(from,by):nextSection(from,by);if(!v)return say('There is no '+(by>0?'bigger':'smaller')+' one in the catalogue',true);const c=fields.querySelector('[data-field="'+k+'"]');c.value=v;c.onchange();}
 x.onclick=cancel.onclick=()=>{close();status('Nothing changed','idle');};apply.onclick=()=>void commit();root.addEventListener('retire',close);offKeys=onKey(keys);
 const off=engine.subscribe(()=>{if(!busy&&!current())queueMicrotask(()=>{if(!gone&&!busy){close();status('The model changed, so the change panel closed','active');}});});
 settle();say('Reading the catalogue…');start().catch(e=>say(e.message,true));
 return {close,isOpen:()=>!gone};
}
const nearest=(v,ids)=>{const n=Number(v);if(Number.isFinite(n)&&ids.every(id=>Number.isFinite(Number(id))))return [...ids].sort((a,b)=>Math.abs(a-n)-Math.abs(b-n)).slice(0,2).sort((a,b)=>a-b);const words=v.toUpperCase().split(/[\sX×]+/).filter(Boolean);return ids.filter(id=>words.every(w=>id.toUpperCase().includes(w))).slice(0,3);};
