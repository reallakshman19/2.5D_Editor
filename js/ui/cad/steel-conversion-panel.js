// 2D inspector: copy the selected lines, or column points, to catalogue steel members.
import {createCommand,CommandTypes} from '../../../editor/command-types.js';
import {resolveEngineeringUnitPolicy} from '../../../formats/dxf/semantic/piping-semantic-projector.js';
import {STEEL_SHEETS,readSteelSources,commonDrawingZ,planSteelFromDrawing,steelRoutesFromPlan} from '../../../formats/dxf/semantic/steel-from-drawing.js';
import {DEFAULT_INSERTION_POINT} from '../../../core/engineering/steel-member.js';
import {isTrayRoute} from '../../../core/engineering/steel-member-edit.js';
import {el,select,text,number,readNumber,sectionPicker,INSERTION_CHOICES} from '../steel-fields.js';
// Last values used, so that the next selection on the same job starts from them.
const lasts={steel:{LINES:{},COLUMNS:{},sheet:{}},tray:{LINES:{grade:'Galvanised steel',insertionPoint:'BOTTOM-CENTRE'},COLUMNS:{grade:'Galvanised steel',insertionPoint:'BOTTOM-CENTRE'},sheet:{}}};

/** The engine side of the panel: read the live routes, add members as one undo step. */
export const steelConversionHost=getEngine=>({
 routes:()=>getEngine()?.getRoutes()||[],
 async add(add,isCurrent){const engine=getEngine();if(!engine)throw Error('Engineering workspace unavailable');const done=await engine.executeAsync(createCommand(CommandTypes.EDIT_STEEL_MEMBERS,{operation:'add',add},{source:'steel-from-drawing'}),{isCurrent:()=>getEngine()===engine&&isCurrent()});if(!done)throw Error('The drawing changed before the members were created');},
});
const plural=(n,word)=>n+' '+word+(n===1?'':'s');
const skippedText=map=>[...map].map(([reason,n])=>n+' '+reason).join('; ');

