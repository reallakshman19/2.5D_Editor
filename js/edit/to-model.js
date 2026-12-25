// "To model" in 2D Draw: the selected lines become pipes or steel in the Smart 2D model. The drawing
// is only read, so it stays as it is and stays open.
import {createCommand,CommandTypes} from '../../editor/command-types.js';
import {nativeConversionRecord} from '../../formats/dxf/semantic/native-piping-conversion.js';
import {nativePipingGeometry} from '../../formats/dxf/semantic/native-piping-geometry.js';
import {resolveEngineeringUnitPolicy} from '../../formats/dxf/semantic/piping-semantic-projector.js';
import {pipeSectionChoices} from '../../core/engineering/pipe-section.js';
import {npsToDn} from '../../core/engineering/nominal-size.js';
import {appendSteelConversion,steelConversionHost} from '../ui/cad/steel-conversion-panel.js';
import {el,select,number,readNumber,text} from '../ui/steel-fields.js';
import {activeSettings} from '../../core/workspaces/index.js';
import {canBeShape,planShapesFromDrawing} from '../../formats/dxf/semantic/shapes-from-drawing.js';
import {OPENING_KINDS,OPENING_WORDS} from '../../core/engineering/shape-solid.js';
import {OPENING_SIZES} from '../../core/engineering/wall-openings.js';
import {NAMED_MATERIALS} from '../../core/engineering/named-materials.js';
import {lastOptions,keepOptions} from '../ui/last-options.js';
import {materialChoices,movable} from './tool-panel.js';
// The unit belongs to the open drawing, so it is only kept until the page is closed.
let lastUnits;
const last=lastOptions('to-model'),LINES=new Set(['LINE','POLYLINE','LWPOLYLINE']),STEEL=new Set([...LINES,'POINT','CIRCLE','INSERT']);
export const canGoToModel=entities=>entities.some(e=>STEEL.has(String(e.type).toUpperCase()));
const plural=(n,w)=>n+' '+w+(n===1?'':'s');

