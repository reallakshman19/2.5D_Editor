import {rerouteObstacleIndex} from './reroute-clearance.js';
import {segmentDistance} from './pipe-clearance-pair.js';

export const placementSpanKey=(routeId,segmentId)=>JSON.stringify([routeId,segmentId]);
export function screenPlacementPipeEnvelopes(model,spans,ignore){
 const {index,meta,maxRadius,unknown,fittings}=rerouteObstacleIndex(model);
 let compared=0;
 for(const [a,b,radius] of spans){
  for(const item of index.envelopeCandidates(a,b,radius+maxRadius)){
   const id=placementSpanKey(item.routeId,item.segmentId);
   if(ignore.has(id))continue;
   compared++;
   if(segmentDistance(a,b,item.a,item.b)<radius+meta.get(id).radius-1e-6){
    throw Error('Pipe envelope conflict against '+item.routeId+' / '+item.segmentId+'. Choose another placement or reroute.');
   }
  }
 }
 return {method:'Straight pipe capsule screen',compared,unknownPipeEnvelopes:unknown,unassessedFittings:fittings};
}
