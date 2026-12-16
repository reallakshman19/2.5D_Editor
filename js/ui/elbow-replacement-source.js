import {adoptElbowMatingOd,canAdoptElbowMatingOd} from '../../core/engineering/elbow-mating-od.js';
// The designer must select an actual pinned pipe row; do not infer a match
// from the existing display OD or silently overwrite the fitting source.
export function appendElbowReplacementSource(host,row,library,current,onChange){
 if(row.component!=='ELBOW')return x=>x;
 const label=document.createElement('label'),select=document.createElement('select'),note=document.createElement('p'),blank=document.createElement('option');
 blank.value='';blank.textContent='Retain original elbow OD';select.append(blank);select.setAttribute('aria-label','Elbow mating pipe source');label.append('Explicit matching pipe OD ',select);host.append(label,note);
 let choices=new Map();note.textContent='Loading matching pipe records…';
 library.loadFamily('PIPE').then(rows=>{if(!current())return;choices=new Map(rows.filter(p=>canAdoptElbowMatingOd(p,row)).map(p=>[p.id,p]));for(const p of choices.values()){const option=document.createElement('option');option.value=p.id;option.textContent=p.id+' · OD '+p.odMm+' mm';select.append(option);}note.textContent=choices.size?'Original fitting OD and provenance retained; this is a designer-selected mating geometry, not a manufacturing certification.':'No compatible pinned pipe source available; original elbow OD retained.';},e=>{if(current())note.textContent='Matching pipe source unavailable: '+e.message;});
 select.onchange=onChange;return chosen=>select.value&&choices.has(select.value)?adoptElbowMatingOd(choices.get(select.value),chosen):chosen;
}
