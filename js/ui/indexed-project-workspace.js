import {linePropertyFields} from '../../core/engineering/line-property-transaction.js';
import {projectFileStem} from '../../core/engineering/project-filenames.js';
import {productionTeePaths} from '../../core/engineering/production-tee.js';
import {mountProductionTeePreview} from '../edit/production-tee-preview.js';
import {attachIndexedPlan} from './indexed-project-plan.js';
import {ownWorkspaceDialog} from './workspace-overlay-lifecycle.js';

const MiB=1024*1024,numeric=new Intl.NumberFormat(undefined,{maximumFractionDigits:2});
const size=n=>numeric.format(n/MiB)+' MiB';
const e=(tag,text)=>{const node=document.createElement(tag);if(text!==undefined)node.textContent=text;return node;};
function button(label,action){const node=e('button',label);node.type='button';node.onclick=action;return node;}
function labelled(parent,label,input){const wrapper=e('label',label);input.setAttribute('aria-label',label);wrapper.append(input);parent.append(wrapper);return input;}
function numberInput(value){const input=e('input');input.type='number';input.step='any';input.value=value;return input;}
const fileName=kind=>kind==='project'?['.solidplan','application/octet-stream']:kind==='model'?['-model.solidplan','application/json']:['-occurrences.csv','text/csv'];

