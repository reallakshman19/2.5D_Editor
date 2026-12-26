import {icon} from './icons.js';
import {COMMON_PALETTE} from './shared-palette-intents.js';
import {commandOf,shortName} from '../commands/list.js';
// The left rail. Which tools it shows, and in which order, comes from the workspace, for each mode
// (core/workspaces/). The buttons are in index.html and keep their ids; here they are only
// arranged, so nothing is bound twice.
const NAMES={select:['select','Select'],line:['line','Line'],polyline:['poly','Polyline'],rectangle:['rect','Rectangle'],polygon:['polygon','Polygon'],spline:['spline','Spline'],circle:['circle','Circle'],arc:['arc','Arc'],ellipse:['ellipse','Ellipse'],
 valve:['valve','Valve'],flange:['flange','Flange'],tee:['tee','Tee'],reducer:['pipe','Reducer'],olet:['tee','OLET'],support:['support','Support'],block:['block','Block'],
 move:['move','Move'],copy:['copy','Copy'],array:['array','Array'],stretch:['stretch','Stretch'],rotate:['rotate','Rotate'],scale:['scale','Scale'],mirror:['mirror','Mirror'],break:['cut','Break'],join:['join','Join'],explode:['explode','Explode'],matchprop:['swatch','Match'],trim:['trim','Trim'],extend:['extend','Extend'],offset:['offset','Offset'],fillet:['fillet','Fillet'],chamfer:['chamfer','Chamfer'],delete:['trash','Delete'],
 'dim-linear':['dim','Linear'],'dim-aligned':['aligned','Aligned'],'dim-radius':['radius','Radius'],mtext:['text','Text'],leader:['leader','Leader'],hatch:['hatch','Hatch'],dist:['measure','Distance'],area:['area','Area'],
 'auto-bend':['fillet','Auto bend'],'auto-tee':['tee','Auto tee'],ocr:['ocr','OCR'],profile:['steel','Steel'],equipment:['equip','Equipment'],catalogue:['catalogue','Catalogue'],
 wall:['wall','Wall'],slab:['slab','Slab'],opening:['opening','Opening'],extrude:['extrude','Extrude'],object:['object','Object'],material:['material','Material'],tray:['tray','Cable tray']};
const EXTRA={select:'hifi-tool-select',profile:'hifi-tool-profile',equipment:'hifi-btn-equipment-3d',catalogue:'hifi-btn-masterdb',...Object.fromEntries(['wall','slab','opening','extrude','object','material','tray'].map(id=>[id,'hifi-tool-'+id]))};
const elementId=new Map([...COMMON_PALETTE.map(d=>[d.id,d.elementId]),...Object.entries(EXTRA)]);
export function createToolRail(host){
 const buttons=new Map([...elementId].map(([id,el])=>[id,document.getElementById(el)]).filter(([,el])=>el));let shown=null,groups=[];const tips=new Map([...buttons].map(([id,b])=>[id,b.title.replace(/\s*\([^)]*\)$/,'')]));
 const label=(b,[image,name])=>{b.innerHTML=icon(image,20)+'<span></span>';b.lastChild.textContent=name;};
 // The tip ends with the short name that starts the same tool from the keyboard.
 const place=(id,names,mode)=>{const b=buttons.get(id),short=shortName(commandOf('tool:'+id,mode)||commandOf('button:'+b.id,mode));label(b,names[id]||NAMES[id]);b.setAttribute('aria-label',(names[id]||NAMES[id])[1]);if(id!=='select')b.title=(names[id]?.[1]||tips.get(id)||NAMES[id][1])+(short?' ('+short+')':'');return b;};
 function show(tools,mode){
  if(tools===shown)return;shown=tools;const {items,names}=tools;host.querySelectorAll('[popover]').forEach(p=>p.matches(':popover-open')&&p.hidePopover());host.replaceChildren();groups=[];
  for(const item of items){
   if(item==='-'){host.append(document.createElement('hr'));continue;}
   if(typeof item==='string'){if(buttons.has(item))host.append(place(item,names,mode));continue;}
   const menu=document.createElement('div'),open=document.createElement('button'),id='hifi-rail-'+item.name.toLowerCase().replaceAll(' ','-');
   open.type='button';open.className='hifi-palette-btn hifi-rail-group';open.setAttribute('popovertarget',id);open.setAttribute('aria-haspopup','menu');label(open,[item.image,item.name]);
   menu.id=id;menu.popover='auto';menu.className='hifi-menu hifi-rail-side hifi-rail-menu';menu.append(...item.items.map(i=>place(i,names,mode)));
   if(item.more){const h=document.createElement('p');h.textContent=item.more[0];menu.append(h,...item.more[1].map(i=>place(i,names,mode)));}
   host.append(open,menu);groups.push({open,menu});
  }
  // All other tools stay in the page, out of sight.
  const rest=document.createElement('div');rest.hidden=true;rest.append(...[...buttons.values()].filter(b=>!host.contains(b)));host.append(rest);
  sync();
 }
 // A group lights up while one of its tools is running; Select lights up while none is.
 function sync(){const busy=[...buttons].some(([id,b])=>id!=='select'&&b.dataset.hifiTool&&b.classList.contains('active'));buttons.get('select')?.classList.toggle('active',!busy);for(const {open,menu} of groups)open.classList.toggle('active',Boolean(menu.querySelector('.active')));}
 return {show,sync};
}
