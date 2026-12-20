import {nativePortConnectionWarnings} from './native-port-connection-warnings.js';
import {captureNativeTopology,contradictoryNativePorts} from './native-topology-custody.js';
import {toCeg} from '../../vendor/pipe-component-data/src/index.js';
import {readNativeAxes} from './native-axes.js';
import {canonicalizeNativeUnits} from './native-unit-authority.js';
import {publishResolvedGeometry} from './resolved-geometry-publication.js';
import {recoverNativePipeDimensions} from './source-dimension-authority.js';
import {retainedGeometryConflicts,stampSourceGeometryAuthority} from './native-source-conflicts.js';
import {preserveExchange} from './imported-geometry-exchange.js';
import {projectRouteGeometry} from './route-geometry-projection.js';
// Source-native transport: no topology reconstruction or catalogue fill.
// Publish only geometry metadata alongside the unmodified source records.
export function publishNativeGeometryDocument(document,policy){
 const copy=structuredClone(document),axes=readNativeAxes(copy),units=canonicalizeNativeUnits(copy);
 const contradictions=contradictoryNativePorts(captureNativeTopology(document)),connections=nativePortConnectionWarnings(document.ports);
 const graph=toCeg(copy),authorityWarnings=[...contradictions,...connections].map(r=>r.message);
 for(const c of Object.values(graph.components)){c.attributes={...c.attributes,...c.derived?.engineeringAttributes};c.derived={...c.derived,sourceAnchorRolesExplicit:true};for(const w of recoverNativePipeDimensions(c,units.sourceUnits))authorityWarnings.push(c.id+': '+w);}
 const coordinateIssue=units.issues.find(s=>s.startsWith('Unknown native coordinate unit'));
 const projections=policy.exportUxmlResolvedGeometry===1?projectRouteGeometry(graph,policy):null;
 return {...document,components:document.components.map(c=>{
  const derived={...c.derived};const conflicts=retainedGeometryConflicts(c);if(conflicts.length){derived.geometrySourceConflicts=conflicts;authorityWarnings.push(...conflicts.map(r=>c.id+': '+r.message));}const evidence=contradictions.filter(r=>r.record.componentId===c.id);if(evidence.length)derived.uxmlContradictoryNativePorts=evidence;const links=connections.filter(r=>r.record.componentId===c.id);if(links.length)derived.geometrySourceTopologyWarnings=links;
  const sourceExchange=preserveExchange(c.derived?.geometryExchange);
  if(policy.exportUxmlResolvedGeometry===1)derived.geometryExchange=(!c.derived?.geometryAssembly&&sourceExchange)?sourceExchange:coordinateIssue?{schema:'uxml-geometry/1',frame:'RH_Z_UP_MM',bodies:[],warning:coordinateIssue}:publishResolvedGeometry(graph.components[c.id],graph,policy,projections);
  else if(sourceExchange&&!c.derived?.geometryAssembly)derived.geometryExchange=sourceExchange;
  else delete derived.geometryExchange;
  return stampSourceGeometryAuthority({...c,derived});
 }),geometryPublicationWarnings:[...units.issues,...authorityWarnings,...(axes.warning?[axes.warning]:[])]};
}
