// The named materials as swatches: a click gives the material to everything selected.
import {createCommand,CommandTypes} from '../../editor/command-types.js';
import {NAMED_MATERIALS} from '../../core/engineering/named-materials.js';
import {isPlaced} from '../../core/engineering/placed-object.js';
import {isSolidRecord} from '../../core/engineering/solid-edit.js';
import {el} from '../ui/steel-fields.js';
import {toolPanel} from './tool-panel.js';
export function openMaterialPanel({host,getEngine,selection,status}){
 const engine=getEngine(),parts=()=>{const ids=new Set(selection());return engine.getState().model.components.filter(c=>ids.has(c.id)&&isSolidRecord(c));};
 const done=()=>{off?.();window.removeEventListener('keydown',keys,true);for(const e of ['pointerup','keyup'])window.removeEventListener(e,look,true);root.remove();},keys=e=>{if(e.key==='Escape'&&root.isConnected){e.stopPropagation();e.preventDefault();done();}};
 const {root,form,hint,problem}=toolPanel(host,'Material',{close:done}),off=engine.subscribe?.(()=>show()),list=el('div'),own=el('button','Own materials of the file');window.addEventListener('keydown',keys,true);
 list.className='edit-swatches';list.setAttribute('role','listbox');list.setAttribute('aria-label','Materials');own.type='button';own.className='edit-plain';own.onclick=()=>void give('');form.append(list,own);
 list.append(...NAMED_MATERIALS.map(m=>{const b=el('button'),dot=el('i');b.type='button';b.setAttribute('role','option');b.dataset.material=m.name;dot.style.background=m.color;dot.style.opacity=Math.max(.5,m.opacity);if(m.metalness>.5)dot.className='is-metal';b.append(dot,el('span',m.name));b.onclick=()=>void give(m.name);return b;}));
 let was='';
 function show(){const p=parts(),now=[...new Set(p.map(c=>c.attributes?.MATERIAL||''))];was=selection().join('|');hint.textContent=!p.length?'Select walls, slabs or objects in the model.':p.length===1?p[0].label+(now[0]?' has '+now[0]+'.':'. Choose its material.'):p.length+' parts selected.';for(const b of list.children){b.setAttribute('aria-selected',String(now.length===1&&b.dataset.material===now[0]));b.disabled=!p.length;}own.hidden=!p.some(c=>isPlaced(c)&&c.attributes?.MATERIAL);}
 async function give(material){const p=parts();problem.textContent='';if(!p.length)return;try{if(await engine.executeAsync(createCommand(CommandTypes.EDIT_SOLIDS,{operation:'set',ids:p.map(c=>c.id),values:{material}},{source:'material'}),{isCurrent:()=>getEngine()===engine}))status((material||'Own materials')+' given to '+(p.length===1?p[0].label:p.length+' parts')+' · Ctrl+Z undoes it','ok');}catch(e){problem.textContent=e.message;}}
 // Another part selected by a click or a key: the panel goes on with that one.
 const look=()=>setTimeout(()=>{if(root.isConnected&&selection().join('|')!==was)show();},60);for(const e of ['pointerup','keyup'])window.addEventListener(e,look,true);show();return done;
}
