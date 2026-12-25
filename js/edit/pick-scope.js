// What belongs together: the whole line of a part, all steel like it, and the words for a selection.
import {linesInScope} from '../../core/engineering/part-change-plan.js';
import {steelKind} from '../../core/engineering/steel-change-plan.js';
import {recordOf} from '../../core/engineering/steel-member-edit.js';
import {isSteelRoute} from '../../core/engineering/steel-member-edit.js';
import {isRoomPart} from '../../core/engineering/shape-solid.js';
import {isVisualRouteCorner} from '../../core/engineering/visual-route-corner.js';
import {routeRecords} from '../../core/engineering/network-record-index.js';
import {fittingRefs} from '../../core/engineering/legacy-fitting-ports.js';
import {kindName,routeName} from '../../core/engineering/part-names.js';
const routeIdOf=c=>c.attributes?.ROUTE_ID||c.metadata?.source?.routeId||fittingRefs(c)[0]?.routeId||null;
const ends=r=>({route:r,a:r.nodes[0],b:r.nodes.at(-1)});
/** The record of the model behind a part of the view: a pipe or fitting of a line, or a fitting beside it. */
export const partRefs=(model,components)=>[...partIndex(model,components).values()];
/** The same for many parts: the id in the view and its record. */
export function partIndex(model,components){
 const routes=routeRecords(model.routes),beside=new Set((model.components||[]).map(c=>c.id)),out=new Map();
 for(const c of components){
  if(isVisualRouteCorner(c)||c.type==='GUIDE'||isRoomPart(c))continue;const r=routes.get(routeIdOf(c)),seg=c.attributes?.SEGMENT_ID,own=c.attributes?.ENGINEERING_ATTACHMENT_ID||c.id;
  if(r?.engineering?.some(e=>e.id===own))out.set(c.id,{routeId:r.id,id:own});else if(r&&r.segments.some(s=>s.id===seg)&&!beside.has(c.id))out.set(c.id,{routeId:r.id,id:seg});else if(beside.has(c.id))out.set(c.id,{id:c.id});
 }
 return out;
}
/** The whole line of a pipe, fitting or support; for steel all members of the same kind and section. */
export function wholeScope(model,components,part){
 const routes=routeRecords(model.routes),r=routes.get(routeIdOf(part));
 if(r&&isSteelRoute(r)){
  const like=x=>steelKind(ends(x))+'\n'+recordOf(x).sectionId,want=like(r),ids=new Set(model.routes.filter(x=>isSteelRoute(x)&&like(x)===want).map(x=>x.id));
  return components.filter(c=>c.type==='STEEL-MEMBER'&&ids.has(routeIdOf(c))).map(c=>c.id);
 }
 if(!r)return [part.id];const ids=new Set(linesInScope(model,[{routeId:r.id,id:part.id}],'LINE').map(x=>x.id));
 return components.filter(c=>c.type!=='GUIDE'&&ids.has(routeIdOf(c))).map(c=>c.id);
}
/** Every part of the same type, subtype and size: all DN 150 gate valves, all UB 254 beams. */
export function alikeScope(model,components,part){
 if(part.type==='STEEL-MEMBER')return wholeScope(model,components,part);const of=c=>[c.type,c.attributes?.SUBTYPE||'',c.attributes?.SIZE||c.geometry?.bore||''].join('|'),want=of(part);return components.filter(c=>of(c)===want).map(c=>c.id);
}
const PLURAL={Brace:'braces','Swing check valve':'swing check valves'},many=(n,w)=>n+' '+(n===1?w.toLowerCase():PLURAL[w]||w.toLowerCase()+'s');
/** "24 parts of L-101: 10 pipes, 6 elbows, 2 gate valves": a valve counts together with its flanges and gaskets. */
export function pickText(model,components){
 const routes=routeRecords(model.routes),kinds=new Map(),lines=new Set(),sets=new Set();let n=0;
 const valves=new Map();for(const c of components){const set=c.metadata?.source?.assemblyId;if(set&&c.type==='VALVE')valves.set(set,c);}
 for(const c of components){
  const r=routes.get(routeIdOf(c)),set=c.metadata?.source?.assemblyId;if(isVisualRouteCorner(c))continue;if(set){if(sets.has(set))continue;sets.add(set);}
  const lead=valves.get(set)||c,kind=r&&isSteelRoute(r)?steelKind(ends(r)):c.type==='PIPE'?'Pipe':c.type==='GUIDE'?'Guide':kindName(lead.type,{subtype:['VALVE','OLET','REDUCER'].includes(lead.type)?lead.attributes?.SUBTYPE:''});
  kinds.set(kind,(kinds.get(kind)||0)+1);n++;lines.add(r&&!isSteelRoute(r)?routeName(r):null);
 }
 if(!n)return '';const list=[...kinds].sort((a,b)=>b[1]-a[1]).map(([k,c])=>many(c,k)),of=lines.size===1&&![...lines].includes(null)?' of '+[...lines][0]:'';
 return n===1?list[0]+of+' picked':(kinds.size===1?list[0]+of+' picked':n+' parts'+of+': '+list.join(', '));
}
