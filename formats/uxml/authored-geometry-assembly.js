import {makeBody,envelope,FRAME} from '../../vendor/geometry-contract/geometry-contract.mjs';
import {nativeCoordinateScaleMm} from './native-unit-authority.js';
import {ASSEMBLY_SCHEMA,assemblyBody,createAssemblyRecord,validateAssembly} from '../../core/engineering/generic-assembly.js';
import {verifySourceAuthority} from './source-anchor-custody.js';
export {ASSEMBLY_SCHEMA,assemblyBody};
const point=p=>[p?.x,p?.y,p?.z];
const numeric=v=>Array.isArray(v)&&v.length===3&&v.every(Number.isFinite);
export function resolveAssembly(component,graph){
 const a=component.derived?.geometryAssembly;
 if(!a)return null;
 try{
  if(a.schema!==ASSEMBLY_SCHEMA||a.frame!==FRAME||!Array.isArray(a.bodies)||!a.bodies.length)throw Error('Invalid authored assembly source');
  const anchor=graph.anchors?.[component.anchorIds?.[0]],origin=a.authority?verifySourceAuthority(component,graph,a.authority):point(anchor?.point);
  if(!a.authority&&(component.anchorIds?.length!==1||anchor?.role!=='ORIGIN'||!numeric(origin)))throw Error('Explicit assembly origin missing');
  const bodies=validateAssembly(a).bodies.map(b=>{
   return makeBody({...b,transform:{...b.transform,originMm:b.transform.originMm.map((x,i)=>x+origin[i])}});
  });
  const custody=component.derived.geometryExchangeCustody;
  return {...envelope(bodies,custody?.warning),...(custody?.rejectedBodies?.length?{rejectedBodies:custody.rejectedBodies}:{})};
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
 const geometryAssembly=createAssemblyRecord({id,label,originMm,bodies,attributes},config).geometry.geometryAssembly;
 const origin={id:anchorId,componentId:id,role:'POS',point:{x:originMm[0]/nativeScale,y:originMm[1]/nativeScale,z:originMm[2]/nativeScale},sourceField:'AUTHORED_ORIGIN',confidence:'EXACT_SOURCE',diagnostics:[]};
 const c={id,type:'GENERIC-ASSEMBLY',normalizedType:'GENERIC-ASSEMBLY',name:label||id,sourceRefs:[{format:'AUTHORED-GEOMETRY',componentId:id}],anchorIds:[anchorId],portIds:[],segmentIds:[],rawAttributes:{...attributes},derived:{geometryAssembly,engineeringOriginalType:'GENERIC-ASSEMBLY',engineeringAttributes:{...attributes}},diagnostics:[]};
 c.derived.geometryExchange=resolveAssembly(c,{anchors:{[anchorId]:{...origin,role:'ORIGIN',point:{x:originMm[0],y:originMm[1],z:originMm[2]}}}});
 return {...document,components:[...document.components,c],anchors:[...document.anchors,origin]};
}
