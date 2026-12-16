import {captureNetworkTransaction} from './network-transaction.js';
import {routeModelToComponents} from '../../editor/route-engine-utils.js';
// Read-only scope inspection for the actual network transaction. Never expand
// a scope from coordinates, matching nominal sizes or display labels.
export function engineeringEditScope(model,routeId,segmentId,scope){
 const route=model.routes.find(r=>r.id===routeId),segment=route?.segments.find(s=>s.id===segmentId);
 if(!segment)throw Error('Source pipe span no longer exists');
 const selected=routeModelToComponents([route]).find(c=>c.attributes?.SEGMENT_ID===segmentId&&c.type==='PIPE');
 let routes,components;
 if(scope==='network'){const capture=captureNetworkTransaction({model},{type:'translate',routeId});routes=capture.originals;components=routeModelToComponents(routes,capture.components);}
 else if(scope==='route'){routes=[route];components=routeModelToComponents(routes);}
 else if(scope==='span'){routes=[route];components=selected?[selected]:[];}
 else if(scope==='line'){const line=route.spec?.pipeline??route.spec?.pipelineRef;if(!line||line==='ROUTE-AUTHORED')throw Error('Source pipe has no explicit line designation');routes=model.routes;components=routeModelToComponents(routes,model.components).filter(c=>c.attributes?.['PIPELINE-REFERENCE']===line);}
 else throw Error('Choose an explicit engineering scope');
 const ids=new Set(components.map(c=>c.id)),routeIds=new Set(components.map(c=>c.attributes?.ROUTE_ID||c.metadata?.source?.routeId).filter(Boolean));
 return {scope,routeIds:[...routeIds],componentIds:[...ids],components:components.map(c=>({id:c.id,type:c.type,routeId:c.attributes?.ROUTE_ID??null})),protectedNodes:routes.filter(r=>routeIds.has(r.id)).flatMap(r=>r.nodes.filter(n=>n.fixed||n.locked).map(n=>({routeId:r.id,nodeId:n.id}))),unresolvedComponents:components.filter(c=>!c.geometry||c.metadata?.warnings?.length).map(c=>c.id)};
}
