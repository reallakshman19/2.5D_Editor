// The catalogue of General 3D, also opened from the member tool: every section with its shape,
// sizes and weight, from the same table that the solids and the weights are made from.
import {steelFamilies,steelSection,steelSections} from '../../data/catalogue/steel-catalogue.js';
import {outlineProperties,steelOutline} from '../../core/engineering/steel-section-outline.js';
import {ownWorkspaceDialog} from '../ui/workspace-overlay-lifecycle.js';
import {el,FAMILY_LABELS} from '../ui/steel-fields.js';
const NS='http://www.w3.org/2000/svg',ring=p=>'M'+p.map(([x,y])=>x.toFixed(2)+' '+(-y).toFixed(2)).join('L')+'Z';
export function sectionPicture(section){
 const o=steelOutline(section,{arcSteps:4}),[x0,y0,x1,y1]=outlineProperties(o).bounds,side=Math.max(x1-x0,y1-y0)*1.12,svg=document.createElementNS(NS,'svg'),path=document.createElementNS(NS,'path');
 svg.setAttribute('viewBox',[(x0+x1-side)/2,-(y0+y1+side)/2,side,side].join(' '));svg.setAttribute('aria-hidden','true');path.setAttribute('d',[o.outer,...o.holes].map(ring).join(''));path.setAttribute('fill-rule','evenodd');svg.append(path);return svg;
}
export function openSectionCatalogue({selected=null,use,assign=null,trays=false}){
 const d=el('dialog'),head=el('header'),search=el('input'),families=el('nav'),list=el('div'),foot=el('footer'),picked=el('p'),draw=el('button',trays?'Draw with this size':'Draw with this section'),close=el('button','Close');let family=steelSection(selected)?.family||steelFamilies({trays})[0],at=steelSection(selected)?.id||null;
 d.className='section-catalogue';d.setAttribute('aria-label',trays?'Cable tray sizes':'Section catalogue');search.type='search';search.placeholder=trays?'Search all sizes, for example 300':'Search all sections, for example 203';search.setAttribute('aria-label','Search sections');list.setAttribute('role','listbox');list.setAttribute('aria-label','Sections');
 head.append(el('h3',trays?'Cable tray sizes':'Sections'),search);draw.type=close.type='button';draw.className='edit-apply';foot.append(picked,close);
 const done=()=>{if(d.open)d.close();};close.onclick=done;draw.onclick=()=>{done();use(at);};d.onclose=()=>d.remove();
 if(assign){const b=el('button','Use for '+assign.label);b.type='button';b.onclick=()=>{done();void assign.run(at);};foot.append(b);d.assign=b;}foot.append(draw);
 const mark=()=>{const s=steelSection(at);for(const b of list.children)b.setAttribute?.('aria-selected',String(b.dataset.section===at));picked.textContent=s?s.id+' · depth '+s.D+' mm'+(s.B&&s.shape!=='TUBE'?' · width '+s.B+' mm':'')+' · '+s.massKgM+' kg/m':'Choose a section';draw.disabled=!s;if(d.assign)d.assign.disabled=!s;};
 function show(){
  const words=search.value.trim().toUpperCase().split(/[\s×x]+/i).filter(Boolean),rows=steelSections({trays}).filter(s=>words.length?words.every(w=>s.id.toUpperCase().includes(w)):s.family===family);
  for(const b of families.children)b.setAttribute('aria-pressed',String(!words.length&&b.dataset.family===family));
  list.replaceChildren(...rows.map(s=>{const b=el('button'),name=el('span',s.id),weight=el('small',s.massKgM+' kg/m');b.type='button';b.dataset.section=s.id;b.setAttribute('role','option');b.append(sectionPicture(s),name,weight);b.onclick=()=>{at=s.id;mark();};b.ondblclick=()=>{at=s.id;draw.click();};return b;}));
  if(!rows.length)list.append(el('p','No section with that name'));mark();
 }
 families.append(...steelFamilies({trays}).map(f=>{const b=el('button',FAMILY_LABELS[f]||f);b.type='button';b.dataset.family=f;b.onclick=()=>{family=f;search.value='';show();};return b;}));
 search.oninput=show;d.append(head,families,list,foot);document.body.append(d);ownWorkspaceDialog(d,done);show();d.showModal();list.querySelector('[aria-selected=true]')?.scrollIntoView({block:'nearest'});
}
