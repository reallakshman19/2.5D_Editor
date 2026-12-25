import {fittingRefs} from './legacy-fitting-ports.js';
// A fitting body and its editing datums are not pipe spans. Only remove
// nodes proven to belong to the selected physical occurrence. Retain all
// neighbouring geometry, explicit shared endpoints and historical source.
export const hasInlinePortBindings=c=>fittingRefs(c).length>0;
const nodeKey=r=>JSON.stringify([r.routeId,r.nodeId]);
const idMatches=(id,prefix)=>id===prefix||(id.startsWith(prefix+':')&&/^\d+$/.test(id.slice(prefix.length+1)));
function ownsPortOnlyRoute(c,r){
 const encoded=encodeURIComponent(c.id);
 return !(r.segments||[]).length&&!(r.engineering||[]).length&&
   ((c.metadata?.stagedPortOwnership===true&&idMatches(r.id,'staged-ports:'+encoded))||
     (c.type==='ELBOW'&&idMatches(r.id,'uxml-elbow-center:'+encoded)));
}
/** The corner of an elbow that was placed without dimensions. It never cut its pipes, so without it the corner is open again. */
export const openElbowCorner=c=>{const s=c?.metadata?.source;return c?.type==='ELBOW'&&c.attributes?.['ENGINEERING-PLACEMENT-STATUS']==='UNRESOLVED'&&s?.routeId&&s.nodeId?{routeId:s.routeId,nodeId:s.nodeId}:null;};
export function prepareInlineOwnerDeletion({command,originals,components,connections,uxmlSource}){
 if(command.disposition!=='retain-open-ends')throw Error('Choose explicit removal with adjacent terminals retained');
 const owner=components.find(c=>c.id===command.ownerId);
 if(!owner)throw Error('Selected inline owner no longer exists');
 const refs=fittingRefs(owner),selected=new Set(refs.map(nodeKey)),other=components.filter(c=>c.id!==owner.id);
 const shared=new Set(other.flatMap(c=>fittingRefs(c).map(nodeKey)));
 const ownedRoutes=new Set(other.flatMap(c=>[c.attributes?.ROUTE_ID,c.metadata?.source?.routeId,c.attributes?.BRANCH_ROUTE_ID,c.metadata?.source?.branchRouteId,c.metadata?.advisoryHostRouteId]).filter(Boolean));
 const removedRouteIds=[],routes=[],lost=new Set(),removedNodes=[],retained=[];
 for(const r of originals){
  if(!ownsPortOnlyRoute(owner,r)||ownedRoutes.has(r.id))continue;
  const nodes=r.nodes.filter(n=>{
   const key=nodeKey({routeId:r.id,nodeId:n.id});
   if(!selected.has(key)||shared.has(key)){retained.push({routeId:r.id,nodeId:n.id});return true;}
   lost.add(key);removedNodes.push({routeId:r.id,node:n});return false;
  });
  if(nodes.length===r.nodes.length)continue;
  if(!nodes.length)removedRouteIds.push(r.id);else routes.push({...r,nodes});
 }
 const corner=openElbowCorner(owner),run=corner&&originals.find(r=>r.id===corner.routeId&&r.convertedBendNodes?.includes(corner.nodeId));
 if(run)routes.push({...run,convertedBendNodes:run.convertedBendNodes.filter(id=>id!==corner.nodeId)});
 const removedLinks=connections.filter(l=>lost.has(nodeKey(l.a))||lost.has(nodeKey(l.b)));
 const removedIds=new Set(removedLinks.map(l=>l.id));
 const nextConnections=removedLinks.length?connections.filter(l=>!removedIds.has(l.id)):connections;
 const exposedTerminals=removedLinks.flatMap(l=>[l.a,l.b].filter(r=>!lost.has(nodeKey(r))));
 const warnings=[owner.type+' '+owner.id+' removed; adjacent terminals retained, no automatic reconnection.',
   ...exposedTerminals.map(r=>'Exposed terminal '+r.routeId+'/'+r.nodeId),
   ...(retained.length?['Shared or unclassified port datums retained: '+retained.length]:[])];
 const sourceId=new Map(uxmlSource?.projectionIds||[]).get(owner.id);
 let nextSource;
 if(sourceId&&uxmlSource?.graph?.components?.[sourceId]){
  const graph=uxmlSource.graph,document=graph.document||{},raw=graph.components[sourceId];
  const receipt={authority:'USER_SELECTED_INLINE_OWNER_DELETE',disposition:command.disposition,sourceId,liveId:owner.id,removesSourceOwner:true,component:raw,portRefs:owner.metadata?.portRefs||{},removedNodes,removedRouteIds,removedConnectionIds:removedLinks.map(l=>l.id),exposedTerminals};
  nextSource={...uxmlSource,graph:{...graph,document:{...document,sourceEditReceipts:[...(document.sourceEditReceipts||[]),receipt]}}};
 }
 return {kind:'network',routes,removedRouteIds,components:[],removedComponentIds:[owner.id],connections:nextConnections,warnings,exposedTerminals,...(nextSource?{uxmlSource:nextSource}:{})};
}