export function openIndexedWorkspace({file,defaultLimit=16,onLimitChange,getProject,catalogueResolver,download,onClose}){
 const dialog=e('dialog'),header=e('header'),heading=e('h2','Indexed project workspace'),setup=e('div'),actions=e('div'),status=e('p');
 const worker=new Worker(new URL('../../runtime/engineering/indexed-project-worker.js',import.meta.url),{type:'module'});
 dialog.className='engineering-dialog indexed-project-dialog';dialog.setAttribute('aria-label','Indexed project workspace');
 status.setAttribute('role','status');status.className='indexed-project-status';
 setup.className='indexed-project-toolbar';actions.className='indexed-project-toolbar';
 let sequence=0,active=null,disposed=false,stats=null,overview=null,selected=null,detail=null,preview=null,offset=0,recoveries=[];
 let tee=null;
 const limit=labelled(setup,'Working set (MiB)',numberInput(defaultLimit));limit.min='1';limit.max='512';limit.step='1';
 const fileInput=e('input');fileInput.type='file';fileInput.accept='.solidplan';fileInput.hidden=true;fileInput.setAttribute('aria-label','Indexed project file');
 const choose=button('Open indexed project',()=>fileInput.click());
 const create=button('Index current model',()=>withLimit(limit=>{
  selected=null;detail=null;preview=null;
  return operate('create',{project:getProject(),limit},show);
 }));
 const recovery=labelled(setup,'Indexed recovery project',e('select'));
 const resume=button('Resume recovery',()=>recover(false)),fork=button('Restore recovery copy',()=>recover(true));
 setup.prepend(choose,create,fileInput);setup.append(resume,fork);
 const close=button('Close',()=>dialog.close());header.append(heading,close);

 const metrics=e('dl');metrics.className='indexed-project-metrics';
 const grid=e('div');grid.className='indexed-project-grid';
 const browser=e('section'),right=e('section');browser.setAttribute('aria-label','Indexed route browser');right.setAttribute('aria-label','Indexed route detail');
 const search=e('input');search.type='search';labelled(browser,'Find a route or line',search);
 const navigation=e('div'),pageStatus=e('p'),list=e('div');list.className='indexed-route-list';
 const previous=button('Previous routes',()=>page(Math.max(0,offset-60))),next=button('Next routes',()=>page(offset+60));
 navigation.className='indexed-project-toolbar';navigation.append(previous,next,pageStatus);browser.append(navigation,list);
 const canvas=e('canvas');canvas.setAttribute('aria-label','Indexed route plan');
 const picked=e('h3','Select a route'),values=e('p'),form=e('form');form.className='indexed-project-edit';
 const type=labelled(form,'Edit operation',e('select'));
 type.append(new Option('Translate connected routes','translate'),new Option('Move a route node','node'),new Option('Edit line property','line'));
 const fieldGroup=e('div'),pointGroup=e('div');fieldGroup.className=pointGroup.className='indexed-project-toolbar';
 const nodeId=labelled(pointGroup,'Route node ID',e('input'));nodeId.setAttribute('list','indexed-nodes');
 const suggestions=e('datalist');suggestions.id='indexed-nodes';pointGroup.append(suggestions);
 const axes=['X','Y','Z'];
 const xyz=axes.map(k=>labelled(pointGroup,k+' (mm)',numberInput('0')));
 const lineField=labelled(fieldGroup,'Line property',e('select'));
 for(const [key,label] of linePropertyFields)lineField.append(new Option(label,key));
 const lineValue=labelled(fieldGroup,'Property value',e('input')),lines=labelled(fieldGroup,'Additional route IDs',e('input'));
 lines.placeholder='Comma-separated route IDs';
 const note=e('p');note.className='indexed-project-preview';
 const previewButton=button('Preview edit',previewEdit),apply=button('Apply edit',()=>{
  if(preview)operate('apply',{token:preview.token,focus:selected},showFocus);
 });
 const planToggle=button('Show plant overview',()=>{closeTee();plan.show(overview,null,selected);});
 const planTools=e('div');planTools.className='indexed-project-toolbar';
 const teeButton=button('Insert automatic tee',openTee),teeHost=e('div'),exact=e('form');
 exact.className='indexed-project-toolbar';exact.hidden=true;
 const spanId=labelled(exact,'Pipe span ID',e('input'));
 const findSpan=button('Find span on selected route',()=>{if(spanId.value.trim())pickTee({routeId:selected,segmentId:spanId.value.trim()});});
 exact.onsubmit=event=>{event.preventDefault();findSpan.click();};exact.append(findSpan);
 planTools.append(planToggle,teeButton);
 form.append(pointGroup,fieldGroup,previewButton,apply,note);form.onsubmit=event=>event.preventDefault();
 right.append(planTools,canvas,picked,values,form,exact,teeHost);grid.append(browser,right);

 const undo=button('Undo',()=>step('undo')),redo=button('Redo',()=>step('redo'));
 const save=button('Save indexed project',()=>output('project',false));
 const saveFile=button('Save to a file',()=>output('project',true));saveFile.hidden=typeof showSaveFilePicker!=='function';
 const model=button('Export model JSON',()=>output('model',false)),mto=button('Export occurrence CSV',()=>output('mto',false));
 const cancel=button('Cancel operation',()=>{if(active)worker.postMessage({id:active.id,type:'cancel'});});
 actions.append(save,saveFile,model,mto,undo,redo,cancel);
 dialog.append(header,setup,metrics,actions,status,grid);
 const plan=attachIndexedPlan(canvas,id=>selectDetail(id),(point,tolerance)=>pickTee({point,tolerance}));

 function bytesLimit(){
  const value=limit.valueAsNumber;
  if(!Number.isInteger(value)||value<1||value>512)throw Error('Enter a whole number between 1 and 512 MiB');
  if(value!==defaultLimit){onLimitChange?.(value);defaultLimit=value;}
  return value*MiB;
 }
 function withLimit(run){
  try{return run(bytesLimit());}catch(error){status.textContent=error.message;return false;}
 }
 function disable(){
  for(const control of [choose,create,limit,fileInput,recovery,search,previous,next,...form.elements])control.disabled=Boolean(active);
  resume.disabled=fork.disabled=Boolean(active)||!recovery.value;
  for(const control of [save,saveFile,model,mto])control.disabled=Boolean(active)||!stats;
  undo.disabled=Boolean(active)||!stats?.canUndo;redo.disabled=Boolean(active)||!stats?.canRedo;
  apply.disabled=Boolean(active)||!preview||!stats?.canEdit;previewButton.disabled=Boolean(active)||!detail||!stats?.canEdit;
  cancel.hidden=!active;form.hidden=!detail||Boolean(tee);grid.hidden=!stats;
  teeButton.hidden=Boolean(tee);teeButton.disabled=Boolean(active)||!detail||!stats?.canEdit||!catalogueResolver;
  exact.hidden=!tee;spanId.disabled=findSpan.disabled=Boolean(active);
  nodeId.parentElement.hidden=type.value!=='node';pointGroup.hidden=type.value==='line';fieldGroup.hidden=type.value!=='line';
 }

 function describe(s){
  if(!s)return;
  stats=s;heading.textContent=s.name;metrics.replaceChildren();
  for(const [label,value] of [
   ['Routes',numeric.format(s.routes)],['Pipe spans',numeric.format(s.pipes)],['Live revision',s.revision],
   ['Recoverable revision',s.recoverableRevision??'Unavailable'],['Saved file revision',s.savedRevision??'No saved file'],
   ['Decoded model',size(s.decodedBytes)],['Working set',size(s.limit)],['Peak page work',size(s.peak)],
   ['Directory',size(s.directoryBytes+s.relationBytes)]
  ])metrics.append(e('dt',label),e('dd',String(value)));
  disable();
 }

 function listRows(data){
  list.replaceChildren();
  for(const route of data.rows){
   const row=button(route.line,()=>selectDetail(route.id));row.dataset.routeId=route.id;row.setAttribute('aria-pressed',String(selected===route.id));
   row.append(e('small',route.id+' · '+route.spans.toLocaleString()+' spans'));list.append(row);
  }
  pageStatus.textContent=data.matched?(offset+1)+'–'+Math.min(offset+data.rows.length,data.matched)+' of '+data.matched:'No matching routes';
  previous.hidden=offset===0;next.hidden=offset+data.rows.length>=data.matched;
 }
 function show(payload){
  closeTee();
  detail=null;selected=payload.focus;picked.textContent='Select a route';values.textContent='';
  describe(payload.stats);overview=payload.overview;preview=null;note.textContent='';
  offset=0;search.value='';listRows(payload.directory);plan.show(overview,null,selected);
  status.textContent=stats.storageError?'Read-only indexed view. '+stats.storageError:'Indexed revision '+stats.revision+' ready.';
  disable();
 }
 async function showFocus(payload){
  show(payload);
  if(selected)await selectDetail(selected);
 }
 function fillRecoveries(rows){
  recoveries=rows;recovery.replaceChildren(new Option('Choose a recovery revision',''));
  for(const row of rows)recovery.add(new Option(row.name+' · r'+row.revision+' · '+new Date(row.updated).toLocaleString(),row.id));
  disable();
 }

 function send(type,args){
  if(active||disposed)return Promise.reject(Error('An indexed operation is already active'));
  const id=++sequence;
  return new Promise((resolve,reject)=>{active={id,resolve,reject};disable();worker.postMessage({id,type,args});});
 }
 worker.onmessage=({data:message})=>{
  const job=active;if(message.id!==job?.id)return;
  if(message.progress){const p=message.progress;status.textContent='Processed '+p.done.toLocaleString()+' of '+p.total.toLocaleString()+' '+p.kind;return;}
  active=null;disable();
  if(message.error)job.reject(Error(message.error));else job.resolve(message.result);
 };
 worker.onerror=event=>{const job=active;active=null;disable();job?.reject(Error(event.message||'Indexed project worker unavailable'));};

 async function operate(type,args,success){
  if(active||disposed)return;
  try{status.textContent='Working…';const result=await send(type,args);if(!disposed)await success(result);}
  catch(error){if(!disposed)status.textContent=error.message;}
 }
 function load(file){
  return withLimit(limit=>{
   selected=null;detail=null;preview=null;
   return operate('open',{file,limit},show);
  });
 }
 fileInput.onchange=()=>{const f=fileInput.files?.[0];fileInput.value='';if(f)load(f);};
 recovery.onchange=disable;
 function recover(fork){
  const id=recovery.value;if(!recoveries.some(r=>r.id===id))return;
  selected=null;detail=null;preview=null;
  withLimit(limit=>operate('recover',{id,limit,fork},show));
 }
 limit.onchange=()=>{if(stats)withLimit(limit=>operate('budget',{limit,focus:selected},showFocus));};
 function page(start){
  operate('directory',{query:search.value,offset:start},result=>{offset=start;listRows(result);status.textContent='Route directory ready.';});
 }
 search.onchange=()=>page(0);search.onkeydown=event=>{if(event.key==='Enter')page(0);};
 async function selectDetail(id){
  if(!id)return;
  closeTee();
  await operate('detail',{id},d=>{
   detail=d;selected=id;preview=null;describe(d.stats);
   for(const row of list.children)row.setAttribute('aria-pressed',String(row.dataset.routeId===id));
   picked.textContent=d.route.line;values.textContent=d.route.spans.toLocaleString()+' spans · '+d.route.nodes.toLocaleString()+' authored nodes';
   suggestions.replaceChildren(...d.nodes.map(n=>new Option(n.id,n.id)));
   nodeId.value=d.nodes[0]?.id||'';syncInputs();
   plan.show(overview,d,id);status.textContent='Route details loaded.';disable();
  });
 }
 function invalidate(){preview=null;note.textContent='';disable();}
 function closeTee(){
  if(!tee)return;
  tee.dispose();tee=null;disable();
 }
 function openTee(){
  if(tee||!detail||!stats?.canEdit||active)return;
  invalidate();spanId.value='';plan.show(overview,detail,selected);
  tee=mountProductionTeePreview({host:teeHost,resolver:catalogueResolver,close:closeTee,confirmOwner:true,inFlow:true,
   draw:change=>plan.preview(productionTeePaths(change)),clear:()=>plan.preview([]),mark:p=>plan.mark(p),
   async preview(command){
    const result=await send('preview',{kind:'tee',command});
    if(!disposed){describe(result.stats);status.textContent=result.pages+' changed pages · Tee ready at revision '+result.revision+'.';}
    return result;
   },
   async apply(prepared,{isCurrent}){
    if(!isCurrent())return null;
    const result=await send('apply',{token:prepared.token,focus:prepared.change.routeId});
    if(!disposed){
     await showFocus(result);
     status.textContent='Tee and branch applied · revision '+result.stats.revision+'.';
    }
    return result.stats;
   }});
  disable();
 }
 function pickTee(intent){
  const owner=tee;
  if(!owner||active)return;
  if(!owner.canPick()){status.textContent='Use Pick again to change the selected pipe.';return;}
  const mode=owner.mode();
  operate('pickTee',{...intent,mode},result=>{
   if(tee!==owner||owner.mode()!==mode)return;
   owner.offer(result.items,result.message);status.textContent='Pipe pick ready.';
  });
 }
 function syncInputs(){
  if(type.value==='line'){lineValue.value=detail?.spec?.[lineField.value]??'';lineValue.type=linePropertyFields.find(([key])=>key===lineField.value)?.[2]==='number'?'number':'text';}
  else{
   const point=type.value==='node'?detail?.nodes.find(n=>n.id===nodeId.value):null;
   for(const [i,input] of xyz.entries())input.value=point?point[axes[i].toLowerCase()]:type.value==='node'?'':0;
  }
  invalidate();
 }
 type.onchange=nodeId.onchange=lineField.onchange=syncInputs;form.addEventListener('input',invalidate);

 function previewEdit(){
  const kind=type.value,intent={kind,routeId:selected};
  if(kind==='line'){
   intent.values=[{key:lineField.value,value:lineValue.value===''?null:lineValue.type==='number'?lineValue.valueAsNumber:lineValue.value}];
   intent.routeIds=lines.value.split(',').map(x=>x.trim()).filter(Boolean);
  }else{
   intent.nodeId=nodeId.value.trim();intent.xyz=Object.fromEntries(xyz.map((x,i)=>[axes[i].toLowerCase(),x.valueAsNumber]));
  }
  operate('preview',intent,p=>{
   preview=p;describe(p.stats);note.textContent=p.scope.length+' routes · '+p.pages+' changed pages'+(p.warnings.length?' · '+p.warnings.join(' · '):'');
   status.textContent=p.label+' ready at revision '+p.revision+'.';
  });
 }

 function step(direction){operate(direction,{focus:selected},showFocus);}
 async function output(kind,toFile){
  if(active||!stats)return;
  try{
   let handle=null;
   if(toFile){const [suffix,mime]=fileName(kind);handle=await showSaveFilePicker({suggestedName:projectFileStem(stats.name,'piping-project')+suffix,
    types:[{description:'Indexed project',accept:{[mime]:['.solidplan']}}]});}
   await operate('output',{kind,handle},result=>{
    describe(result.stats);
    if(result.file)download(result.file,result.name,result.file.type);
    status.textContent=(result.delivery==='file'?'Saved and reopened file':'Verified output handed to the browser')+' · revision '+result.revision+' · '+
     size(result.bytes)+' · '+result.storage+(result.occurrences===undefined?'':' · '+result.occurrences.toLocaleString()+' occurrences');
   });
  }catch(error){if(error.name!=='AbortError')status.textContent=error.message;}
 }
 function dispose(){
  if(disposed)return;disposed=true;worker.terminate();active?.reject(Error('Indexed workspace closed'));active=null;closeTee();plan.dispose();
  if(dialog.open)dialog.close();dialog.remove();onClose?.();
 }
 dialog.addEventListener('keydown',event=>{
  if(!(event.ctrlKey||event.metaKey)||event.altKey||event.key.toLowerCase()!=='s')return;
  event.preventDefault();if(!active&&stats)void output('project',typeof showSaveFilePicker==='function');
 });
 dialog.addEventListener('close',dispose);document.body.append(dialog);ownWorkspaceDialog(dialog,dispose);dialog.showModal();disable();
 if(file)load(file);else operate('recoveries',{},rows=>{fillRecoveries(rows);status.textContent='Open an indexed project or resume local recovery.';});
 return {close:dispose,load};
}
