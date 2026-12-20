import {SCHEMA,FRAME,envelope,validateBody} from '../../vendor/geometry-contract/geometry-contract.mjs';
import {ASSEMBLY_SCHEMA} from '../../core/engineering/generic-assembly.js';
// An explicit world-frame body is source geometry, not a derived catalogue
// preview. Keep valid siblings independently and retain rejected input data.
export function preserveExchange(exchange){
 if(!exchange)return null;
 if(exchange.schema!==SCHEMA||exchange.frame!==FRAME||!Array.isArray(exchange.bodies))
  return {...envelope([],'Invalid incoming geometry exchange contract; source retained'),rejectedExchange:exchange};
 if(!exchange.bodies.length)return exchange.rejectedBodies||exchange.rejectedExchange?exchange:null; // retain rejected source custody
 const counts=new Map(),valid=[],rejected=Array.isArray(exchange.rejectedBodies)?[...exchange.rejectedBodies]:[],warnings=[];
 for(const b of exchange.bodies)counts.set(b?.id,(counts.get(b?.id)||0)+1);
 for(const b of exchange.bodies)try{
  if(counts.get(b?.id)!==1)throw Error('Ambiguous body identity');
  validateBody(b);valid.push(b);
 }catch(e){rejected.push(b);warnings.push(String(b?.id)+': '+e.message);}
 return {...exchange,bodies:valid,...(warnings.length?{warning:[exchange.warning,...warnings].filter(Boolean).join('; '),rejectedBodies:rejected}:{})};
}
// Standalone arbitrary geometry with no piping/topology anchors can enter the
// existing generic assembly editor. The local datum is exactly the world
// origin; every source body's world transform stays unchanged.
export function hydrateStandaloneExchange(component,graph,sourceClassification=component.type){
 if(component.derived?.geometryAssembly||component.portIds?.length||component.segmentIds?.length)return;
 const sourceAnchors=component.anchorIds||[];
 if(sourceAnchors.length>1)return;
 const prior=sourceAnchors.length?graph.anchors[sourceAnchors[0]]:null;
 if(sourceAnchors.length&&(!prior||prior.role!=='ORIGIN'||!['x','y','z'].every(k=>Number.isFinite(prior.point?.[k]))))return;
 const exchange=preserveExchange(component.derived?.geometryExchange);
 if(!exchange?.bodies.length)return;
 const id=component.id,datum=prior?[prior.point.x,prior.point.y,prior.point.z]:[0,0,0];
 // If subtraction/addition cannot exactly retain placement, leave native
 // source geometry intact rather than silently approximating its transform.
 const local=exchange.bodies.map(b=>({...b,transform:{...b.transform,originMm:b.transform.originMm.map((v,i)=>v-datum[i])}}));
 if(local.some((b,j)=>b.transform.originMm.some((v,i)=>v+datum[i]!==exchange.bodies[j].transform.originMm[i])))return;
 let aid=id+':exchange-origin',n=0;
 if(!prior){
 while(Object.hasOwn(graph.anchors,aid))aid=id+':exchange-origin:'+ ++n;
 graph.anchors[aid]={id:aid,componentId:id,role:'ORIGIN',point:{x:0,y:0,z:0},sourceField:'EXCHANGE_FRAME_ORIGIN',confidence:'EXACT_SOURCE'};
 component.anchorIds=[aid];
 }
 component.derived={...component.derived,geometryExchange:exchange,engineeringSourceClassification:sourceClassification,engineeringOriginalType:'GENERIC-ASSEMBLY',
  ...(exchange.warning||exchange.rejectedBodies?{geometryExchangeCustody:{warning:exchange.warning,rejectedBodies:exchange.rejectedBodies||[]}}:{}),
  geometryAssembly:{schema:ASSEMBLY_SCHEMA,frame:FRAME,bodies:local,semantics:'source world-frame independent bodies; no automatic material union'}};
 component.type='GENERIC-ASSEMBLY';
}
