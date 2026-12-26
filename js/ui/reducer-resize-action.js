import {nominalForOd} from '../../core/engineering/reducer-downstream-resize.js';
import {nominalDn,nominalSizeLabel} from '../../core/engineering/nominal-size.js';
import {planPartChange} from '../../core/engineering/part-change-plan.js';

export function appendReducerResizeAction(container,engine,routeId,reducerId,{onChange,isCurrent,catalogueResolver,onStatus}){
 const source=engine.getState().model,route=source.routes.find(r=>r.id===routeId);
 const reducer=route?.engineering?.find(e=>e.id===reducerId&&e.type==='REDUCER');
 const size=nominalDn(reducer?.payload?.branchSize)??nominalForOd(reducer?.payload?.reducerSmallOdMm)?.dn;
 if(!size||!reducer?.ports?.runOut||!catalogueResolver?.library)return;
 const box=document.createElement('div'),preview=document.createElement('button'),apply=document.createElement('button');
 const status=document.createElement('div'),items=document.createElement('ul');
 const current=()=>isCurrent()&&box.isConnected&&engine.getState().model===source;
 box.className='hifi-reducer-resize';
 preview.type=apply.type='button';preview.className=apply.className='hifi-btn';
 preview.dataset.action='reducer-resize-downstream';
 preview.textContent='Preview downstream resize to '+nominalSizeLabel(size);
 apply.textContent='Apply downstream resize';apply.hidden=true;
 status.setAttribute('aria-live','polite');
 let prepared;
 preview.onclick=async()=>{
  if(!current()||preview.disabled)return;
  preview.disabled=true;apply.hidden=true;items.replaceChildren();prepared=null;
  status.textContent='Checking catalogue rows and fitting clearances…';
  try{
   const plan=await planPartChange(source,{parts:[{routeId,id:reducerId}],scope:'REDUCER_RUN',to:{size}},catalogueResolver);
   if(!current())return;
   for(const row of plan.rows.filter(row=>row.status!=='SKIP')){
    const item=document.createElement('li');item.textContent=[row.what,row.change,row.detail].filter(Boolean).join(' · ');items.append(item);
   }
   if(!plan.blocked){prepared=plan.command;apply.hidden=false;status.textContent='Review the affected run before applying.';}
   else status.textContent=plan.nothing&&!plan.problems.length&&!plan.rows.some(row=>row.status==='ASK'&&!row.answer)
    ?'The run already matches the reducer outlet.':'Resolve the listed catalogue or clearance issues in Change before resizing.';
  }catch(error){status.textContent=error.message;}finally{preview.disabled=false;}
 };
 apply.onclick=async()=>{
  if(!prepared||!current()||apply.disabled)return;
  apply.disabled=true;
  try{
   const result=await engine.executeNetwork(prepared,{isCurrent:current});
   if(result?.applied&&isCurrent()){onStatus('Downstream pipes and fittings resized');onChange();}
   else status.textContent=result?.warnings?.join(' · ')||'The model changed. Prepare the resize again.';
  }catch(error){status.textContent=error.message;}finally{apply.disabled=false;}
 };
 box.append(preview,status,items,apply);container.append(box);
}
