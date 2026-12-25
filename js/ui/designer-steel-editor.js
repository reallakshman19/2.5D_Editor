// Smart 2D inspector: assign catalogue section, grade, roll, insertion point, end cut-backs and mark.
import {createCommand,CommandTypes} from '../../editor/command-types.js';
import {isTrayMember,readSteelMember,STEEL_MEMBER} from '../../core/engineering/steel-member.js';
import {isSteelRoute} from '../../core/engineering/steel-member-edit.js';
import {el,select,text,number,readNumber,sectionPicker,INSERTION_CHOICES} from './steel-fields.js';
export function appendSteelEditor(root,component,engine,{isCurrent=()=>true,onChange,onStatus,getSelectionIds}={}){
 const routeId=component?.attributes?.ROUTE_ID;if(component?.type!==STEEL_MEMBER||!routeId||!engine?.executeAsync)return;
 const trays=isTrayMember(component.attributes),now=readSteelMember(component.attributes),form=el('form'),members=engine.getRoutes().filter(isSteelRoute),known=new Set(members.map(r=>r.id));
 form.className='steel-editor';form.append(el('h4',trays?'Cable tray':'Steel section'));
 const selected=[...new Set((getSelectionIds?.()||[]).map(id=>/^route:(.*):seg:[^:]*$/.exec(id)?.[1]).filter(id=>known.has(id)))];
 // Compared without case or repeated spaces, the same way as the catalogue lookup.
 const plain=v=>String(v??'').trim().replace(/\s+/g,' ').toUpperCase(),alike=now.sectionId?members.filter(r=>plain(r.spec?.custom?.['STEEL-SECTION'])===plain(now.sectionId)).map(r=>r.id):[];
 const scopes={ONE:[routeId],SELECTED:selected,ALIKE:alike},choices=[['ONE','This member'],...(selected.length>1&&selected.includes(routeId)?[['SELECTED','The '+selected.length+' selected members']]:[]),...(alike.length>1&&alike.includes(routeId)?[['ALIKE','All '+alike.length+' members with '+now.sectionId]]:[])];
 const scope=choices.length>1?select(form,'Apply to',choices,choices[1][0]==='SELECTED'?'SELECTED':'ONE'):null;
 const picker=sectionPicker(form,trays?'Size':'Section',now.sectionId,{trays}),grade=text(form,trays?'Material':'Steel grade',now.grade),point=select(form,'Point of the section on the line',INSERTION_CHOICES,now.insertionPoint),roll=number(form,'Roll (degrees, clockwise)',now.rollDeg??0),cutStart=number(form,'Cut-back at start (mm)',now.cutStartMm),cutEnd=number(form,'Cut-back at end (mm)',now.cutEndMm),mark=text(form,'Mark',now.mark);cutStart.min=cutEnd.min='0';
 const apply=el('button',trays?'Apply cable tray':'Apply steel section'),status=el('p');apply.type='submit';status.setAttribute('aria-live','polite');form.append(apply,status);
 const single=()=>!scope||scope.value==='ONE';if(scope)scope.onchange=()=>{mark.parentNode.hidden=!single();};if(scope)scope.onchange();
 form.onsubmit=async event=>{
  event.preventDefault();if(!isCurrent()||apply.disabled)return;apply.disabled=true;
  try{
   // Only what was changed here is written, so other members keep their own roll or grade.
   const values={},section=picker.read(),rollDeg=readNumber(roll);
   if(section!==now.section?.id||now.warnings.length)values.section=section;
   if(grade.value.trim()!==(now.grade??''))values.grade=grade.value.trim();
   if(point.value!==now.insertionPoint)values.insertionPoint=point.value;
   if(rollDeg!==now.rollDeg)values.rollDeg=rollDeg;
   for(const [key,field] of [['cutStartMm',cutStart],['cutEndMm',cutEnd]]){const v=readNumber(field);if(v!==now[key])values[key]=v;}
   if(single()&&mark.value.trim()!==(now.mark??''))values.mark=mark.value.trim();
   if(!Object.keys(values).length){status.textContent='No changes';return;}
   const routeIds=scopes[scope?.value??'ONE'],done=await engine.executeAsync(createCommand(CommandTypes.EDIT_STEEL_MEMBERS,{operation:'assign',routeIds,values},{source:'designer-steel-editor'}),{isCurrent});
   if(done&&isCurrent()){onStatus?.((trays?'Cable tray data applied to ':'Steel data applied to ')+routeIds.length+(routeIds.length===1?' member':' members'));onChange?.();}
  }catch(e){status.textContent=e.message;}finally{apply.disabled=false;}
 };
 root.append(form);
}
