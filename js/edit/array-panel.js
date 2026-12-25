// Copies of the selected walls, slabs or objects in rows and columns, or around a point.
import {createCommand,CommandTypes} from '../../editor/command-types.js';
import {planSolidEdit,isSolidRecord} from '../../core/engineering/solid-edit.js';
import {solidOutline} from '../../core/engineering/solid-outline.js';
import {el,select,number,readNumber} from '../ui/steel-fields.js';
import {createModelGhost} from './model-ghost.js';
import {toolPanel} from './tool-panel.js';
import {lastOptions,keepOptions} from '../ui/last-options.js';
const FIRST={kind:'GRID',columns:3,rows:1,count:6,angle:360},gap=v=>Math.max(100,Math.ceil(v*1.2/100)*100);
export function openArrayPanel({host,renderer,getEngine,ids,status}){
 const last=lastOptions('array',FIRST),engine=getEngine(),model=engine.getState().model,parts=model.components.filter(c=>ids.includes(c.id)&&isSolidRecord(c));if(!parts.length){status('Select a wall, a slab or an object first','active');return null;}
 const pts=parts.flatMap(c=>solidOutline(c)?.corners||[c.geometry.origin]),lo=k=>Math.min(...pts.map(p=>p[k])),hi=k=>Math.max(...pts.map(p=>p[k])),ghost=createModelGhost(renderer),copyId=crypto.randomUUID();
 const done=()=>{off?.();window.removeEventListener('keydown',keys,true);ghost.clear();root.remove();},keys=e=>{if(e.key==='Escape'&&root.isConnected){e.stopPropagation();e.preventDefault();done();}};
 const {root,form,hint,problem}=toolPanel(host,'Array',{close:done}),off=engine.subscribe?.(()=>{if(engine.getState().model!==model)done();});window.addEventListener('keydown',keys,true);
 const kind=select(form,'Arrange',[['GRID','In rows and columns'],['ROUND','Around a point']],last.kind),grid=el('div'),round=el('div'),apply=el('button','Create copies');form.append(grid,round,apply);apply.type='button';apply.className='edit-apply';
 const f={columns:number(grid,'Columns, to the east',last.columns),dx:number(grid,'Distance between columns (mm)',gap(hi('x')-lo('x'))),rows:number(grid,'Rows, to the north',last.rows),dy:number(grid,'Distance between rows (mm)',gap(hi('y')-lo('y'))),count:number(round,'Number, with the first one',last.count),angle:number(round,'Angle to fill (degrees)',last.angle),cx:number(round,'Centre X (mm)',Math.round((lo('x')+hi('x'))/2)),cy:number(round,'Centre Y (mm)',Math.round(lo('y')-gap(hi('y')-lo('y'))))};
 const whole=i=>{const v=readNumber(i);if(!Number.isInteger(v)||v<1)throw Error('Enter a whole number for: '+i.getAttribute('aria-label'));return v;};
 function command(){
  if(kind.value==='GRID'){const c=whole(f.columns),r=whole(f.rows);if(c*r<2)throw Error('Enter 2 or more columns or rows');return {operation:'copy',ids:parts.map(p=>p.id),copyId,grid:[{delta:{x:readNumber(f.dx),y:0,z:0},count:c-1},{delta:{x:0,y:readNumber(f.dy),z:0},count:r-1}]};}
  const n=whole(f.count),a=readNumber(f.angle);if(n<2)throw Error('Enter 2 or more');return {operation:'copy',ids:parts.map(p=>p.id),copyId,around:{pivot:{x:readNumber(f.cx),y:readNumber(f.cy),z:0},angle:Math.abs(a)>=360?a/n:a/(n-1),count:n-1}};
 }
 function preview(){
  grid.hidden=kind.value!=='GRID';round.hidden=!grid.hidden;problem.textContent='';
  try{const p=planSolidEdit(model.components,command());ghost.follow(p.added);hint.textContent=p.added.length+(p.added.length===1?' copy':' copies')+', shown in blue.';apply.disabled=false;}catch(e){ghost.follow([]);hint.textContent='';problem.textContent=e.message;apply.disabled=true;}
 }
 apply.onclick=async()=>{apply.disabled=true;try{const c=command(),n=planSolidEdit(model.components,c).added.length;Object.assign(last,{kind:kind.value,columns:Number(f.columns.value),rows:Number(f.rows.value),count:Number(f.count.value),angle:Number(f.angle.value)});keepOptions('array');if(await engine.executeAsync(createCommand(CommandTypes.EDIT_SOLIDS,c,{source:'array'}),{isCurrent:()=>engine.getState().model===model}))status(n+(n===1?' copy':' copies')+' made · Ctrl+Z undoes it','ok');done();}catch(e){problem.textContent=e.message;apply.disabled=false;}};
 root.addEventListener('input',preview);root.addEventListener('change',preview);preview();return done;
}
