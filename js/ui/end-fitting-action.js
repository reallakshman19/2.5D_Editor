// WT-01 SP-09 (E-22, E-10): close or flange an open route end from its Diagnostics row.
// Cap, plug, blind flange, or weld-neck / slip-on flange (for example at a nozzle), placed flush:
// the pipe is cut back by the fitting length. Records and lengths come from the pinned catalogue;
// where it has none, the designer types the length.
import {createCatalogueLibrary} from '../../data/catalogue/library.js';
import {endFittingChoices,endFittingFamily,endFittingLength,endFittingNote,endFittingPayload} from '../../core/engineering/end-fitting-catalogue.js';
const el=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
let shared=null;
const catalogue=()=>shared??=createCatalogueLibrary();
export function endFittingControl(engine,row,onPlaced,{library=null}={}){
 const box=el('span'),kind=el('select'),record=el('select'),length=el('input'),place=el('button','Place'),note=el('span');
 box.className='engineering-end-fitting';box.dataset.testid='end-fitting-'+row.routeId+'-'+row.entityId;
 for(const [v,t] of [['CAP','Cap'],['PLUG','Plug'],['BLIND','Blind flange'],['FLANGE:WN','Weld-neck flange'],['FLANGE:SO','Slip-on flange'],['FLANGE:SW','Socket-weld flange']])kind.append(new Option(t,v));
 kind.setAttribute('aria-label','End fitting type');record.setAttribute('aria-label','End fitting catalogue record');
 length.type='number';length.min='0';length.step='0.1';length.style.width='6em';length.placeholder='length mm';length.title='Fitting length along the pipe, mm';length.setAttribute('aria-label','End fitting length mm');
 const route=()=>engine.getState().model.routes.find(r=>r.id===row.routeId);
 const segment=()=>{const r=route();return r?.segments.find(s=>s.from===row.entityId||s.to===row.entityId);};
 let candidates=[],epoch=0;
 const picked=()=>candidates.find(r=>r.id===record.value)||null;
 const options=rows=>record.replaceChildren(new Option(rows.length?'No record (typed length)':'No catalogue record',''),...rows.map(r=>new Option(r.id,r.id)));
 options([]);
 const refill=async()=>{
  const id=++epoch,r=route(),[k,subtype]=kind.value.split(':');
  candidates=[];options([]);length.value='';note.textContent=' Loading catalogue…';
  try{
   const rows=await (library||catalogue()).loadFamily(endFittingFamily(k));if(id!==epoch)return;
   const choice=endFittingChoices(k,subtype,rows,{...r?.spec,...segment()?.properties});
   candidates=choice.candidates;options(candidates);record.value=choice.selected?.id||'';
   if(!length.value)length.value=choice.lengthMm??'';note.textContent=choice.notes.length?' '+choice.notes.join('; '):'';
  }catch(e){if(id===epoch)note.textContent=' Catalogue unavailable: '+e.message+'. Enter the length.';}
 };
 // A report can list many open ends: load the catalogue only for the row being used.
 let started=false;const start=()=>{if(!started){started=true;refill();}};
 box.addEventListener('pointerenter',start);box.addEventListener('focusin',start);
 kind.onchange=()=>{started=true;refill();};
 record.onchange=()=>{const r=picked();length.value=endFittingLength(r)??'';note.textContent=r?' '+endFittingNote(r):'';};
 place.onclick=async()=>{
  const s=segment(),[k,subtype]=kind.value.split(':');
  if(!s){note.textContent=' Route end no longer exists';return;}
  if(!(Number(length.value)>0)){note.textContent=' Choose a catalogue record or enter the fitting length';return;}
  place.disabled=true;
  try{
   const ok=await engine.executeAsync({type:'INSERT_PIPE_ATTACHMENT',payload:{...endFittingPayload(k,subtype,picked(),Number(length.value)),routeId:row.routeId,segmentId:s.id,nodeId:row.entityId},meta:{source:'end-fitting'}});
   const w=engine.getState().diagnostics?.networkWarnings||[];
   note.textContent=' '+(ok?(w.join('; ')||'Placed'):'Not placed');onPlaced?.(ok);
  }catch(e){note.textContent=' '+e.message;}finally{place.disabled=false;}
 };
 box.append(' ',kind,' ',record,' ',length,' mm ',place,note);return box;
}
