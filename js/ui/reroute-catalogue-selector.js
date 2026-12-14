import {createCatalogueLibrary} from '../../data/catalogue/library.js';
import {compatibleElbow} from '../../core/engineering/catalogue-route-plan.js';
import {reroutePipeDimensions} from '../../editor/physical-span-reroute.js';
const el=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
let library;
// Explicit source selection. No automatic elbow radius, wall or source row.
export function attachRerouteCatalogue(host,context,onChange){
 const area=el('div'),load=el('button','Choose physical elbows'),message=el('p'),selectors=new Map(),rows=new Map();load.type='button';area.append(load,message);host.append(area);
 let loading=false,disposed=false,retained={};
 const choose=()=>({...Object.fromEntries(Object.entries(retained).filter(([angle])=>!selectors.has(Number(angle)))),...Object.fromEntries([...selectors].flatMap(([angle,s])=>s.value&&rows.has(s.value)?[[angle,rows.get(s.value)]]:[]))});
 load.onclick=async()=>{
  if(loading||disposed)return;loading=true;message.textContent='Reading pinned fitting catalogue…';
  try{
   library??=createCatalogueLibrary();const data=await library.loadFamily('FITTING');if(disposed||!area.isConnected)return;
   const spec=reroutePipeDimensions(context.route,context.segment);
   for(const angle of [45,90]){
    const label=el('label',angle+'° elbow source '),s=el('select');s.setAttribute('aria-label','Reroute '+angle+' degree elbow source');const empty=el('option','Centerline only / no selected source');empty.value='';s.append(empty);
    for(const row of data.filter(r=>compatibleElbow(spec,r,angle))){
     rows.set(row.id,row);const option=el('option',[row.subtype,row.endType,row.schedule,row.centerToEnd+' mm takeout',row.id,library.hasConflict(row.id)?'source conflict — explicit selection':''].filter(Boolean).join(' · '));option.value=row.id;s.append(option);
    }
    const prior=retained[angle];if(prior){if(!rows.has(prior.id)){rows.set(prior.id,prior);const option=el('option','Retained explicit source '+prior.id);option.value=prior.id;s.append(option);}s.value=prior.id;}s.onchange=onChange;selectors.set(angle,s);label.append(s);area.append(label);
   }
   load.remove();message.textContent='Choose explicit source records. Unresolved corners remain centerline with warnings.';
  }catch(e){if(!disposed)message.textContent=e.message;}finally{loading=false;}
 };
 return {selected:choose,restoreIntent(value){retained=structuredClone(value||{});if(Object.keys(retained).length)message.textContent='Retained explicit elbow sources: '+Object.values(retained).map(r=>r.id).join(', ');},dispose(){disposed=true;area.remove();}};
}
