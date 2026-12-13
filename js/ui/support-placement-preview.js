import {rehostInlineSupport,editHostedSupport} from '../../core/engineering/explicit-support-rehost.js';
import {changedSupportRoutes} from './support-placement-intent.js';
// Use the same production placement kernels as Apply, without publishing.
export function prepareSupportPlacementPreview(model,component,inline,intent){
 const id=inline?component.id:component.attributes.ENGINEERING_ATTACHMENT_ID;
 const next=inline?rehostInlineSupport(model,{...intent,id}):editHostedSupport(model,{...intent,id,routeId:component.attributes.ROUTE_ID,targetRouteId:intent.routeId,operation:'moveHostedSupport'},component);
 const record=next.routes.find(r=>r.id===intent.routeId)?.engineering?.find(e=>e.id===id);
 if(!record?.lastPoint)throw Error('Prepared support position unavailable');
 return {routes:changedSupportRoutes(model,next),components:[],point:record.lastPoint,recordId:id,routeId:intent.routeId};
}
