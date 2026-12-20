import {makeBody,validateBody,envelope,FRAME} from '../../vendor/geometry-contract/geometry-contract.mjs';
import {authoredAsset} from '../../core/engineering/geometry-solid-kernel.js';
import {nativeCoordinateScaleMm} from './native-unit-authority.js';
import {inspectMaterialBoundary} from '../../core/engineering/geometry-material-operations.js';
// Canonical authored source authority is different from a previously published exchange.
export const ASSEMBLY_SCHEMA='authored-geometry-assembly/1';
const point=p=>[p?.x,p?.y,p?.z];
const numeric=v=>Array.isArray(v)&&v.length===3&&v.every(Number.isFinite);
export function assemblyBody(input,config){
 const asset=authoredAsset(input.kind,input.parameters,config.tessellation);
 const body=makeBody({id:input.id,role:input.role,transform:input.transform,asset,provenance:'explicit owner-authored assembly dimensions'});
 if(body.role==='physical'&&asset.kind==='mesh')inspectMaterialBoundary(body,config);
 return body;
}
export function resolveAssembly(component,graph){
 const a=component.derived?.geometryAssembly;
 if(!a)return null;
 try{
  if(a.schema!==ASSEMBLY_SCHEMA||a.frame!==FRAME||component.anchorIds?.length!==1||!Array.isArray(a.bodies)||!a.bodies.length)throw Error('Invalid authored assembly source');
  const anchor=graph.anchors?.[component.anchorIds[0]],origin=point(anchor?.point);
  if(anchor?.role!=='ORIGIN'||!numeric(origin))throw Error('Explicit assembly origin missing');
  const ids=new Set(),bodies=a.bodies.map(validateBody).map(b=>{
   if(ids.has(b.id))throw Error('Duplicate assembly body identity');ids.add(b.id);
   return makeBody({...b,transform:{...b.transform,originMm:b.transform.originMm.map((x,i)=>x+origin[i])}});
  });
  return envelope(bodies);
 }catch(e){return envelope([],'Authored assembly unresolved: '+e.message);}
}
export function addAssembly(document,{id,label,originMm,bodies,attributes},config){
 const nativeScale=nativeCoordinateScaleMm(document.units?.coordinates);
 if(nativeScale===null)throw Error('Unknown source coordinate unit; explicit native unit required to place a new body without changing source records');
 if(!attributes||typeof attributes!=='object'||Array.isArray(attributes))throw Error('Occurrence properties must be a JSON object');
 if(typeof id!=='string'||!id.trim()||document.components.some(c=>c.id===id))throw Error('New unique occurrence ID required');
 if(!numeric(originMm)||!Array.isArray(bodies)||!bodies.length)throw Error('Explicit origin and at least one body required');
 const anchorId=id+':geometry-origin';
 if(document.anchors.some(a=>a.id===anchorId))throw Error('Assembly anchor identity collision');
 const authored=bodies.map(b=>assemblyBody(b,config)),ids=new Set(authored.map(b=>b.id));
 if(ids.size!==authored.length)throw Error('Duplicate body identity');
 const geometryAssembly={schema:ASSEMBLY_SCHEMA,frame:FRAME,bodies:authored,semantics:'explicit independent bodies; no automatic material union'};
 const origin={id:anchorId,componentId:id,role:'POS',point:{x:originMm[0]/nativeScale,y:originMm[1]/nativeScale,z:originMm[2]/nativeScale},sourceField:'AUTHORED_ORIGIN',confidence:'EXACT_SOURCE',diagnostics:[]};
 const c={id,type:'GENERIC-ASSEMBLY',normalizedType:'GENERIC-ASSEMBLY',name:label||id,sourceRefs:[{format:'AUTHORED-GEOMETRY',componentId:id}],anchorIds:[anchorId],portIds:[],segmentIds:[],rawAttributes:{...attributes},derived:{geometryAssembly,engineeringOriginalType:'GENERIC-ASSEMBLY',engineeringAttributes:{...attributes}},diagnostics:[]};
 c.derived.geometryExchange=resolveAssembly(c,{anchors:{[anchorId]:{...origin,role:'ORIGIN',point:{x:originMm[0],y:originMm[1],z:originMm[2]}}}});
 return {...document,components:[...document.components,c],anchors:[...document.anchors,origin]};
}
