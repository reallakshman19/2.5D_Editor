import {recordLocalRouteChange} from '../core/engineering/route-dependencies.js';
import {elevationUnresolved} from './route-elevation.js';

// Only the user's forward LINE continuation may extend the existing free
// pipe. Imported, deliberately split, occupied or connected spans retain
// their topology. Preserve both the segment ID and the movable endpoint ID.
export function extendCollinearLine(route,{payload,a,b,prior,index,get,incident}){
 if(payload.mergeCollinear!==true||payload.bend||payload.tee||payload.segmentId||payload.nodeId||
    payload.fromNodeId||payload.properties&&Object.keys(payload.properties).length||
    payload.hasUnboundRouteComponents||route.nativeSource||route.uxmlImported||
    !prior||prior.kind!=='PIPE'||(payload.kind&&payload.kind!=='PIPE')||
    route.nodes.at(-1)!==a||route.segments.at(-1)!==prior||incident.length!==1||
    (payload.protectedPorts||[]).includes(a.id)||(index.byNode.get(a.id)||[]).length||
    (index.bySegment.get(prior.id)||[]).length||
    (route.convertedBendNodes||[]).includes(a.id)||(route.convertedTeeNodes||[]).includes(a.id))return null;
 // A node or segment with extra authoring/source semantics must not be
 // silently moved. Ordinary route records have only these canonical fields.
 const nodeFields=new Set(['id','x','y','z','elevationBasis']),segmentFields=new Set(['id','from','to','kind','orientation','properties']);
 if(Object.keys(a).some(k=>!nodeFields.has(k))||Object.keys(prior).some(k=>!segmentFields.has(k)))return null;
 const start=get('nodes',prior.from);if(!start||[start,a,b].some(elevationUnresolved))return null;
 const u=[a.x-start.x,a.y-start.y,a.z-start.z],v=[b.x-a.x,b.y-a.y,b.z-a.z];
 const L=Math.hypot(...u),M=Math.hypot(...v);if(!(L>1e-6&&M>1e-6))return null;
 const unit=u.map(x=>x/L),along=v.reduce((n,x,i)=>n+x*unit[i],0);
 if(!(along>0)||Math.hypot(...v.map((x,i)=>x-along*unit[i]))>Math.min(1e-6,M*1e-10))return null;
 const next={...route,nodes:[...route.nodes.slice(0,-1),{...a,x:b.x,y:b.y,z:b.z}]};
 return recordLocalRouteChange(route,next,{nodes:[a.id]});
}
