// WT-01 SP-04 step 1: in the inspector of a reducer, offer to resize the run downstream of its
// small end (one step to undo). The plan comes from core/engineering/reducer-downstream-resize.js.
import {reducerDownstreamResizeCommands} from '../../core/engineering/reducer-downstream-resize.js';

export function appendReducerResizeAction(container,engine,routeId,reducerId,{onChange=()=>{},isCurrent=()=>true}={}){
 const route=engine?.getRoutes?.().find(r=>r.id===routeId);if(!route)return null;
 const {plan,commands}=reducerDownstreamResizeCommands(route,reducerId);if(!plan.ok)return null;
 const box=document.createElement('div'),button=document.createElement('button'),status=document.createElement('span');
 box.className='hifi-reducer-resize';button.type='button';button.className='hifi-btn';button.dataset.action='reducer-resize-downstream';
 button.textContent=plan.label;button.disabled=!commands.length;
 const explanation=(plan.warnings||[]).join(' ');
 status.textContent=commands.length?explanation:('No nominal change required. '+explanation).trim();
 button.addEventListener('click',async()=>{
  button.disabled=true;
  try{if(engine.getRoutes().find(r=>r.id===routeId)!==route){status.textContent='Route changed; refresh the downstream resize preview.';onChange();return;}const r=await engine.executePrepared(commands,{isCurrent});if(r&&isCurrent()){status.textContent='Resized '+commands.length+' span(s) to NPS '+plan.nps+'. Undo restores them. '+explanation;onChange();}}
  catch(e){status.textContent=e.message;button.disabled=false;}
 });
 box.append(button,status);container.append(box);return box;
}
