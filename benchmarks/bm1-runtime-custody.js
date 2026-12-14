import {fittingRefs} from '../core/engineering/legacy-fitting-ports.js';
// Benchmark identity is a source marker, not a reserved user route name.
const provenance=c=>c?.attributes?.PROVENANCE||c?.payload?.provenance||c?.metadata?.source?.provenance||'';
const bm1Source=c=>/^BM1(?:-|$)/i.test(String(provenance(c)));
const refs=c=>[...new Set([...fittingRefs(c).map(x=>x.routeId),c.routeId,c.attributes?.ROUTE_ID,c.attributes?.ROUTE,c.attributes?.BRANCH_ROUTE_ID,c.metadata?.source?.routeId,c.metadata?.source?.branchRouteId,c.metadata?.advisoryHostRouteId].filter(Boolean))];
export function planBm1Removal(model,definitions,fixtureId){
 const byId=new Map(definitions.map(d=>[d.id,d])),selected=new Set(),warnings=new Set();
 const routes=model.routes||[],components=model.components||[],connections=model.connections||[];
 for(const route of routes){const def=byId.get(route.id);if(!def)continue;
  if(route.spec?.source!==fixtureId||route.spec?.sourceSpecId!==def.role){warnings.add('Retained '+route.id+' because benchmark source ownership is not established');continue;}
  if((route.engineering||[]).some(e=>!bm1Source(e))){warnings.add('Retained '+route.id+' because it has non-benchmark authored attachments');continue;}
  selected.add(route.id);
 }
 // Preserve external and retained benchmark owners across explicit links.
 // Iterate the small benchmark route set to handle dependencies transitively.
 let changed=true;const retain=(ids,message)=>{for(const id of ids)if(selected.delete(id)){warnings.add(message+'; retained '+id);changed=true;}};
 while(changed){changed=false;
  for(const link of connections){const ids=[link.a?.routeId,link.b?.routeId].filter(Boolean);if(ids.some(id=>selected.has(id))&&ids.some(id=>!selected.has(id)))retain(ids,'Connection '+link.id+' reaches another owner');}
  for(const c of components){const ids=refs(c);if(ids.some(id=>selected.has(id))&&(!bm1Source(c)||ids.some(id=>!selected.has(id))))retain(ids,'Component '+c.id+' is not wholly benchmark-owned');}
 }
 return {routeIds:[...selected],componentIds:components.filter(c=>{const ids=refs(c);return bm1Source(c)&&ids.length>0&&ids.every(id=>selected.has(id));}).map(c=>c.id),warnings:[...warnings]};
}
