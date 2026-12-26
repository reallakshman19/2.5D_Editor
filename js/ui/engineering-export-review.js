import {reviewEngineeringExport} from '../../core/engineering/export-preflight-review.js';
import {exportContentDigest,exportFormatLosses,issueFindings,makeIssueReceipt} from '../../core/engineering/export-issue.js';
import {projectFileStem} from '../../core/engineering/project-filenames.js';
import {ownWorkspaceDialog} from './workspace-overlay-lifecycle.js';
import {appendPipeOdReconciliation} from './pipe-od-reconciliation.js';

const make=(tag,text)=>{const el=document.createElement(tag);if(text!==undefined)el.textContent=text;return el;};
const button=(text,action)=>{const el=make('button',text);el.type='button';el.onclick=action;return el;};
const browserYield=()=>new Promise(resolve=>setTimeout(resolve,0));
const asBlob=(parts,type)=>parts instanceof Blob?parts:new Blob(Array.isArray(parts)?parts:[parts],{type});

export function attachExportReview(anchor,{engine,isCadActive,getStamp,getClearanceEvidence,getInventory,prepareArtifact,download,catalogueResolver}){
 const open=button('Review export',()=>show());
 open.className='hifi-btn';open.id='hifi-btn-review-export';anchor?.after(open);
 let retireCurrent=null,focusCurrent=null;
 function show(){
  if(focusCurrent){focusCurrent();return;}
  const d=make('dialog');d.className='engineering-dialog engineering-dialog--wide';d.setAttribute('aria-label','Pre-export review');
  const select=make('select');select.setAttribute('aria-label','Review output format');
  for(const [value,label] of [['UXML','UXML'],['PCF','PCF'],['DXF','DXF'],['PROJECT','Save Project']])select.append(new Option(label,value));
  select.value=isCadActive()?'DXF':'UXML';
  const state=make('p'),body=make('div'),actions=make('div'),downloads=make('div');
  body.style.maxHeight='48vh';body.style.overflow='auto';state.setAttribute('aria-live','polite');
  actions.className=downloads.className='engineering-dialog-actions';
  const refresh=button('Refresh checks',run),close=button('Close',retire),draft=button('Download draft review',()=>void produce(false)),
   issue=button('Prepare reviewed issue',()=>void produce(true));
  draft.disabled=issue.disabled=true;
  let job=null,review=null,clearance=null,stamp=null,snapshot=null,notes=new Map(),retired=false;
  const stampCurrent=()=>stamp&&JSON.stringify(stamp)===JSON.stringify(getStamp());
  const match=()=>!retired&&snapshot===engine.getState().model&&stampCurrent()&&review?.format===select.value&&!isCadActive();
  function invalidate(){
   job?.abort();job=null;review=null;clearance=null;notes.clear();body.replaceChildren();downloads.replaceChildren();
   draft.disabled=issue.disabled=true;
  }
  function retire(){
   if(retired)return;
   retired=true;invalidate();unsubscribe();release();
   focusCurrent=retireCurrent=null;if(d.open)d.close();d.remove();
  }
  const release=ownWorkspaceDialog(d,retire);
  const unsubscribe=engine.subscribe(()=>{
   if(snapshot&&(engine.getState().model!==snapshot||!stampCurrent())){
    invalidate();state.textContent='Model changed. Refresh checks to review the current revision.';snapshot=null;
   }
  });
  function render(out,base){
   state.textContent=out.source+' revision '+base.revision+' · '+out.format;
   body.append(make('p',out.caveat));
   for(const loss of exportFormatLosses(out.format))body.append(make('p',loss));
   const entries=Object.entries(out.counts);
   if(entries.length)body.append(make('p',entries.map(([key,count])=>key+' '+count).join(' · ')));
   if(out.classValidation){
    const {PASS,FAIL,UNKNOWN}=out.classValidation;
    body.append(make('p','Piping class · '+PASS+' pass · '+FAIL+' fail · '+UNKNOWN+' unknown'));
   }
   if(out.drafts&&Object.values(out.drafts).some(Boolean)){
    const count=out.drafts;
    body.append(make('p',count.vesselHeads+' heads · '+count.mountedNozzles+' head nozzles · '+count.vesselSaddles+' vessel saddles · '+
     count.associativeDimensions+' associative dimensions · '+(count.brokenReferences+count.brokenMounts)+' unresolved references'));
   }
   if(out.findings.length){
    const detail=make('details'),list=make('ul');detail.append(make('summary','Sample findings and occurrence IDs'));
    for(const row of out.findings)list.append(make('li',row.id+' · '+row.text));
    for(const row of out.classValidation?.sampled||[])list.append(make('li',row.routeId+' / '+row.entityId+' · '+row.status+' · '+
     row.checks.filter(check=>check.status!=='PASS').map(check=>check.reason).join(' · ')));
    detail.append(list);body.append(detail);
   }
   if(!match())return;
   body.append(make('p',clearance?.complete?'Clearance complete · '+clearance.coveredPipes+' spans · '+clearance.overlapCount+' overlap findings':
    'Complete the pipe clearance scan in Diagnostics for this revision to prepare a reviewed issue.'));
   if(clearance?.rows.length){
    const details=make('details'),list=make('ul');details.append(make('summary','Clearance finding IDs'));
    for(const row of clearance.rows.slice(0,50))list.append(make('li',row.code+' · '+row.routeId+' / '+row.entityId+' · '+row.otherRouteId+' / '+row.otherEntityId));
    details.append(list);body.append(details);
   }
   if(out.topology?.missingOD&&catalogueResolver)appendPipeOdReconciliation(body,{model:snapshot,engine,resolver:catalogueResolver,current:match});
   const exceptions=issueFindings(out,clearance);
   if(clearance?.complete&&exceptions.length){
    const group=make('fieldset');group.append(make('legend','Disposition for each exception'));
    for(const check of exceptions){
     const label=make('label',check.label+' · '+check.count+' '),input=make('input');
     input.type='text';input.setAttribute('aria-label','Exception '+check.id);notes.set(check.id,input);
     label.append(input);group.append(label,make('br'));
    }
    body.append(group);
   }
   draft.disabled=false;issue.disabled=!clearance?.complete;
  }
  async function run(){
   invalidate();
   const model=snapshot=engine.getState().model,format=select.value,base=stamp=getStamp(),native=isCadActive(),controller=job=new AbortController();
   state.textContent='Checking the current model revision…';
   await browserYield();
   try{
    const out=await reviewEngineeringExport({model,format,native,yieldControl:browserYield,signal:controller.signal});
    const evidence=native?null:await getClearanceEvidence(model,base.revision);
    if(controller!==job||controller.signal.aborted||engine.getState().model!==model||!stampCurrent())return;
    review=out;clearance=evidence;render(out,base);
   }catch(error){if(controller===job&&!controller.signal.aborted)state.textContent='Review unavailable. '+error.message;}
   finally{if(controller===job)job=null;}
  }
  async function produce(reviewed){
   if(!match()||job)return;
   const controller=job=new AbortController(),{signal}=controller,base=stamp,model=snapshot,out=review,evidence=clearance;
   const exceptionNotes=Object.fromEntries([...notes].map(([id,input])=>[id,input.value.trim()]));
   if(reviewed&&issueFindings(out,evidence).some(row=>!exceptionNotes[row.id])){
    state.textContent='Enter a disposition for each listed exception before issuing.';job=null;return;
   }
   const id=globalThis.crypto.randomUUID(),stem=projectFileStem(base.name)+'-r'+base.revision+'-'+id;
   draft.disabled=issue.disabled=true;downloads.replaceChildren();
   try{
    state.textContent='Calculating material quantities for revision '+base.revision+'…';
    const inventory=await getInventory(model,{signal});
    if(!match()||signal.aborted)return;
    const files=[];
    if(reviewed){
     state.textContent='Writing the reviewed '+out.format+' artifact…';
     const result=await prepareArtifact(out.format,model,{signal});
     if(!match()||signal.aborted)return;
     const ext={UXML:'.uxml',PCF:'.pcf',DXF:'.dxf',PROJECT:'.solidplan'}[out.format];
     const blob=asBlob(result.blob??result.fileParts??result.bytes??result.text,result.mime);
     files.push({blob,name:stem+ext,mime:result.mime,note:result.warning??null,warnings:result.warnings??[]});
     state.textContent='Writing the occurrence MTO and checking file bytes…';
     const csv=await getInventory(model,{occurrenceCsv:true,signal});
     if(!match()||signal.aborted)return;
     files.push({blob:asBlob(csv.csvChunks,'text/csv'),name:stem+'-mto.csv',mime:'text/csv',occurrences:csv.occurrenceCount});
    }
    const artifacts=[];
    for(const {blob,...metadata} of files)artifacts.push({...metadata,sizeBytes:blob.size,digest:await exportContentDigest(blob,{signal})});
    if(!match()||signal.aborted)return;
    const receipt=makeIssueReceipt({id,stamp:base,review:out,clearance:evidence,inventory,exceptionNotes,artifacts,reviewed});
    const receiptText=JSON.stringify(receipt,null,2),receiptName=stem+(reviewed?'-issue.json':'-draft-review.json');
    if(reviewed){
     downloads.append(button('Download reviewed '+out.format,()=>download(files[0].blob,files[0].name,files[0].mime)),
      button('Download issue MTO CSV',()=>download(files[1].blob,files[1].name,files[1].mime)),
      button('Download issue receipt',()=>download(receiptText,receiptName,'application/json')));
     state.textContent='Reviewed issue ready · revision '+base.revision+' · '+receipt.exceptions.length+' recorded exception dispositions';
    }else{
     download(receiptText,receiptName,'application/json');
     state.textContent='Draft review prepared · revision '+base.revision;
    }
   }catch(error){if(job===controller&&!signal.aborted)state.textContent=error.message;}
   finally{if(job===controller){job=null;draft.disabled=!match();issue.disabled=!match()||!clearance?.complete;}}
  }
  actions.append(draft,issue,close);d.append(make('h3','Pre-export review'),select,refresh,state,body,actions,downloads);
  select.onchange=run;d.addEventListener('close',retire,{once:true});retireCurrent=retire;focusCurrent=()=>d.focus();
  document.body.append(d);d.show();void run();
 }
 return ()=>{retireCurrent?.();open.remove();};
}
