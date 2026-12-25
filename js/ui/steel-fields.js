// Form controls shared by the 2D conversion panel and the Smart 2D steel panel.
import {steelFamilies,steelSection,steelSections} from '../../data/catalogue/steel-catalogue.js';
import {STEEL_INSERTION_POINTS} from '../../core/engineering/steel-section-outline.js';
import {DEFAULT_INSERTION_POINT} from '../../core/engineering/steel-member.js';
export const el=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
export const FAMILY_LABELS={UC:'UC · universal column',UB:'UB · universal beam',PFC:'PFC · parallel flange channel',EA:'EA · equal angle',SHS:'SHS · square hollow',RHS:'RHS · rectangular hollow',CHS:'CHS · circular hollow',HEA:'HEA · European wide flange',UPN:'UPN · European channel',TRAY:'Cable tray · generic sizes'};
const pointLabel=id=>id===DEFAULT_INSERTION_POINT?'Centre of area':id.split('-').map(w=>w[0]+w.slice(1).toLowerCase()).join(' ');
export const INSERTION_CHOICES=STEEL_INSERTION_POINTS.map(id=>[id,pointLabel(id)]);
export function row(parent,label,control){const w=el('label');w.className='engineering-inspector-field';control.setAttribute('aria-label',label);w.append(el('span',label),control);parent.append(w);return control;}
export function select(parent,label,choices,value){const s=el('select');for(const [v,text] of choices){const o=el('option',text);o.value=v;s.append(o);}s.value=value??'';return row(parent,label,s);}
export function text(parent,label,value=''){const i=el('input');i.type='text';i.value=value??'';return row(parent,label,i);}
export function number(parent,label,value){const i=el('input');i.type='number';i.step='any';i.value=Number.isFinite(value)?String(value):'';return row(parent,label,i);}
export function readNumber(input){if(input.value.trim()===''||!Number.isFinite(Number(input.value)))throw Error('Enter a number for: '+input.getAttribute('aria-label'));return Number(input.value);}

/** Family first, then the exact catalogue section. Nothing is chosen until the user chooses. */
export function sectionPicker(parent,label,initial,{trays=false}={}){
 const current=steelSection(initial),families=steelFamilies({trays}),family=select(parent,label+' family',[['','Choose family'],...families.map(f=>[f,FAMILY_LABELS[f]||f])],current?.family??(families.length===1?families[0]:'')),section=select(parent,label,[]),detail=el('small');parent.append(detail);
 const show=()=>{const s=steelSection(section.value);detail.textContent=s?'Depth '+s.D+' mm'+(s.B&&s.shape!=='TUBE'?' · width '+s.B+' mm':'')+' · '+s.massKgM+' kg/m':'';};
 const fill=value=>{section.replaceChildren(...[['',trays?'Choose size':'Choose section'],...steelSections({trays}).filter(s=>s.family===family.value).map(s=>[s.id,s.id])].map(([v,t])=>{const o=el('option',t);o.value=v;return o;}));section.value=value??'';show();};
 family.onchange=()=>{fill('');section.dispatchEvent(new Event('change',{bubbles:true}));};section.addEventListener('change',show);family.parentNode.hidden=families.length===1;fill(current?.id);
 return {family,section,set(id){family.value=steelSection(id)?.family??(families.length===1?families[0]:'');fill(id);},read(){if(!section.value)throw Error(trays?'Choose a cable tray size':'Choose a steel section');return section.value;}};
}
