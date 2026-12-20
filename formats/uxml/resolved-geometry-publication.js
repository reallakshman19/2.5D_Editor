import {publicationFacetPolicy} from './publication-facet-policy.js';
import {preserveExchange} from './imported-geometry-exchange.js';
import {missingGeometryAuthority} from './geometry-source-diagnostics.js';
import {sourceRecoveryRecord} from './source-recovery-record.js';
import {resolveAssembly} from './authored-geometry-assembly.js';
import {physicalDxfMesh} from '../dxf/engineering-mesh-export.js';
import {envelope,makeBody,FRAME,IDENTITY_BASIS,cross,meshTopology} from '../../vendor/geometry-contract/geometry-contract.mjs';
// Publish only current resolved physical kernel output, never historical geometry
// or a screenshot mesh. Existing engineering dimensions and roles stay intact.
export function publishResolvedGeometry(original,graph,policy,routeProjection=null){
 if(!original)return envelope([],'No current canonical occurrence');
 const authored=resolveAssembly(original,graph);if(authored)return authored;
 const explicit=preserveExchange(original.derived?.geometryExchange);if(explicit)return explicit;
 const historicalWarning=original.derived?.geometryExchangeHistorical?.warning;
 if(original.type==='GUIDE')return envelope([],'Construction/reference geometry not emitted as a physical body');
 try{
  const projection=routeProjection?.projections.get(original.id);
  const current={...original,attributes:{...original.derived?.engineeringAttributes,...original.attributes}};
  const {policy:meshPolicy,precision}=publicationFacetPolicy(current,graph,policy,projection?.geometry);
  const g=current.derived?.engineeringGeometry||{};
  const needsFlangeReference=current.type==='FLANGE'&&['flangeBoltCount','flangeBoltCircleMm','flangeBoltHoleMm','flangeBoltClockDeg'].some(k=>g[k]!=null)&&!g.fittingRadialReference;
  const mesh=needsFlangeReference?null:physicalDxfMesh(current,graph,meshPolicy,projection?.geometry);
  if(!mesh?.vertices?.length||!mesh.indices?.length){const warning=[historicalWarning,missingGeometryAuthority(current,routeProjection?.issues.get(original.id))].filter(Boolean).join('; ');return {...envelope([],warning),recovery:sourceRecoveryRecord(current,warning)};}
  const origin=mesh.vertices[0],positionsMm=mesh.vertices.flatMap(v=>[v.x-origin.x,v.y-origin.y,v.z-origin.z]);
  const indices=Array.from(mesh.indices);
  // Remove zero-area triangles only, explicitly recording the count. Their area
  // is exactly zero and no physical surface is replaced.
  const valid=[];let dropped=0;
  for(let i=0;i<indices.length;i+=3){
   const [a,b,c]=indices.slice(i,i+3).map(j=>positionsMm.slice(j*3,j*3+3));
   if(a.length!==3||b.length!==3||c.length!==3)throw Error('Mesh index invalid');
   const n=cross(b.map((v,j)=>v-a[j]),c.map((v,j)=>v-a[j]));
   if(Math.hypot(...n)===0){dropped++;continue;}valid.push(...indices.slice(i,i+3));
  }
  const topology=meshTopology({indices:valid});
  const precisionWarning=precision&&(precision.achievedMm==null?'Analytic facet error unverified for this boundary; existing geometry retained':precision.achievedMm>precision.requestedMm?'Facet error budget not met within configured segment caps; body retained':null);
  const warning=[historicalWarning,routeProjection?.issues.get(original.id),precisionWarning,mesh.warning,dropped?dropped+' zero-area triangles removed':null,topology.topology!=='closed'?'Indexed boundary status: '+topology.topology:null].filter(Boolean).join('; ');
  const asset={kind:'mesh',frame:FRAME,parameters:{positionsMm,indices:valid,topology:topology.topology},resolution:{method:'canonical engineering physical mesh kernel',...(mesh.basis?{basis:mesh.basis}:{}),...(projection?{sourceBasis:projection.basis,sourceOccurrences:projection.source}:{}),radialSegments:meshPolicy.exportDxfPipeRadialSegments,...(precision?{facetPrecision:precision}:{}),...Object.fromEntries(Object.entries(meshPolicy).filter(([k])=>/Segments$/.test(k))) }};
  const body=makeBody({id:'physical-0',role:'physical',transform:{originMm:[origin.x,origin.y,origin.z],basis:IDENTITY_BASIS},asset,provenance:projection?projection.basis:'current 2.5D canonical engineering geometry'});
  return envelope([body],warning);
 }catch(e){const warning='Resolved geometry unavailable: '+e.message;return {...envelope([],warning),recovery:sourceRecoveryRecord(original,warning)};}
}
