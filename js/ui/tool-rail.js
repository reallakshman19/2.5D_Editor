import {icon} from './icons.js';
import {COMMON_PALETTE} from './shared-palette-intents.js';
// The left rail: which tools each mode shows, and in which order. The buttons themselves are
// in index.html and keep their ids; a mode only arranges them, so nothing is bound twice.
const NAMES={select:['select','Select'],line:['line','Line'],polyline:['poly','Polyline'],rectangle:['rect','Rectangle'],polygon:['polygon','Polygon'],spline:['spline','Spline'],circle:['circle','Circle'],arc:['arc','Arc'],ellipse:['ellipse','Ellipse'],
 valve:['valve','Valve'],flange:['flange','Flange'],tee:['tee','Tee'],support:['support','Support'],block:['block','Block'],
 move:['move','Move'],copy:['copy','Copy'],array:['array','Array'],stretch:['stretch','Stretch'],rotate:['rotate','Rotate'],scale:['scale','Scale'],mirror:['mirror','Mirror'],break:['cut','Break'],join:['join','Join'],explode:['explode','Explode'],matchprop:['swatch','Match'],trim:['trim','Trim'],extend:['extend','Extend'],offset:['offset','Offset'],fillet:['fillet','Fillet'],chamfer:['chamfer','Chamfer'],delete:['trash','Delete'],
 'dim-linear':['dim','Linear'],'dim-aligned':['aligned','Aligned'],'dim-radius':['radius','Radius'],mtext:['text','Text'],leader:['leader','Leader'],hatch:['hatch','Hatch'],dist:['measure','Distance'],area:['area','Area'],
 'auto-bend':['fillet','Auto bend'],'auto-tee':['tee','Auto tee'],ocr:['ocr','OCR'],equipment:['equip','Equipment'],catalogue:['catalogue','Catalogue']};
const EXTRA={select:'hifi-tool-select',equipment:'hifi-btn-equipment-3d',catalogue:'hifi-btn-masterdb'};
const group=(name,image,items,more=null)=>({name,image,items,more});
export const RAILS={
 draw:{names:{},items:['select','-','line','polyline','rectangle','circle','arc',group('Shapes','polygon',['polygon','ellipse','spline']),'-',
  group('Modify','move',['move','copy','rotate','stretch','mirror','offset','trim','extend','break','join','fillet','chamfer','scale','array','explode','matchprop','delete']),'-',
  group('Dimension','dim',['dim-linear','dim-aligned','dim-radius','leader']),'mtext','hatch',group('Insert','block',['block','valve','flange','tee','support']),group('Measure','measure',['dist','area']),group('Convert','model',['ocr','auto-bend','auto-tee'])]},
 model:{names:{line:['pipe','Pipe'],polyline:['run','Pipe run']},items:['select','-','line','polyline',group('Fitting','valve',['valve','flange','tee']),'support','equipment','catalogue','-',
  group('Modify','move',['move','copy','rotate','stretch','break','delete'],['Guides only',['mirror','offset','trim','extend','join','fillet','chamfer','scale','array','explode','matchprop']]),
  group('Guide','guide',['rectangle','circle','arc','polygon','ellipse','spline']),'-',
  group('Note','text',['mtext','leader','dim-linear','dim-aligned','dim-radius','hatch']),group('Measure','measure',['dist','area']),group('Convert','model',['auto-bend','auto-tee'])]},
};
const elementId=new Map([...COMMON_PALETTE.map(d=>[d.id,d.elementId]),...Object.entries(EXTRA)]);
export function createToolRail(host){
 const buttons=new Map([...elementId].map(([id,el])=>[id,document.getElementById(el)]).filter(([,el])=>el));let shown=null,groups=[];
 const label=(b,[image,name])=>{b.innerHTML=icon(image,20)+'<span></span>';b.lastChild.textContent=name;};
 const place=(id,names)=>{const b=buttons.get(id);label(b,names[id]||NAMES[id]);b.setAttribute('aria-label',(names[id]||NAMES[id])[1]);return b;};
 function show(mode){
  if(mode===shown)return;shown=mode;const {items,names}=RAILS[mode];host.querySelectorAll('[popover]').forEach(p=>p.matches(':popover-open')&&p.hidePopover());host.replaceChildren();groups=[];
  for(const item of items){
   if(item==='-'){host.append(document.createElement('hr'));continue;}
   if(typeof item==='string'){if(buttons.has(item))host.append(place(item,names));continue;}
   const menu=document.createElement('div'),open=document.createElement('button'),id='hifi-rail-'+item.name.toLowerCase().replaceAll(' ','-');
   open.type='button';open.className='hifi-palette-btn hifi-rail-group';open.setAttribute('popovertarget',id);open.setAttribute('aria-haspopup','menu');label(open,[item.image,item.name]);
   menu.id=id;menu.popover='auto';menu.className='hifi-menu hifi-rail-side hifi-rail-menu';menu.append(...item.items.map(i=>place(i,names)));
   if(item.more){const h=document.createElement('p');h.textContent=item.more[0];menu.append(h,...item.more[1].map(i=>place(i,names)));}
   host.append(open,menu);groups.push({open,menu});
  }
  // The tools of the other mode stay in the page, out of sight.
  const rest=document.createElement('div');rest.hidden=true;rest.append(...[...buttons.values()].filter(b=>!host.contains(b)));host.append(rest);
  sync();
 }
 // A group lights up while one of its tools is running; Select lights up while none is.
 function sync(){const busy=[...buttons].some(([id,b])=>id!=='select'&&b.dataset.hifiTool&&b.classList.contains('active'));buttons.get('select')?.classList.toggle('active',!busy);for(const {open,menu} of groups)open.classList.toggle('active',Boolean(menu.querySelector('.active')));}
 return {show,sync};
}
