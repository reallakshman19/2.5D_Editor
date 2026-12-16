import {engineeringOccurrenceScope} from './engineering-edit-scope.js';
import {routeModelToComponents} from '../../editor/route-engine-utils.js';
import {componentRecords,routeRecords,connectionRecords} from './network-record-index.js';
import {fittingRefs} from './legacy-fitting-ports.js';
import {rotationTransform} from './network-rigid-transform.js';

const owner=c=>c.attributes?.ROUTE_ID||c.metadata?.source?.routeId;
const locked=x=>x?.fixed===true||x?.locked===true||x?.metadata?.fixed===true||x?.metadata?.locked===true;
const sameIds=(a,b)=>{const x=new Set(a),y=new Set(b);return a.length===b.length&&x.size===a.length&&y.size===b.length&&a.every(id=>y.has(id));};
const finite=p=>p&&[p.x,p.y,p.z].every(Number.isFinite);
// Numerical roundoff only: no hidden engineering displacement tolerance.
const unchanged=(p,q)=>finite(p)&&finite(q)&&['x','y','z'].every(k=>Math.abs(p[k]-q[k])<=32*Number.EPSILON*Math.max(1,Math.abs(p[k]),Math.abs(q[k])));
export function scopedRigidMotion(command){
 if(command.motion==='translate'){
  const d={x:command.dx,y:command.dy,z:command.dz};
  if(!finite(d)||Math.hypot(d.x,d.y,d.z)===0)throw Error('Enter an explicit nonzero XYZ translation');
  return {point:p=>finite(p)?{...p,x:p.x+d.x,y:p.y+d.y,z:p.z+d.z}:p,command:{...command,type:'translate'}};
 }
 if(command.motion==='rotate'){
  if(!Number.isFinite(command.angle)||command.angle%360===0)throw Error('Enter an explicit nonzero rotation angle');
  return {...rotationTransform(command.pivot,command.axis,command.angle),command:{...command,type:'rotateNetwork'}};
 }
 throw Error('Choose translation or rotation');
}
/** Resolve the actual edit scope from source, not from caller-provided IDs.
 * Whole-owner rigid motion only. Partial spool/assembly or an external binding
 * is reported with the original source retained; the connected stretch and
 * replacement solvers remain available for partial engineering geometry. */
export function captureScopedRigidEdit(model,command){
 const motion=scopedRigidMotion(command),scope=engineeringOccurrenceScope(model,command.componentId,command.scope),ids=new Set(scope.routeIds),selected=new Set(scope.componentIds),warnings=[];
 const index=routeRecords(model.routes),originals=[...ids].map(id=>index.get(id)).filter(Boolean),components=componentRecords(model.components).scoped.collect(ids);
 const actual=routeModelToComponents(originals,components),actualIds=actual.map(c=>c.id);
 if(!ids.size||originals.length!==ids.size||!sameIds(scope.componentIds,actualIds))warnings.push('Rigid movement requires complete authored route ownership; choose route/network or use connected span/fitting editing.');
 for(const link of connectionRecords(model.connections).collect(ids))if(!ids.has(link.a.routeId)||!ids.has(link.b.routeId))warnings.push('External authored connection '+link.id+' retained; choose its connected network or a connected endpoint edit.');
 for(const c of components){
  if(!selected.has(c.id)||owner(c)&&!ids.has(owner(c))||fittingRefs(c).some(r=>!ids.has(r.routeId)))warnings.push('External or partially selected physical owner '+c.id+' retained.');
  if(locked(c))warnings.push('Fixed/locked component '+c.id+' retained.');
  if(c.type==='NOZZLE'&&c.metadata?.nozzleDefinition==='face-axis-v1')warnings.push('Fixed equipment nozzle '+c.id+' retained; use its coupled equipment editor.');
 }
 for(const r of originals){
  if(locked(r))warnings.push('Fixed/locked route '+r.id+' retained.');
  for(const n of r.nodes)if(locked(n)&&!unchanged(n,motion.point(n)))warnings.push('Fixed/locked node '+r.id+' / '+n.id+' retained.');
  for(const e of r.engineering||[])if(locked(e))warnings.push('Fixed/locked attachment '+e.id+' retained.');
 }
 return {originals,components,scopePlan:{routeIds:scope.routeIds,componentIds:scope.componentIds,warnings:[...new Set(warnings)]}};
}
export function assertScopedRigidCurrent(model,capture){
 const current=captureScopedRigidEdit(model,capture.command),a=capture.scopePlan,b=current.scopePlan;
 if(!sameIds(a.routeIds,b.routeIds)||!sameIds(a.componentIds,b.componentIds)||JSON.stringify(a.warnings)!==JSON.stringify(b.warnings)||current.originals.some(r=>!capture.originals.includes(r))||current.components.some(c=>!capture.components.includes(c)))throw Error('Authored edit scope changed; prepare again');
}

// Fixed nodes lying on a rotation axis are retained exactly (not just within
// floating point roundoff). No mutation of the source records.
export function retainScopedFixedNodes(capture,result){
 const old=new Map(capture.originals.map(r=>[r.id,new Map(r.nodes.filter(locked).map(n=>[n.id,n]))]));
 for(const r of result.routes){const fixed=old.get(r.id);if(!fixed?.size)continue;r.nodes=r.nodes.map(n=>fixed.has(n.id)?structuredClone(fixed.get(n.id)):n);}
 return result;
}
