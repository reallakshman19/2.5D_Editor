import {reviewEngineeringExport} from '../../core/engineering/export-preflight-review.js';
import {ownWorkspaceDialog} from './workspace-overlay-lifecycle.js';
const make=(tag,text)=>{const el=document.createElement(tag);if(text!==undefined)el.textContent=text;return el;};
export function attachExportReview(anchor,{engine,isCadActive}){
 const button=make('button','Review export');button.type='button';button.className='hifi-btn';button.id='hifi-btn-review-export';anchor?.after(button);
 let dialog=null,revision=0,retireCurrent;
 button.onclick=()=>{
  if(dialog?.open){dialog.focus();return;}
  const d=dialog=make('dialog');d.className='engineering-dialog engineering-dialog--compact';d.setAttribute('aria-label','Pre-export review');
  const select=make('select');select.setAttribute('aria-label','Review output format');
  for(const [value,label] of [['UXML','UXML'],['PCF','PCF'],['DXF','DXF'],['PROJECT','Save Project']]){const o=make('option',label);o.value=value;select.append(o);}
  select.value=isCadActive()?'DXF':'UXML';
  const state=make('p'),body=make('div'),refresh=make('button','Refresh checks'),close=make('button','Close');
  body.style.maxHeight='38vh';body.style.overflow='auto';state.setAttribute('aria-live','polite');
  d.append(make('h3','Pre-export review'),make('p','Advisory only. Save and Export remain available.'),select,refresh,state,body,close);
  document.body.append(d);
  const retire=()=>{if(dialog!==d)return;dialog=null;revision++;unsubscribe();release();if(d.open)d.close();d.remove();};
  const release=ownWorkspaceDialog(d,retire);
  let snapshot=null;
  const unsubscribe=engine.subscribe(s=>{if(snapshot&&s.model!==snapshot){state.textContent='Model changed. Refresh checks to review the current version.';body.replaceChildren();revision++;}});
  const run=async()=>{
   const token=++revision,model=engine.getState().model,native=isCadActive(),format=select.value;snapshot=model;
   state.textContent='Checking current snapshot…';body.replaceChildren();
   await new Promise(r=>setTimeout(r,0));
   try{
    const out=await reviewEngineeringExport({model,format,native,yieldControl:()=>new Promise(r=>setTimeout(r,0))});
    if(dialog!==d||revision!==token)return;
    if(engine.getState().model!==model||isCadActive()!==native){state.textContent='Source changed. Refresh checks.';return;}
    state.textContent=out.source+' · '+out.format;
    body.append(make('p',out.caveat));
    const entries=Object.entries(out.counts);
    body.append(make('p',entries.length?entries.map(([k,n])=>k+': '+n).join(' · '):'No listed findings in this limited check.'));
    if(out.findings.length){const line=make('ul');for(const f of out.findings)line.append(make('li',f.id+': '+f.text));body.append(line);}
   }catch(e){if(dialog===d&&token===revision)state.textContent='Review unavailable: '+e.message+'; export remains available.';}
  };
  refresh.onclick=run;select.onchange=run;close.onclick=retire;d.addEventListener('close',retire,{once:true});retireCurrent=retire;
  d.show();void run();
 };
 return ()=>{retireCurrent?.();button.remove();};
}
