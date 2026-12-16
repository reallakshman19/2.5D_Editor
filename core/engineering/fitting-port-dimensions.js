import {effectivePipeSpecification} from './connected-pipe-specification.js';
import {physicalGeometryFields} from './physical-dimensions.js';
import {routeDependencies} from './route-dependencies.js';
import {routeRecords} from './network-record-index.js';
import {createEndpointLinkIndex,endpointLinkClosure} from './endpoint-link-index.js';
const known=n=>Number.isFinite(n)&&n>0;
const keys=['odMm','wallThicknessMm'];
const labels={odMm:'OD',wallThicknessMm:'wall'};
// Check explicit physical ends, not nominal size or flange/valve bore.
// Missing values are disclosed separately, never treated as zero or a mismatch.
export function comparePipeEnds(a,b){
 const conflicts=[],unknown=[];
 for(const k of keys){if(!known(a?.[k])||!known(b?.[k]))unknown.push(k);else if(Math.abs(a[k]-b[k])>1e-6)conflicts.push(k);}
 return {conflicts,unknown};
}
export function fittingPortSection(type,role,values){
 const p=physicalGeometryFields(values),branch=role==='branch',small=type==='REDUCER'&&role==='runOut';
 return {odMm:(branch?p.branchOdMm:small?p.reducerSmallOdMm:p.odMm)??null,wallThicknessMm:(branch?p.branchWallThicknessMm:small?p.reducerSmallWallThicknessMm:p.wallThicknessMm)??null};
}
export function fittingPipeEndWitness(routes,connections,route,record,values=record.payload){
 const records=routeRecords(routes),links=createEndpointLinkIndex(connections||[]),rows=[];
 for(const [role,node] of Object.entries(record.ports||{})){
  const section=fittingPortSection(record.type,role,values),refs=endpointLinkClosure(links,JSON.stringify([route.id,node]));
  for(const k of refs){const [rid,nid]=JSON.parse(k),r=records.get(rid);if(!r)continue;const d=routeDependencies(r);
   for(const sid of d.incident.get(nid)||[]){const s=r.segments[d.segments.get(sid)];if(!s||s.kind&&s.kind!=='PIPE')continue;const pipe=effectivePipeSpecification(r,s);rows.push({role,routeId:rid,segmentId:sid,fitting:section,pipe,...comparePipeEnds(section,pipe)});}
  }
 }
 return rows;
}
export const mismatchMessage=row=>'Adjacent pipe '+row.conflicts.map(k=>labels[k]).join(' or ')+' differs from replacement at '+row.routeId+'/'+row.segmentId;
