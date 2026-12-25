// Draws members with a catalogue section: from point to point, or upright from one point. Points
// come from the canvas or the command line, through the same drawing tool as guides.
import {createSteelMemberRoute,isTrayMember,readSteelMember,STEEL_MEMBER} from '../../core/engineering/steel-member.js';
import {nextSteelMark} from '../../formats/dxf/semantic/steel-from-drawing.js';
import {activeSettings} from '../../core/workspaces/index.js';
import {steelConversionHost} from '../ui/cad/steel-conversion-panel.js';
import {el,select,text,number,readNumber,sectionPicker,INSERTION_CHOICES} from '../ui/steel-fields.js';
import {createModelGhost} from './model-ghost.js';
import {openSectionCatalogue} from './section-catalogue.js';
import {lastOptions,keepOptions} from '../ui/last-options.js';
// The first values. Later ones start from what was used last.
const FIRST={steel:{kind:'SPAN',height:3000,level:0,grade:''},tray:{kind:'SPAN',height:3000,level:0,grade:'Galvanised steel',point:'BOTTOM-CENTRE'}};
// Beam, column and brace each remember their own section, grade and mark. The first time they start from what was drawn last.
const ROLES={BEAM:{name:'Beam',kind:'SPAN',prefix:'B'},COLUMN:{name:'Column',kind:'UPRIGHT',prefix:'C'},BRACE:{name:'Brace',kind:'SPAN',prefix:'X'}};
const finite=p=>p&&[p.x,p.y,p.z].every(Number.isFinite),mm=n=>Math.round(n*10)/10+' mm';

/** The two ends of the member that these points and this form stand for. */
export function memberEnds(kind,points,height){
 if(kind!=='UPRIGHT')return points.length>1?points.slice(-2):null;
 if(!(height>0))throw Error('The height must be more than 0');
 const a=points.at(-1);return a?[a,{x:a.x,y:a.y,z:a.z+height}]:null;
}
export function openProfileTool({host,hud,renderer,getEngine,selected,status,section=null,trays=false,role=null}){
 host.querySelector('.edit-to-model')?.dispatchEvent(new Event('retire'));
 const own=ROLES[role],memory=trays?'tray':own?role.toLowerCase():'steel',last=lastOptions('member.'+memory,own?{...FIRST.steel,...lastOptions('member.steel',FIRST.steel),prefix:own.prefix}:FIRST[memory]),name=trays?'Cable tray':own?own.name:activeSettings().tools.model.names.profile[1],picked=selected?.()?.type===STEEL_MEMBER&&isTrayMember(selected().attributes)===trays?readSteelMember(selected().attributes):null;
 if(own)last.kind=own.kind;if(section)last.section=section;else if(picked?.section)Object.assign(last,{section:picked.section.id,grade:picked.grade||last.grade,point:picked.insertionPoint});
 const root=el('section'),head=el('header'),close=el('button','×'),form=el('div'),hint=el('p'),problem=el('p'),browse=el('button',trays?'Browse sizes':'Browse sections'),ghost=createModelGhost(renderer);let made=0;
 root.className='edit-to-model edit-profile';root.dataset.geometryControls='true';root.setAttribute('aria-label',name);
 for(const e of ['pointerdown','pointerup','click','dblclick','wheel'])root.addEventListener(e,ev=>ev.stopPropagation());
 // Typing in the form is not a shortcut for another tool; Esc still ends this one.
 root.addEventListener('keydown',ev=>{ev.stopPropagation();if(ev.key==='Escape'){ev.preventDefault();hud().cancel();}});
 close.type=browse.type='button';close.setAttribute('aria-label','Close');close.onclick=()=>hud().cancel();hint.setAttribute('role','status');problem.setAttribute('role','alert');problem.className='edit-problem';browse.className='edit-plain';
 const title=el('strong',name);head.append(title,close);root.append(head,hint,problem,form);
 const sections=sectionPicker(form,trays?'Size':'Section',last.section,{trays});sections.section.closest('label').after(browse);
 const kind=select(form,'Draw',[['SPAN','From point to point'],['UPRIGHT','Upright, from one point']],last.kind),height=number(form,'Height (mm)',last.height),level=number(form,'Level of the first point (mm)',last.level),grade=text(form,'Grade or material',last.grade);
 const more=el('details');more.append(el('summary','Position and mark'));form.append(more);
 const point=select(more,'Point of the section on the line',INSERTION_CHOICES,last.point),roll=number(more,'Roll (degrees, clockwise)',last.roll??0),prefix=text(more,'Mark prefix, for example B',last.prefix);
 const upright=()=>kind.value==='UPRIGHT',keep=()=>{Object.assign(last,{section:sections.section.value,kind:kind.value,height:Number(height.value),level:Number(level.value)||0,grade:grade.value.trim(),point:point.value,roll:Number(roll.value),prefix:prefix.value.trim()});keepOptions('member.'+memory);height.parentNode.hidden=!upright();};
 const say=(points=[],preview=null)=>{
  const from=points.at(-1),length=from&&finite(preview)?Math.hypot(preview.x-from.x,preview.y-from.y,preview.z-from.z):0;
  hint.textContent=(made?made+(trays?made===1?' tray':' trays':made===1?' member':' members')+' drawn. ':'')+(!sections.section.value?trays?'Choose a size first.':'Choose a section first.':!grade.value.trim()?'Enter the grade or material.':upright()?'Click the foot of each upright.':!from?'Click the start, or type x,y,z below.':'Click the end, or type @dx,dy,dz. '+(length?'Length '+mm(length)+'. ':'')+'Double-click ends the row.')+' Esc finishes.';
 };
 let points=[],preview=null;
 const owner={
  tool:trays?'tray':'profile',points:()=>upright()?1:2,level:()=>Number(level.value)||0,next:done=>upright()?[]:[done.at(-1)],
  update(state){points=state.draftPoints||[];preview=state.currentPreviewPoint;problem.textContent=(state.errors||[]).join(' ');say(points,preview);if(points.length&&finite(preview))ghost.line([points.at(-1),preview]);else ghost.clear();},
  async commit(list,isCurrent){
   const engine=getEngine(),routes=engine.getRoutes(),mark=prefix.value.trim(),[start,end]=memberEnds(kind.value,list,upright()?readNumber(height):0);
   const route=createSteelMemberRoute({id:'steel:'+crypto.randomUUID(),section:sections.read(),start,end,grade:grade.value.trim(),rollDeg:readNumber(roll),insertionPoint:point.value,mark:mark?mark+nextSteelMark(routes,mark):undefined});
   await steelConversionHost(getEngine).add([route],isCurrent);made++;status(name+' '+route.spec.custom['STEEL-SECTION']+' · '+mm(Math.hypot(end.x-start.x,end.y-start.y,end.z-start.z)),'ok');return true;
  },
  closed(){ghost.clear();root.remove();},
 };
 form.addEventListener('input',()=>{keep();say(points,preview);});form.addEventListener('change',()=>{keep();say(points,preview);});
 browse.onclick=()=>openSectionCatalogue({trays,selected:sections.section.value,use:id=>{sections.set(id);keep();say(points,preview);}});
 root.addEventListener('retire',()=>hud().cancel());
 keep();host.append(root);hud().showPathMode(owner);
}
