import {toCeg} from '../../vendor/pipe-component-data/src/index.js';
import {readNativeAxes} from './native-axes.js';
import {canonicalizeNativeUnits} from './native-unit-authority.js';
import {publishResolvedGeometry} from './resolved-geometry-publication.js';
import {projectRouteGeometry} from './route-geometry-projection.js';
// Source-native transport: no topology reconstruction or catalogue fill.
// Publish only geometry metadata alongside the unmodified source records.
export function publishNativeGeometryDocument(document,policy){
 const copy=structuredClone(document),axes=readNativeAxes(copy),units=canonicalizeNativeUnits(copy);
 const graph=toCeg(copy);
 for(const c of Object.values(graph.components)){c.attributes={...c.attributes,...c.derived?.engineeringAttributes};c.derived={...c.derived,sourceAnchorRolesExplicit:true};}
 const coordinateIssue=units.issues.find(s=>s.startsWith('Unknown native coordinate unit'));
 const projections=policy.exportUxmlResolvedGeometry===1?projectRouteGeometry(graph,policy):null;
 return {...document,components:document.components.map(c=>{
  const derived={...c.derived};
  if(policy.exportUxmlResolvedGeometry===1)derived.geometryExchange=coordinateIssue?{schema:'uxml-geometry/1',frame:'RH_Z_UP_MM',bodies:[],warning:coordinateIssue}:publishResolvedGeometry(graph.components[c.id],graph,policy,projections);
  else delete derived.geometryExchange;
  return {...c,derived};
 }),geometryPublicationWarnings:[...units.issues,...(axes.warning?[axes.warning]:[])]};
}
