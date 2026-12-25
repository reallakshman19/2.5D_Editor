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

// ---- Names on the screen: "L-101 pipe 3", "HV-07", "L-101 elbow 2". Internal IDs are never shown. ----
const VALVES={GATE:'Gate valve',BALL:'Ball valve',GLOBE:'Globe valve',CONTROL:'Control valve',SWING_CHECK:'Swing check valve',WAFER_CHECK:'Wafer check valve',PRESSURE_SAFETY:'Safety valve',BUTTERFLY_LUG:'Lug butterfly valve',BUTTERFLY_WAFER:'Wafer butterfly valve'};
const FLANGES={WN:'Weld neck flange',SO:'Slip-on flange',SW:'Socket weld flange',BLIND:'Blind flange'};
const internal=id=>/[0-9a-f]{8}-[0-9a-f]{4}|^(route|seg|segment|node|engineering|attachment|inline|steel)[-:]|\d{10,}|.{33,}/i.test(id);
/** What people call this kind of part. */
export function kindName(type,payload={}){
 const sub=text(payload.subtype).toUpperCase();
 if(type==='VALVE')return VALVES[sub]||(sub?words(sub)+' valve':'Valve');
 if(type==='FLANGE')return FLANGES[sub]||'Flange';
 if(type==='REDUCER')return /ECC/.test(sub)?'Eccentric reducer':'Reducer';
 if(type==='OLET')return words(sub||'olet');
 return words(type==='LINE_BLANK'?'line blank':type);
}
const lineOf=route=>{const s=route?.spec||{},line=text(s.pipeline||s.pipelineRef);return line&&line!=='ROUTE-AUTHORED'?line:text(route?.name)||(route&&!internal(route.id)?text(route.id):'Line without a number');};
export const routeName=lineOf;
const tagOf=e=>{const p=e?.payload||e?.metadata?.source||{},a=e?.attributes||{},tag=text(p.tag||p.TAG||p.name||p.custom?.['COMPONENT-NAME']||a['COMPONENT-NAME']||a.TAG||a['SUPPORT-NAME']);if(tag&&!internal(tag))return tag;const id=text(p.assemblyId||e?.id);return id&&!internal(id)?id:'';};
const numbered=new WeakMap();
function numbers(route){
 let map=numbered.get(route);if(map)return map;map=new Map();const count={},next=kind=>count[kind]=(count[kind]||0)+1,seen=new Set();
 for(const s of route.segments||[])map.set(s.id,(!s.kind||s.kind==='PIPE'?'pipe ':words(s.kind).toLowerCase()+' ')+next(s.kind||'PIPE'));
 for(const e of route.engineering||[]){const set=e.payload?.assemblyId;if(set&&seen.has(set)){map.set(e.id,map.get(set));continue;}const lead=set?(route.engineering.find(x=>x.payload?.assemblyId===set&&x.type==='VALVE')||e):e,kind=kindName(lead.type,lead.payload).toLowerCase(),name=kind+' '+next(kind);map.set(e.id,name);if(set){seen.add(set);map.set(set,name);}}
 numbered.set(route,map);return map;
}
/** The name of a pipe, fitting or support of a line, or of a fitting beside it. */
export function partName(route,id,component=null){
 if(component)return tagOf(component)||[route?lineOf(route):'',kindName(component.type,{subtype:component.attributes?.SUBTYPE}).toLowerCase()].filter(Boolean).join(' ');
 if(!route)return 'A deleted part';const e=(route.engineering||[]).find(x=>x.id===id||x.payload?.assemblyId===id),tag=e&&tagOf(e);
 return tag||[lineOf(route),numbers(route).get(id)].filter(Boolean).join(' ');
}
/** Names in place of the IDs in a message of the engine. */
export function readableMessage(message,routes=[],components=[]){
 let out=String(message??'');const byId=new Map(routes.map(r=>[r.id,r]));
 for(const r of routes){if(!out.includes(r.id))continue;
  for(const x of [...(r.segments||[]),...(r.engineering||[])]){if(!out.includes(x.id))continue;const name=partName(r,x.id);out=out.split(r.id+'/'+x.id).join(name);if(internal(x.id))out=out.split(x.id).join(name);}
  if(internal(r.id))out=out.split(r.id).join(lineOf(r));}
 for(const c of components)if(internal(c.id)&&out.includes(c.id))out=out.split(c.id).join(partName(byId.get(c.attributes?.ROUTE_ID),c.id,c));
 return out;
}
