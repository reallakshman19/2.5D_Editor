import {routeModelToComponents} from '../../editor/route-engine-utils.js';
// Compose the same replacement/removal semantics as the prepared engineering
// transaction, including newly inserted routes and removed component owners.
function compose(before,updates,removed){const changes=new Map(),deletions=new Set(removed||[]);for(const row of updates||[]){if(!row?.id||changes.has(row.id))throw Error('Ambiguous prepared solid source identity');changes.set(row.id,row);}const result=[];for(const row of before||[]){if(!deletions.has(row.id))result.push(changes.get(row.id)||row);changes.delete(row.id);}for(const row of changes.values())if(!deletions.has(row.id))result.push(row);return result;}
export function prepareContactModel(before,prepared){
 const changedRouteIds=new Set((prepared.routes||[]).map(r=>r.id)),changedInlineIds=new Set((prepared.components||[]).map(c=>c.id));
 const candidate={...before,routes:compose(before.routes,prepared.routes,prepared.removedRouteIds),components:compose(before.components,prepared.components,prepared.removedComponentIds),connections:prepared.connections??before.connections};
 const prior=new Map(routeModelToComponents((before.routes||[]).filter(r=>changedRouteIds.has(r.id)),(before.components||[]).filter(c=>changedInlineIds.has(c.id))).map(c=>[c.id,c]));
 const changedIds=routeModelToComponents(candidate.routes.filter(r=>changedRouteIds.has(r.id)),candidate.components.filter(c=>changedInlineIds.has(c.id))).filter(c=>!prior.has(c.id)||JSON.stringify(c.geometry)!==JSON.stringify(prior.get(c.id).geometry)||JSON.stringify(c.attributes)!==JSON.stringify(prior.get(c.id).attributes)).map(c=>c.id);
 return {candidate,changedIds,removedRouteIds:[...(prepared.removedRouteIds||[])],removedComponentIds:[...(prepared.removedComponentIds||[])]};
}
