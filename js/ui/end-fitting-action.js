// WT-01 SP-09 (E-22, E-10): close or flange an open route end from its Diagnostics row.
// Cap, blind flange, or weld-neck / slip-on flange (for example at a nozzle), placed flush:
// the pipe is cut back by the fitting length. Lengths default from ASME B16.9 (cap E) and
// B16.5 class 150 (blind thickness, weld-neck length through hub) for the route size; check
// them against the project catalogue.
const el=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
const DN={15:0.5,20:0.75,25:1,40:1.5,50:2,65:2.5,80:3,100:4,150:6,200:8,250:10,300:12,350:14,400:16};
const NPS=s=>{const t=String(s??'').trim().toUpperCase();if(/^DN\s*\d+$/.test(t)||DN[t])return DN[t.replace(/^DN\s*/,'')]??null;const m=t.match(/^(?:NPS)?\s*(\d+(?:\.\d+)?)\s*(?:IN|")?$/);return m?Number(m[1]):null;};
const CAP_E={2:38,3:51,4:64,6:89,8:102,10:127,12:152};
const BLIND_150={2:19.1,3:23.9,4:23.9,6:25.4,8:28.4,10:30.2,12:31.8};
const WN_150={2:63.5,3:69.9,4:76.2,6:88.9,8:101.6,10:101.6,12:114.3};
export function defaultEndFittingLength(kind,size,rating){
 const nps=NPS(size),r=String(rating??'150').replace(/\D/g,'')||'150';
 if(kind==='CAP')return CAP_E[nps]??null;
 if(r!=='150')return null;
 return (kind==='BLIND'?BLIND_150:WN_150)[nps]??null;
}
export function endFittingControl(engine,row,onPlaced){
 const box=el('span'),kind=el('select'),length=el('input'),place=el('button','Place'),note=el('span');
 box.className='engineering-end-fitting';box.dataset.testid='end-fitting-'+row.routeId+'-'+row.entityId;
 for(const [v,t] of [['CAP','Cap'],['BLIND','Blind flange'],['FLANGE:WN','Weld-neck flange'],['FLANGE:SO','Slip-on flange']])kind.append(new Option(t,v));
 length.type='number';length.min='0';length.step='0.1';length.style.width='6em';length.title='Fitting length along the pipe, mm';
 const route=()=>engine.getState().model.routes.find(r=>r.id===row.routeId);
 const segment=()=>{const r=route();return r?.segments.find(s=>s.from===row.entityId||s.to===row.entityId);};
 const refill=()=>{const r=route(),s=segment(),[k]=kind.value.split(':');const v=defaultEndFittingLength(k,s?.properties?.size??r?.spec?.size,r?.spec?.rating??r?.spec?.class);length.value=v??'';length.placeholder=v?'':'length mm';};
 kind.onchange=refill;refill();
 place.onclick=async()=>{
  const s=segment(),[k,subtype]=kind.value.split(':');
  if(!s){note.textContent=' Route end no longer exists';return;}
  place.disabled=true;
  try{
   const ok=await engine.executeAsync({type:'INSERT_PIPE_ATTACHMENT',payload:{routeId:row.routeId,segmentId:s.id,nodeId:row.entityId,endFitting:k,...(subtype?{subtype}:{}),length:Number(length.value)},meta:{source:'end-fitting'}});
   const w=engine.getState().diagnostics?.networkWarnings||[];
   note.textContent=' '+(ok?(w.join('; ')||'Placed'):'Not placed');onPlaced?.(ok);
  }catch(e){note.textContent=' '+e.message;}finally{place.disabled=false;}
 };
 box.append(' ',kind,' ',length,' mm ',place,note);return box;
}