/** One pipe per line or polyline, in model millimetres. What cannot become a pipe is counted. */
export function pipesFromDrawing(entities,options,existing=[]){
 const there=new Set(existing.map(r=>r.id)),routes=[],left={shape:0,done:0};
 for(const e of entities){
  const n=LINES.has(String(e.type).toUpperCase())?nativePipingGeometry(e):null;if(n?.kind!=='centreline'||n.curved){left.shape++;continue;}
  let record=null;try{record=nativeConversionRecord(e,options).route;}catch(error){if(!/source (segment|centreline)/.test(error.message))throw error;left.shape++;continue;}
  if(there.has(record.id))left.done++;else routes.push(record);
 }
 return {routes,left};
}
export function openToModel(host,{session,entities,getEngine,status,showModel}){
 host.querySelector('.edit-to-model')?.remove();const doc=session.document,root=el('section'),head=el('header'),body=el('div'),close=el('button','×');root.className='edit-to-model';root.dataset.geometryControls='true';root.setAttribute('aria-label','To model');
 for(const e of ['pointerdown','pointerup','click','dblclick','wheel'])root.addEventListener(e,ev=>ev.stopPropagation());
 close.type='button';close.setAttribute('aria-label','Close');const done=()=>{root.remove();window.removeEventListener('keydown',keys,true);for(const f of off)f?.();};close.onclick=done;
 const keys=ev=>{if(ev.key==='Escape'&&root.isConnected){ev.stopPropagation();ev.preventDefault();done();}};window.addEventListener('keydown',keys,true);
 // The form belongs to these lines: another selection, a change to the drawing or another view closes it.
 const revision=doc.revision,off=[session.selectionManager?.subscribe?.(()=>done()),session.subscribe?.(()=>{if(session.document!==doc||doc.revision!==revision)done();})];
 const live=()=>session.document===doc&&root.isConnected,kinds=activeSettings().toModel,tabs=[['wall','Walls'],['slab','Slabs'],['extrude','Extrude'],['opening','Openings'],['pipe','Pipe'],['steel',kinds.includes('pipe')?'Steel':'Profile'],['tray','Cable tray']].filter(([id])=>kinds.includes(id)).map(([id,label])=>{const b=el('button',label);b.type='button';b.onclick=()=>show(id);b.dataset.kind=id;head.append(b);return b;});head.append(close);root.append(head,body);host.append(root);movable(root,head,host);
 const finish=(text,node)=>{const see=el('button','Show in Smart 2D Model');see.type='button';see.className='edit-apply';see.onclick=()=>{done();showModel();};node.replaceChildren(el('p',text),see);status(text,'ok');};
 function pipe(){
  const form=el('form'),unit=resolveEngineeringUnitPolicy(doc),rows=pipeSectionChoices(),message=el('div'),lines=entities.filter(e=>LINES.has(String(e.type).toUpperCase()));message.setAttribute('role','status');
  body.append(el('p',lines.length?lines.length===1?'The line becomes a pipe along the same path.':lines.length+' lines become pipes along the same path.':'Select lines or polylines to make pipes.'));if(!lines.length)return;
  const sizes=[...new Set(rows.map(r=>r.nps))],size=rows.length?select(form,'Nominal size',sizes.map(n=>[n,'NPS '+n+(npsToDn(n)?' · DN '+npsToDn(n):'')]),last.nps??(sizes.includes('6')?'6':sizes[0])):null,schedule=size&&select(form,'Schedule',[]);
  const fill=()=>{const list=rows.filter(r=>r.nps===size.value);schedule.replaceChildren(...list.map(r=>{const o=el('option',r.schedule+' · '+r.odMm+' × '+r.wallThicknessMm+' mm');o.value=r.schedule;return o;}));schedule.value=list.some(r=>r.schedule===last.schedule)?last.schedule:list.some(r=>r.schedule==='40')?'40':list[0]?.schedule;};if(size){size.onchange=fill;fill();}
  // Without the pipe table the same three values are typed.
  const dn=size?null:number(form,'Nominal size (DN)'),od=size?null:number(form,'Outside diameter (mm)'),wall=size?null:number(form,'Wall (mm)');
  const line=text(form,'Line number (optional)'),level=number(form,'Level of the drawing plane (mm)',last.level??0),units=unit.isExplicit?null:number(form,'Millimetres per drawing unit',lastUnits??1),submit=el('button','Create pipes');submit.type='submit';submit.className='edit-apply';form.append(submit,message);body.append(form);
  form.onsubmit=async ev=>{ev.preventDefault();if(submit.disabled)return;submit.disabled=true;
   try{
    if(!live())throw Error('The drawing changed; select the lines again');const row=size&&rows.find(r=>r.nps===size.value&&r.schedule===schedule.value),engine=getEngine();
    const options={documentId:doc.id,revision:doc.revision,sourceName:session.sourceName,mmPerUnit:units?readNumber(units):unit.mmPerSourceUnit,levelMm:readNumber(level),lineNumber:line.value.trim(),...(row?{size:npsToDn(row.nps),odMm:row.odMm,wallThicknessMm:row.wallThicknessMm,schedule:row.schedule}:{size:readNumber(dn),odMm:readNumber(od),wallThicknessMm:readNumber(wall)})};
    const {routes,left}=pipesFromDrawing(entities,options,engine.getState().model.routes),rest=[left.done&&left.done+' already in the model',left.shape&&left.shape+' curved or not a line'].filter(Boolean).join(', ');
    if(!routes.length)throw Error('Nothing to create: '+rest);
    if(!await engine.executeAsync(createCommand(CommandTypes.ADD_NATIVE_PIPING,{routes},{source:'drawing-to-model'}),{isCurrent:live}))throw Error('The drawing changed before the pipes were created');
    Object.assign(last,{nps:size?.value,schedule:schedule?.value,level:readNumber(level),});if(units)lastUnits=readNumber(units);keepOptions('to-model');finish(plural(routes.length,'pipe')+' created in the Smart 2D model.'+(rest?' Left out: '+rest+'.':''),body);
   }catch(e){message.textContent=e.message;}finally{submit.disabled=false;}
  };
 }
 function steel(trays=false){
  const inner=steelConversionHost(getEngine);appendSteelConversion(body,entities,session,{...inner,add:async(routes,current)=>{await inner.add(routes,current);queueMicrotask(()=>finish(plural(routes.length,trays?'cable tray':'steel member')+' created in the Smart 2D model.',body));}},{trays});
  const panel=body.querySelector('details');if(panel)panel.open=true;else body.append(el('p','Select lines, points, circles or blocks to make '+(trays?'cable tray.':'steel.')));
 }
 /** Walls, slabs, extrusions and openings share one form; the fields differ. */
 function shapes(kind){
  const was=(last.shapes??={})[kind]??={},use={wall:'WALL',slab:'SLAB',extrude:'EXTRUSION'}[kind],form=el('form'),unit=resolveEngineeringUnitPolicy(doc),message=el('div'),usable=canBeShape(entities),numbers={};message.setAttribute('role','status');
  body.append(el('p',{wall:'Each line becomes a wall; the line is the middle of the wall.',slab:'Each closed outline becomes a slab. An outline inside it becomes a hole.',extrude:'Each closed outline gets a height. An outline inside it becomes a hole.',opening:'Each line on a wall of the model becomes a door, a window or an opening in it.'}[kind]));if(!usable){body.append(el('p','Select lines, polylines or circles.'));return;}
  const n=(key,label,value)=>numbers[key]=number(form,label,was[key]??value);
  const what=kind==='opening'?select(form,'Make',OPENING_KINDS.map(k=>[k,OPENING_WORDS[k]]),was.what??'DOOR'):null,sizes=()=>OPENING_SIZES[what.value];
  n('height',kind==='slab'?'Thickness (mm)':'Height (mm)',{wall:2700,slab:150,extrude:750,opening:2100}[kind]);if(kind==='wall')n('thickness','Thickness (mm)',150);if(kind==='opening'){n('sill','Sill height (mm)',0);what.onchange=()=>{numbers.height.value=sizes().heightMm;numbers.sill.value=sizes().sillMm;};}
  if(kind!=='opening')n('level',kind==='slab'?'Level of the top (mm)':'Level of the foot (mm)',0);const material=kind==='opening'?null:select(form,'Material',materialChoices(NAMED_MATERIALS.map(m=>m.name)),was.material??{wall:'Plaster',slab:'Concrete',extrude:'White laminate'}[kind]),units=unit.isExplicit?null:number(form,'Millimetres per drawing unit',lastUnits??1),submit=el('button','Create '+{wall:'walls',slab:'slabs',extrude:'parts',opening:'openings'}[kind]);
  submit.type='submit';submit.className='edit-apply';form.append(submit,message);body.append(form);
  form.onsubmit=async ev=>{ev.preventDefault();if(submit.disabled)return;submit.disabled=true;
   try{
    if(!live())throw Error('The drawing changed; select the lines again');const engine=getEngine(),v=Object.fromEntries(Object.entries(numbers).map(([k,i])=>[k,readNumber(i)]));
    const r=planShapesFromDrawing(entities,{use:use||what.value,documentId:doc.id,mmPerUnit:units?readNumber(units):unit.mmPerSourceUnit,levelMm:v.level??0,heightMm:v.height,thicknessMm:v.thickness,sillMm:v.sill??0,material:material?.value,existing:engine.getState().model.components,uid:()=>crypto.randomUUID()}),rest=[...r.left].map(([why,count])=>count+' '+why).join(', '),made=r.components.length||r.openings.length;
    if(!made)throw Error('Nothing to create'+(rest?': '+rest:''));if(!await engine.executeAsync(createCommand(CommandTypes.EDIT_SOLIDS,use?{operation:'add',components:r.components}:{operation:'openings',list:r.openings},{source:'drawing-to-model'}),{isCurrent:live}))throw Error('The drawing changed before the parts were created');
    Object.assign(was,v,{material:material?.value,what:what?.value});if(units)lastUnits=readNumber(units);keepOptions('to-model');finish(plural(made,{wall:'wall',slab:'slab',extrude:'part',opening:'opening'}[kind])+(kind==='opening'?' made in the walls.':' created in the Smart 2D model.')+(rest?' Left out: '+rest+'.':''),body);
   }catch(e){message.textContent=e.message;}finally{submit.disabled=false;}
  };
 }
 function show(kind){last.kind=kind;keepOptions('to-model');for(const b of tabs)b.setAttribute('aria-pressed',String(b.dataset.kind===kind));body.replaceChildren();(kind==='steel'||kind==='tray'?()=>steel(kind==='tray'):kind==='pipe'?pipe:()=>shapes(kind))();}
 show(kinds.includes(last.kind)?last.kind:kinds[0]);return done;
}
