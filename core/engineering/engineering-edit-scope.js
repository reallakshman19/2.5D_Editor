import {captureNetworkTransaction} from './network-transaction.js';
import {routeModelToComponents} from '../../editor/route-engine-utils.js';
import {componentRecords,routeRecords} from './network-record-index.js';
import {routeDependencies} from './route-dependencies.js';
import {fittingRefs} from './legacy-fitting-ports.js';
const explicit=v=>typeof v==='string'&&v.trim()&&v!=='ROUTE-AUTHORED'?v:null;
const owner=c=>c.attributes?.ROUTE_ID||c.metadata?.source?.routeId||null;
const identity=(c,key)=>explicit(c.attributes?.[key]);
function groupIdentity(c,keys){const values=[...new Set(keys.map(k=>identity(c,k)).filter(Boolean))];if(values.length>1)throw Error('Conflicting authored group designations');return values[0]??null;}
const sourceLine=c=>identity(c,'PIPELINE-REFERENCE');
const spool=c=>groupIdentity(c,['SPOOL-REFERENCE','SPOOL-ID']);
const assembly=c=>groupIdentity(c,['ASSEMBLY-ID']);
function unique(rows,id){const selected=rows.filter(c=>c.id===id);if(selected.length!==1)throw Error('Selected source occurrence is missing or ambiguous');return selected[0];}
const points=c=>['ep1','ep2','cp','bp','origin','center','supportCoord'].map(k=>c.geometry?.[k]).filter(p=>p&&['x','y','z'].every(k=>Number.isFinite(p[k])));
function summarize(scope,rows,model){
 const seen=new Set();for(const c of rows){if(seen.has(c.id))throw Error('Ambiguous scope occurrence identity: '+c.id);seen.add(c.id);}
 const routes=new Set(),nodes=new Map(),members=[],index=routeRecords(model.routes);let pipeLengthMm=0,unknownPipeLength=0;
 for(const c of rows){const rid=owner(c);if(rid)routes.add(rid);for(const ref of fittingRefs(c))routes.add(ref.routeId);
  const route=index.get(rid),dep=route&&routeDependencies(route),segment=route?.segments[dep?.segments.get(c.attributes?.SEGMENT_ID)],attachment=route?.engineering?.[dep?.attachments.get(c.attributes?.ENGINEERING_ATTACHMENT_ID)],ids=new Set([segment?.from,segment?.to,...Object.values(attachment?.ports||{})].filter(Boolean));
  if(route){if(!nodes.has(rid))nodes.set(rid,new Set());for(const id of ids)nodes.get(rid).add(id);}
  const a=c.geometry?.ep1,b=c.geometry?.ep2;if(c.type==='PIPE'){if(points({geometry:{ep1:a,ep2:b}}).length===2)pipeLengthMm+=Math.hypot(b.x-a.x,b.y-a.y,b.z-a.z);else unknownPipeLength++;}
  members.push({id:c.id,type:c.type,routeId:rid,sourceLine:sourceLine(c),points:points(c).map(p=>({x:p.x,y:p.y,z:p.z}))});
 }
 const allPoints=members.flatMap(c=>c.points),bounds=allPoints.length?Object.fromEntries(['x','y','z'].map(k=>{let min=Infinity,max=-Infinity;for(const p of allPoints){min=Math.min(min,p[k]);max=Math.max(max,p[k]);}return [k,{min,max}];})):null;
 const broad=['route','network','line'].includes(scope),protectedNodes=model.routes.filter(r=>routes.has(r.id)).flatMap(r=>r.nodes.filter(n=>(n.fixed||n.locked)&&(broad||nodes.get(r.id)?.has(n.id))).map(n=>({routeId:r.id,nodeId:n.id})));
 return {scope,routeIds:[...routes],componentIds:[...seen],components:members,protectedNodes,unresolvedComponents:rows.filter(c=>!points(c).length||c.metadata?.warnings?.length).map(c=>c.id),bounds,pipeLengthMm,unknownPipeLength};
}
// Authoritative occurrence/route/group identities, never inferred from proximity.
// Spool references are scoped to an explicit source line; assembly IDs to the
// owning route when present. Missing or conflicting group keys remain unknown.
export function engineeringOccurrenceScope(model,componentId,scope){
 const all=routeModelToComponents(model.routes||[],model.components||[],model.guides||[]),selected=unique(all,componentId),rid=owner(selected),route=model.routes.find(r=>r.id===rid);let rows;
 if(scope==='occurrence')rows=[selected];
 else if(scope==='span'){if(selected.type!=='PIPE'||!route?.segments.some(s=>s.id===selected.attributes?.SEGMENT_ID))throw Error('Choose an authored pipe span');rows=[selected];}
 else if(scope==='route'){if(!route)throw Error('Selected occurrence has no authored route');const inline=componentRecords(model.components).owned.collect(new Set([rid]));rows=routeModelToComponents([route],inline);}
 else if(scope==='network'){if(!route)throw Error('Selected occurrence has no authored route');const capture=captureNetworkTransaction({model},{type:'translate',routeId:rid});rows=routeModelToComponents(capture.originals,capture.components);}
 else if(scope==='line'){const line=sourceLine(selected);if(!line)throw Error('Source occurrence has no explicit line designation');rows=all.filter(c=>sourceLine(c)===line);}
 else if(scope==='spool'){const line=sourceLine(selected),key=spool(selected);if(!line||!key)throw Error('Source occurrence has no explicit line and spool designation');rows=all.filter(c=>sourceLine(c)===line&&spool(c)===key);}
 else if(scope==='assembly'){const key=assembly(selected);if(!key)throw Error('Source occurrence has no explicit assembly designation');rows=all.filter(c=>owner(c)===rid&&assembly(c)===key);}
 else throw Error('Choose an explicit engineering scope');
 return summarize(scope,rows,model);
}
export function engineeringEditScope(model,routeId,segmentId,scope){
 const route=model.routes.find(r=>r.id===routeId);if(!route?.segments.some(s=>s.id===segmentId))throw Error('Source pipe span no longer exists');
 return engineeringOccurrenceScope(model,`route:${routeId}:seg:${segmentId}`,scope);
}
