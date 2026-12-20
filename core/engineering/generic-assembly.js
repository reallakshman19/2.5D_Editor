// Source-owned, category-independent body authoring. Shared between the native
// file workbench, editor model transactions, and actual canvas projection.
import {makeBody,validateBody,canonicalJson,FRAME} from '../../vendor/geometry-contract/geometry-contract.mjs';
import {authoredAsset,validateTessellation} from './geometry-solid-kernel.js';
import {inspectMaterialBoundary,operationSettings} from './geometry-material-operations.js';

export const ASSEMBLY_SCHEMA='authored-geometry-assembly/1';
export const GENERIC_ASSEMBLY='GENERIC-ASSEMBLY';
export const finiteTriple=a=>Array.isArray(a)&&a.length===3&&a.every(Number.isFinite);
export const xyz=a=>({x:a[0],y:a[1],z:a[2]});
export const triple=p=>[p?.x,p?.y,p?.z];
export function assemblyBody(input,config){
 const prior=input.sourceBody?validateBody(input.sourceBody):null;
 const sourceParam=prior?.asset.resolution&&['extrusion','sweep'].includes(prior.asset.resolution.method)&&prior.asset.resolution.source;
 const same=prior&&input.kind===(sourceParam?prior.asset.resolution.method:prior.asset.kind)&&canonicalJson(input.parameters)===canonicalJson(sourceParam||prior.asset.parameters);
 // Pose/role/attribute edits must not regenerate unchanged imported geometry
 // or silently change its provenance/hash/tessellation.
 const asset=same?prior.asset:authoredAsset(input.kind,input.parameters,config.tessellation);
 const body=makeBody({id:input.id,role:input.role,transform:input.transform,asset,provenance:same?prior.provenance:'explicit owner-authored assembly dimensions'});
 if(body.role==='physical'&&asset.kind==='mesh'&&(!same||prior.role!=='physical'))inspectMaterialBoundary(body,config);
 return body;
}
export function validateAssembly(assembly){
 if(assembly?.schema!==ASSEMBLY_SCHEMA||assembly.frame!==FRAME||!Array.isArray(assembly.bodies)||!assembly.bodies.length)throw Error('Invalid authored assembly');
 const bodies=assembly.bodies.map(validateBody),ids=new Set(bodies.map(b=>b.id));
 if(ids.size!==bodies.length)throw Error('Duplicate body identity');
 if(assembly.tessellation)validateTessellation(assembly.tessellation);
 return {...assembly,bodies};
}
export function validateAssemblyRecord(record){
 if(record?.type!==GENERIC_ASSEMBLY||typeof record.id!=='string'||!record.id.trim()||!finiteTriple(triple(record.geometry?.origin))||!record.attributes||typeof record.attributes!=='object'||Array.isArray(record.attributes))throw Error('Invalid generic assembly occurrence');
 const assembly=validateAssembly(record.geometry?.geometryAssembly);
 if(assembly.authority)throw Error('Source-bound assembly must retain its original source occurrence');
 return {...record,geometry:{...record.geometry,geometryAssembly:assembly}};
}
export function createAssemblyRecord({id,label,originMm,bodies,attributes},config){
 if(!finiteTriple(originMm)||!Array.isArray(bodies)||!bodies.length)throw Error('Explicit origin and at least one body required');
 if(!attributes||typeof attributes!=='object'||Array.isArray(attributes))throw Error('Occurrence properties must be a JSON object');
 operationSettings(config);
 const tessellation=validateTessellation(config.tessellation);
 const geometryAssembly={schema:ASSEMBLY_SCHEMA,frame:FRAME,bodies:bodies.map(b=>assemblyBody(b,config)),tessellation,semantics:'explicit independent bodies; no automatic material union'};
 return validateAssemblyRecord({id,type:GENERIC_ASSEMBLY,label:label||id,geometry:{origin:xyz(originMm),geometryAssembly},attributes:{...attributes},metadata:{source:{id,format:'AUTHORED-GEOMETRY'},warnings:[]}});
}
export function authoredBodyInputs(assembly){
 return validateAssembly(assembly).bodies.map(b=>{
  const r=b.asset.resolution,sourceParam=r&&['extrusion','sweep'].includes(r.method)&&r.source;
  return {id:b.id,role:b.role,transform:structuredClone(b.transform),kind:sourceParam?r.method:b.asset.kind,parameters:structuredClone(sourceParam||b.asset.parameters),sourceBody:structuredClone(b)};
 });
}
// No category fallbacks: preview only the explicit body boundary, in local model XYZ.
export function assemblyForRendering(component){
 if(component.geometry?.geometryAssembly?.authority||!component.geometry?.geometryAssembly||!finiteTriple(triple(component.geometry.origin)))return null;
 return validateAssembly(component.geometry.geometryAssembly);
}
