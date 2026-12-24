// The properties of walls, slabs, extrusions and placed objects. A value is used as soon as the
// field is left or Enter is pressed; every change is one undo step.
import {createCommand,CommandTypes} from '../../editor/command-types.js';
import {isSolidRecord,solidName} from '../../core/engineering/solid-edit.js';
import {isWall,OPENING_KINDS,OPENING_WORDS} from '../../core/engineering/shape-solid.js';
import {isPlaced,placedScale} from '../../core/engineering/placed-object.js';
import {NAMED_MATERIALS,namedMaterial} from '../../core/engineering/named-materials.js';
import {el,select,number,text,readNumber} from '../ui/steel-fields.js';
import {materialChoices} from './tool-panel.js';
let focus=null;
// Only a field reached with Tab keeps the focus; a click elsewhere or Enter lets go of it.
window.addEventListener('pointerdown',()=>{focus=null;},true);
const round=v=>Math.round(v*1000)/1000;
export function appendShapeEditor(root,component,engine,{isCurrent=()=>true,onChange,onStatus,getSelectionIds,openTool}={}){
 const model=engine.getState().model,part=model.components.find(c=>c.id===component.id);if(!part||!isSolidRecord(part))return;
 const picked=new Set(getSelectionIds?.()||[]),parts=model.components.filter(c=>picked.has(c.id)&&isSolidRecord(c)),group=parts.length>1&&picked.has(part.id)?parts:[part],one=group.length===1,g=part.geometry,ids=group.map(c=>c.id);
 const form=el('form'),problem=el('p');form.className='shape-editor';problem.setAttribute('role','alert');problem.className='shape-problem';if(!one){const title=root.parentElement?.querySelector('h3');if(title)title.textContent=group.length+' parts';}if(!one)form.append(el('p','Changes apply to all '+group.length+' selected parts.'));form.onsubmit=e=>{e.preventDefault();document.activeElement?.blur?.();focus=null;};
 async function send(payload,note){
  problem.textContent='';if(!isCurrent())return;
  try{if(await engine.executeAsync(createCommand(CommandTypes.EDIT_SOLIDS,payload,{source:'shape-editor'}),{isCurrent})){onStatus?.(note+' · Ctrl+Z undoes it');onChange?.();}}catch(e){problem.textContent=e.message;}
 }
 const set=(input,key,read)=>input.addEventListener('change',()=>{let v;try{v=read();}catch(e){problem.textContent=e.message;return;}void send({operation:'set',ids,values:{[key]:v}},(one?solidName(part):group.length+' parts')+' changed');});
 const size=(key,label,value,parent=form)=>{const i=number(parent,label,round(value));set(i,key,()=>readNumber(i));return i;},shared=f=>group.every(f);
 if(one){const name=text(form,'Name',solidName(part));set(name,'name',()=>name.value);}
 const path=text(form,'Group',part.attributes.GROUP),known=el('datalist');known.id='shape-groups';known.append(...[...new Set(model.components.filter(isSolidRecord).map(c=>c.attributes.GROUP).filter(Boolean))].map(v=>{const o=el('option');o.value=v;return o;}));path.setAttribute('list',known.id);path.title='Groups inside groups: House/Ground floor';form.append(known);set(path,'group',()=>path.value);
 const now=part.attributes.MATERIAL||'',material=select(form,'Material',isPlaced(part)?[['','Own materials of the file'],...materialChoices(NAMED_MATERIALS.map(m=>m.name),now).slice(1)]:materialChoices(NAMED_MATERIALS.map(m=>m.name),now),now),dot=el('i');dot.className='shape-swatch';dot.hidden=!namedMaterial(now);dot.style.background=namedMaterial(now)?.color||'transparent';material.before(dot);material.parentElement.classList.add('has-swatch');set(material,'material',()=>material.value);
 if(shared(c=>!isPlaced(c)))size('heightMm',shared(c=>c.geometry.kind==='SLAB')?'Thickness (mm)':'Height (mm)',g.heightMm);
 if(shared(isWall)){size('thicknessMm','Thickness (mm)',g.thicknessMm);if(one){const l=number(form,'Length (mm)',round(g.lengthMm));l.addEventListener('change',()=>{let v;try{v=readNumber(l);}catch(e){problem.textContent=e.message;return;}const d=v-g.lengthMm,x=g.xAxis||{x:1,y:0,z:0};void send({operation:'stretch',ids,end:'end',delta:{x:x.x*d,y:x.y*d,z:0}},solidName(part)+' stretched');});}}
 size('levelMm',shared(c=>c.geometry.kind==='SLAB')?'Level of the top (mm)':'Base level (mm)',g.origin.z);
 if(shared(isPlaced))size('scale','Scale',placedScale(g)[0]);
 if(one&&isPlaced(part)){const file=model.objectFiles?.find(f=>f.id===g.fileId),list=el('dl');list.className='designer-property-summary';for(const [k,v] of [['File',file?.name],['Size (mm)',g.sizeMm.map((s,i)=>Math.round(s*placedScale(g)[i])).join(' × ')],['In the model',String(model.components.filter(c=>c.geometry?.fileId===g.fileId).length)]])if(v)list.append(el('dt',k),el('dd',v));form.append(list);}
 form.append(problem);root.append(form);
 if(one&&isWall(part)){
  const box=el('div'),head=el('h4','Openings'),more=el('button','Add opening');box.className='shape-openings';box.append(head);
  for(const o of g.openings||[]){
   const d=el('details'),s=el('summary'),del=el('button','Delete opening'),values={kind:o.kind,alongMm:o.alongMm,widthMm:o.widthMm,sillMm:o.sillMm||0,heightMm:o.heightMm},call=(more,note)=>send({operation:'opening',ids,openingId:o.id,...more},note);
   d.dataset.opening=o.id;d.open=focus?.opening===o.id;s.append(el('strong',OPENING_WORDS[o.kind]||'Opening'),el('span',Math.round(o.widthMm)+' × '+Math.round(o.heightMm)));d.append(s);
   const kind=select(d,'Kind',OPENING_KINDS.map(k=>[k,OPENING_WORDS[k]]),o.kind);kind.onchange=()=>void call({values:{...values,kind:kind.value}},'Opening changed');
   for(const [key,label] of [['widthMm','Width (mm)'],['heightMm','Height (mm)'],['sillMm','Sill height (mm)'],['alongMm','From the start of the wall (mm)']]){const i=number(d,label,round(values[key]));i.addEventListener('change',()=>{let v;try{v=readNumber(i);}catch(e){problem.textContent=e.message;return;}void call({values:{...values,[key]:v}},(OPENING_WORDS[o.kind]||'Opening')+' changed');});}
   del.type='button';del.onclick=()=>void call({remove:true},'Opening deleted');d.append(del);box.append(d);
  }
  if(!g.openings?.length)box.append(el('p','None yet.'));more.type='button';more.onclick=()=>openTool?.('opening');if(openTool)box.append(more);root.append(box);
 }
 // A change draws this form again: the field that was reached with Tab keeps the focus.
 root.addEventListener('focusin',e=>{focus={id:part.id,label:e.target.getAttribute('aria-label'),opening:e.target.closest('details')?.dataset.opening};});
 if(focus?.id===part.id&&focus.label&&(document.activeElement===document.body||!document.activeElement))queueMicrotask(()=>{if(!root.isConnected)return;const scope=focus?.opening?root.querySelector('[data-opening="'+CSS.escape(focus.opening)+'"]'):form;scope?.querySelector('[aria-label="'+CSS.escape(focus.label)+'"]')?.focus({preventScroll:true});});
}
