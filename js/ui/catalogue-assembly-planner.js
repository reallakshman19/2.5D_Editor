import {isButtWeld} from '../../core/engineering/valve-end.js';
import {isMatingFlange,matingCatalogueRows,planFlangedValveAssembly} from '../../core/engineering/catalogue-assembly-plan.js';
import {authorMissingFlangeDimensions} from '../../core/engineering/catalogue-flange-dimensions.js';
import {boltSetText} from '../../core/engineering/assembly-bolt-sets.js';
const el=(tag,text)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;return e;};
export function appendFlangedAssemblyPlanner(parent,valve,library,isCurrent,{onApply,selection}={}){
 if(valve.component!=='VALVE'||isButtWeld(valve.endType)||!valve.facing||!valve.rating||!valve.size)return;
 const replacing=!!selection?.attributes?.['ASSEMBLY-ID'];if(replacing&&selection.attributes['ASSEMBLY-KIND']==='TERMINAL_BLIND')return;
 const root=el('details');root.append(el('summary','Plan butt-weld pipe / flanged valve assembly'));
 const status=el('p','Open to load exact mating selections'),flange=el('select'),gasket=el('select'),thickness=el('input'),clock=el('input'),result=el('pre'),station=el('input'),apply=el('button',replacing?'Replace entire flanged assembly':'Insert connected assembly');
 station.type='number';station.step='any';station.setAttribute('aria-label','Assembly centre station from pipe inlet mm');station.placeholder='Station from pipe inlet (mm)';apply.type='button';
 flange.setAttribute('aria-label','Mating flange catalogue record');gasket.setAttribute('aria-label','Mating gasket catalogue record');
 thickness.type='number';thickness.step='any';thickness.min='0';thickness.setAttribute('aria-label','Installed gasket thickness mm');thickness.placeholder='Explicit installed thickness (mm)';
 clock.type='number';clock.step='any';clock.setAttribute('aria-label','Assembly flange bolt clock degrees');clock.placeholder='Optional explicit angle (degrees)';
 const flangeLength=el('input');flangeLength.type='number';flangeLength.step='any';flangeLength.min='0';flangeLength.hidden=true;flangeLength.placeholder='Installed flange length, pipe end to gasket face (mm)';flangeLength.setAttribute('aria-label','Slip-on or socket-weld flange installed length mm');
 const networkRelief=el('input');networkRelief.type='checkbox';networkRelief.setAttribute('aria-label','Allow connected network relief');if(replacing){const label=el('label','Allow connected network relief (linked faces may move with their piping) ');label.append(networkRelief);root.append(label);}
 root.append(status,el('p','Mating flange (weld-neck, slip-on or socket-weld)'),flange,flangeLength,el('p','Mating gasket'),gasket,el('p','Installed thickness per gasket'),thickness,el('p','Assembly flange bolt clock (optional; explicit designer placement)'),clock,result);if(onApply&&replacing)root.append(el('p','Replace complete selected assembly at its existing centre'),apply);else if(onApply&&selection?.type==='PIPE'&&selection.attributes?.SEGMENT_ID)root.append(el('p','Centre station on selected pipe'),station,apply);else root.append(el('p','Select an authored pipe span before opening the catalogue to insert this assembly.'));parent.append(root);
 let flanges=[],gaskets=[],loaded=false;
 const addOptions=(select,rows)=>{select.replaceChildren();const blank=el('option','Choose exact source record');blank.value='';select.append(blank);for(const r of rows){const o=el('option',[r.subtype,r.id,r.dataStatus].filter(Boolean).join(' · '));o.value=r.id;select.append(o);}};
 function chosen(){return {networkRelief:replacing&&networkRelief.checked,valve,flange:flanges.find(r=>r.id===flange.value),gasket:gaskets.find(r=>r.id===gasket.value),installedGasketMm:thickness.value.trim()?Number(thickness.value):null,...(!flangeLength.hidden&&flangeLength.value.trim()?{flangeDimensions:{length:Number(flangeLength.value)}}:{}),...(clock.value.trim()&&Number.isFinite(clock.valueAsNumber)?{boltClockDeg:clock.valueAsNumber}:{})};}
 const planned=c=>planFlangedValveAssembly(c.valve,c.flange&&c.flangeDimensions?authorMissingFlangeDimensions(c.flange,c.flangeDimensions).row:c.flange,c.gasket,c.installedGasketMm);
 function update(){
  const picked=flanges.find(r=>r.id===flange.value);flangeLength.hidden=!picked||picked.subtype==='WN';
  const c=chosen(),p=planned(c);
  result.textContent=[...p.parts.map(v=>v.role+': '+v.lengthMm+' mm — '+v.recordId),...p.boltSets.map(boltSetText),p.totalLengthMm===null?'Assembly length unresolved':'Proposed installed axial length: '+p.totalLengthMm+' mm',p.proposedBoltPositions===null?'Bolting positions unresolved':'Mating flange bolt positions: '+p.proposedBoltPositions+' (provisional, valve pattern not established)',...p.warnings,p.advisory,...(Number.isFinite(c.boltClockDeg)?[]:['Bolt clock not specified; flange bolt geometry remains schematic.']),'Physical insertion uses the selected host; missing geometry is advisory and ordinary insertion remains available.'].join('\n');
 }
 flange.onchange=()=>{flangeLength.value='';update();};flangeLength.oninput=gasket.onchange=thickness.oninput=clock.oninput=update;
 apply.onclick=async()=>{try{if(!replacing&&!station.value.trim())throw Error('Enter centre station in mm');const c=chosen(),p=planned(c);if(!p.compatibleSelection){status.textContent=p.warnings.join('; ');return;}status.textContent='Inserting through engineering transaction…';const applied=await onApply?.(c,Number(station.value),selection);if(isCurrent())status.textContent=applied?'Assembly inserted':'Host unchanged; review engineering warnings';}catch(e){if(isCurrent())status.textContent=e.message;}};
 root.ontoggle=async()=>{if(!root.open||loaded)return;loaded=true;status.textContent='Loading source families…';try{
  const [fs,gs]=await Promise.all([library.loadFamily('FLANGE'),library.loadFamily('GASKET')]);if(!isCurrent())return;
  flanges=matingCatalogueRows(valve,fs,'FLANGE').filter(isMatingFlange);gaskets=matingCatalogueRows(valve,gs,'GASKET');addOptions(flange,flanges);addOptions(gasket,gaskets);status.textContent=flanges.length+' exact flange choices; '+gaskets.length+' exact gasket choices. Unknown dimensions are not inferred.';update();
 }catch(e){loaded=false;if(isCurrent())status.textContent=e.message;}};
}
