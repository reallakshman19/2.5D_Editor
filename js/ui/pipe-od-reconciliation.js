import {createRecordFinder} from '../../core/engineering/part-change-records.js';
import {missingPipeOdCommand,previewMissingPipeOds} from '../../core/engineering/pipe-od-reconciliation.js';

const el=(tag,text)=>{const node=document.createElement(tag);if(text!==undefined)node.textContent=text;return node;};
const button=(label,action)=>{const node=el('button',label);node.type='button';node.onclick=action;return node;};
export function appendPipeOdReconciliation(parent,{model,engine,resolver,current}){
 const details=el('details'),body=el('div'),status=el('p');
 status.setAttribute('aria-live','polite');
 let prepared=null;
 const load=async()=>{
  body.replaceChildren();status.textContent='Finding exact pipe sections…';prepared=null;
  try{
   const finder=createRecordFinder(resolver());await finder.prepare(['PIPE']);
   const review=await previewMissingPipeOds(model,finder,{yieldControl:()=>new Promise(resolve=>setTimeout(resolve,0))});
   if(!current())return;
   const selections=new Map(),preview=button('Preview selected OD assignments',check),apply=button('Apply selected OD assignments',commit);
   const list=el('ul');apply.disabled=true;
   for(const group of review.groups){
    const item=el('li',[group.parts.length+' spans','DN '+(group.size||'?'),'Sch '+(group.schedule||'?'),group.reason,
     group.candidates.length+' candidates'].join(' · '));
    const ids=group.parts.slice(0,12).map(p=>p.routeId+' / '+p.id);
    if(ids.length)item.append(el('p',ids.join(', ')+(group.parts.length>ids.length?' and '+(group.parts.length-ids.length)+' more':'')+' · '+(group.wallThicknessMm??'unknown')+' mm authored wall'));
    if(group.candidates.length){
     const select=el('select');select.setAttribute('aria-label','Exact OD source for DN '+(group.size||'?')+' schedule '+(group.schedule||'?'));
     select.append(new Option('Keep OD unknown',''),...group.candidates.map(r=>new Option(r.id+' · '+r.odMm+' mm OD / '+r.wallThicknessMm+' mm wall',r.id)));
     select.onchange=()=>{prepared=null;apply.disabled=true;selections.set(group.key,select.value);};
     item.append(select);
    }
    list.append(item);
   }
   async function check(){
    prepared=null;apply.disabled=preview.disabled=true;
    try{
     const command=missingPipeOdCommand(review,selections),result=await engine.previewNetwork(command);
     if(!current())return;
     if(!result.routes.length)throw Error(result.warnings.join(' · ')||'The selected sections do not fit');
     prepared=command;apply.disabled=false;
     status.textContent=command.edits.length+' exact assignments ready. Pipe lengths and route IDs will be retained.';
    }catch(error){if(current())status.textContent=error.message;}
    finally{preview.disabled=false;}
   }
   async function commit(){
    const command=prepared;if(!command||!current())return;
    apply.disabled=preview.disabled=true;
    try{
     const result=await engine.executeNetwork({...command,record:{at:new Date().toISOString(),what:'Pipe section',change:'Reconcile missing outside diameter',count:command.edits.length}},{isCurrent:current});
     if(current()&&!result?.applied)throw Error(result?.warnings?.join(' · ')||'Refresh the source review');
    }catch(error){if(current())status.textContent=error.message;}
    finally{if(current()){preview.disabled=false;apply.disabled=!prepared;}}
   }
   status.textContent=review.missing+' missing outside diameters across '+review.visited+' pipe spans.';
   body.append(list,preview,apply);
  }catch(error){if(current())status.textContent=error.message;}
 };
 details.append(el('summary','Reconcile missing pipe OD'),button('Find exact source sections',load),status,body);
 parent.append(details);
}