export function appendSteelConversion(root,entities,session,host,{trays=false}={}){
 const doc=session?.document,last=lasts[trays?'tray':'steel'];if(!doc||!host||!entities?.length)return;
 const quick=entities.some(e=>['LINE','POLYLINE','LWPOLYLINE','POINT','CIRCLE','INSERT'].includes(String(e?.type).toUpperCase()));if(!quick)return;
 const panel=el('details');panel.className='designer-details steel-conversion';panel.append(el('summary',trays?'Copy to cable trays':'Copy to steel members'));root.append(panel);
 // Reading a large selection waits until the panel is opened.
 panel.addEventListener('toggle',()=>{if(panel.open&&panel.children.length===1)build();});
 function build(){
  const revision=doc.revision,read=readSteelSources(entities),unit=resolveEngineeringUnitPolicy(doc),live=()=>session.document===doc&&doc.revision===revision&&panel.isConnected;
  const {legs,points,skipped}=read,z=commonDrawingZ(read);
  panel.append(el('p','The drawing stays unchanged; '+(trays?'each tray':'the steel')+' is an independent copy, not a live link.'));
  panel.append(el('p','Selection: '+[plural(legs.length,'straight line'),plural(points.length,trays?'point':'column point')].join(' · ')+(skipped.size?' · left out: '+skippedText(skipped):'')));
  if(!legs.length&&!points.length)return;
  const same=last.sheet.documentId===doc.id?last.sheet:{},sheet=select(panel,'The drawing shows',STEEL_SHEETS.map(s=>[s.id,s.label]),same.id??(z===null?'MODEL':'PLAN'));
  const units=unit.isExplicit?null:number(panel,'Millimetres per drawing unit',same.units);
  const offset=number(panel,'Level',same.offset);offset.placeholder='for example 4500';const origin=el('details');origin.append(el('summary','Drawing origin'),el('p','Drawing point that becomes model X 0, Y 0 (level 0 for a frame elevation), in drawing units.'));
  const ox=number(origin,'Drawing origin X',same.ox??0),oy=number(origin,'Drawing origin Y',same.oy??0);panel.append(origin);
  const factor=()=>units?readNumber(units):unit.mmPerSourceUnit,form={};
  function sheetChanged(first){
   const s=STEEL_SHEETS.find(x=>x.id===sheet.value);offset.parentNode.hidden=!s.offset;
   if(s.offset){offset.setAttribute('aria-label',s.offset);offset.previousSibling.textContent=s.offset;}
   // A flat drawing normally sits at 0, which says nothing about the real level, so 0 is never offered.
   if(!first||same.offset===undefined)offset.value=s.id==='PLAN'&&z&&!units?String(z*unit.mmPerSourceUnit):'';
   if(form.COLUMNS)form.COLUMNS.hidden=s.id!=='PLAN';
  }
  function remember(){last.sheet={documentId:doc.id,id:sheet.value,units:units?Number(units.value)||undefined:undefined,offset:offset.value===''?undefined:Number(offset.value),ox:Number(ox.value),oy:Number(oy.value)};}
  function section(use,title,word,extra){
   const box=el('form'),was=last[use];box.className='steel-conversion-form';box.append(el('h4',title));
   const own=extra?.(box,was),picker=sectionPicker(box,trays?'Size':word+' section',was.section,{trays}),grade=text(box,trays?'Material':'Steel grade',was.grade);grade.placeholder=trays?'for example Galvanised steel':'for example S355';
   const point=select(box,use==='LINES'?'Point of the section on the line':'Point of the section on the column point',INSERTION_CHOICES,was.insertionPoint??DEFAULT_INSERTION_POINT),roll=number(box,'Roll (degrees, clockwise)',was.rollDeg??0),mark=text(box,'Mark prefix (optional)',was.markPrefix??'');mark.placeholder=trays?'CT gives CT1, CT2 …':use==='LINES'?'B gives B1, B2 …':'C gives C1, C2 …';
   if(use==='COLUMNS'&&!trays)box.append(el('small','At 0° the web runs north–south; at 90° it runs east–west.'));
   const submit=el('button',trays?use==='LINES'?'Create trays':'Create upright trays':use==='LINES'?'Create members':'Create columns'),status=el('p');submit.type='submit';submit.className='cad-inspector-btn';status.setAttribute('aria-live','polite');box.append(submit,status);
   box.onsubmit=async event=>{
    event.preventDefault();if(submit.disabled)return;submit.disabled=true;
    try{
     if(!live())throw Error('The drawing changed; select the objects again');
     const values={section:picker.read(),grade:grade.value.trim(),insertionPoint:point.value,rollDeg:readNumber(roll),markPrefix:mark.value.trim()};
     if(!values.grade)throw Error(trays?'Enter the material':'Enter the steel grade');
     const levels=own?.()||{},existing=host.routes(),s=STEEL_SHEETS.find(x=>x.id===sheet.value);
     const plan=planSteelFromDrawing(entities,{use,sheet:sheet.value,mmPerUnit:factor(),originX:readNumber(ox),originY:readNumber(oy),offsetMm:s.offset&&use==='LINES'?readNumber(offset):undefined,...levels,documentId:doc.id,revision,sourceName:session.sourceName,existing:existing.filter(r=>isTrayRoute(r)===trays),what:trays?'cable tray':'steel member'});
     const left=plan.skipped.size?' Left out: '+skippedText(plan.skipped)+'.':'';
     if(!plan.members.length)throw Error('Nothing to create.'+left);
     await host.add(steelRoutesFromPlan(plan,{...values,existing,newId:()=>'steel:'+crypto.randomUUID()}),live);
     last[use]={...values,...levels};remember();
     status.textContent=plural(plan.members.length,word.toLowerCase())+' created, '+(plan.lengthMm/1000).toFixed(3)+' m in total.'+left+' They are in the Smart 2D model; the drawing stays open. Undo there removes them together.';
    }catch(e){status.textContent=e.message;}finally{submit.disabled=false;}
   };
   form[use]=box;panel.append(box);
  }
  if(legs.length)section('LINES',(trays?'Cable trays from ':'Members from ')+plural(legs.length,'line'),trays?'Tray':'Member');
  if(points.length)section('COLUMNS',(trays?'Upright trays from ':'Columns from ')+plural(points.length,'point'),trays?'Tray':'Column',(box,was)=>{
   box.append(el('small','Uses points, circle centres and block insertion points.'));
   const bottom=number(box,'Bottom level (mm)',was.bottomMm),top=number(box,'Top level (mm)',was.topMm);
   return ()=>({bottomMm:readNumber(bottom),topMm:readNumber(top)});
  });
  sheet.onchange=()=>sheetChanged(false);sheetChanged(true);
 }
}
