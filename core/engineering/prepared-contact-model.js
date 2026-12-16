import {createContactTopology} from './authored-port-index.js';
import {routeModelToComponents} from '../../editor/route-engine-utils.js';
// Compose the same replacement/removal semantics as the prepared engineering
// transaction, including newly inserted routes and removed component owners.
function compose(before,updates,removed){const changes=new Map(),deletions=new Set(removed||[]);for(const row of updates||[]){if(!row?.id||changes.has(row.id))throw Error('Ambiguous prepared solid source identity');changes.set(row.id,row);}const result=[];for(const row of before||[]){if(!deletions.has(row.id))result.push(changes.get(row.id)||row);changes.delete(row.id);}for(const row of changes.values())if(!deletions.has(row.id))result.push(row);return result;}
export function prepareContactModel(before,prepared){
 const changedRouteIds=new Set((prepared.routes||[]).map(r=>r.id)),inlineChanged=Boolean(prepared.components?.length||prepared.removedComponentIds?.length);
 const candidate={...before,routes:compose(before.routes,prepared.routes,prepared.removedRouteIds),components:compose(before.components,prepared.components,prepared.removedComponentIds),connections:prepared.connections??before.connections};
 // Equipment openings are a coupled projection: all inline records are
 // needed if any inline occurrence changed, including a removed nozzle.
 // A topology-only edit also changes the intent of adjacent physical pairs.
 const oldTopology=createContactTopology(before),newTopology=createContactTopology(candidate),pairKey=p=>JSON.stringify([...p].sort()),oldLinks=new Set(oldTopology.connectionPairs.map(pairKey)),newLinks=new Set(newTopology.connectionPairs.map(pairKey)),changedPorts=new Set();
 for(const p of oldTopology.connectionPairs)if(!newLinks.has(pairKey(p)))for(const k of p)changedPorts.add(k);
 for(const p of newTopology.connectionPairs)if(!oldLinks.has(pairKey(p)))for(const k of p)changedPorts.add(k);
 const allRoutes=changedPorts.size>0,priorRows=routeModelToComponents((before.routes||[]).filter(r=>allRoutes||changedRouteIds.has(r.id)),inlineChanged||allRoutes?before.components:[]),nextRows=routeModelToComponents(candidate.routes.filter(r=>allRoutes||changedRouteIds.has(r.id)),inlineChanged||allRoutes?candidate.components:[]),prior=new Map(priorRows.map(c=>[c.id,c]));
 const state=c=>JSON.stringify([c.type,c.geometry,c.attributes,c.metadata?.ports,c.metadata?.portRefs,c.metadata?.equipmentQuantityStatus,c.metadata?.shellJoint]);
 const changedIds=nextRows.filter(c=>{const old=prior.get(c.id);return !old||state(c)!==state(old)||newTopology.keysFor(c).some(k=>changedPorts.has(k))||oldTopology.keysFor(old).some(k=>changedPorts.has(k));}).map(c=>c.id);
 return {candidate,changedIds,removedRouteIds:[...(prepared.removedRouteIds||[])],removedComponentIds:[...(prepared.removedComponentIds||[])]};
}
