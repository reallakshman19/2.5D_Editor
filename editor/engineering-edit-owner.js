// Resolve a single editable source owner, not an incidental route/host reference.
import {hasInlinePortBindings} from '../core/engineering/delete-inline-owner.js';
import {isSteelRoute} from '../core/engineering/steel-member-edit.js';
import {resolveViewportEndpoints} from './viewport-endpoint-intent.js';
export function resolveEngineeringEditOwner(model,component){
 if(!model||!component?.id)return null;
 const a=component.attributes||{},m=component.metadata?.source||{},guide=model.guides?.find(g=>g.id===component.id),inline=model.components?.find(c=>c.id===component.id);
 if(guide&&inline)return null;
 if(guide)return {kind:'guide',guide};
 if(inline)return {kind:'inline',inline};
 if(a.ROUTE_ID&&m.routeId&&a.ROUTE_ID!==m.routeId||a.SEGMENT_ID&&m.segmentId&&a.SEGMENT_ID!==m.segmentId)return null;
 const routeId=a.ROUTE_ID||m.routeId,route=model.routes?.find(r=>r.id===routeId);
 if(a.ENGINEERING_ATTACHMENT_ID){const attachment=route?.engineering?.find(e=>e.id===a.ENGINEERING_ATTACHMENT_ID);return attachment?{kind:'attachment',route,attachment}:null;}
 const context=resolveViewportEndpoints(model,component);
 if(context&&component.type==='STEEL-MEMBER'&&isSteelRoute(context.route))return {kind:'steel',...context};
 return context&&component.type==='PIPE'?{kind:'span',...context}:null;
}

export function standaloneSupportOwner(model,component){
 const {inline}=resolveEngineeringEditOwner(model,component)||{};
 if(inline?.type!=='SUPPORT'||hasInlinePortBindings(inline))return null;
 const a=inline.attributes,m=inline.metadata;
 return a?.ROUTE_ID||a?.ENGINEERING_ATTACHMENT_ID||m?.routeId||m?.source?.routeId||m?.advisoryHostRouteId?null:inline;
}
