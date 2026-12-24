// Name and group of a part for people: used by the GLB and the RVM export, so both files read the same.
import {isTray,steelSection} from '../../data/catalogue/steel-catalogue.js';
const text=v=>String(v??'').trim();
const words=type=>{const s=text(type).replace(/[-_]+/g,' ').toLowerCase();return s.charAt(0).toUpperCase()+s.slice(1);};
export function exportPlace(c){
 const a=c.attributes||{},line=text(a['PIPELINE-REFERENCE']);
 if(c.type==='STEEL-MEMBER')return [isTray(steelSection(a['STEEL-SECTION']))?'Cable tray':'Steel',text(a['STEEL-SECTION'])||'No section'];
 if(/^(EQUIPMENT|EQUIPMENT-SHELL|NOZZLE)$/.test(c.type))return ['Equipment'];
 if(c.type==='SUPPORT')return ['Supports',...(line?[line]:[])];
 if(c.type==='SHAPE'||c.type==='PLACED-OBJECT'){const path=text(a.GROUP).split('/').map(text).filter(Boolean);return path.length?path:['Objects'];}
 if(c.type==='DERIVED-SOLID')return ['Solids'];
 return ['Piping',line||'No line'];
}
export function exportName(c){
 const a=c.attributes||{};
 if(c.type==='STEEL-MEMBER')return [text(a['STEEL-MARK'])||text(a.ROUTE_ID),text(a['STEEL-SECTION'])].filter(Boolean).join(' ')||'Steel member';
 if(c.type==='SHAPE'||c.type==='PLACED-OBJECT')return text(a.NAME)||text(c.label)||words(c.type);
 return [words(c.type),text(a['COMPONENT-NAME']||a.TAG||a.SUPPORT_NAME||a['SUPPORT-NAME'])||[text(a.ROUTE_ID),text(a.SEGMENT_ID||a.ENGINEERING_ATTACHMENT_ID)].filter(Boolean).join(' ')||text(c.id)].filter(Boolean).join(' ');
}
