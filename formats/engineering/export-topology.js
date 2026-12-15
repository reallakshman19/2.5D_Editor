import {createAuthoredPortIndex,engineeringNodeKey as nodeKey} from '../../core/engineering/authored-port-index.js';
// Export connections from actual engineering incidence, not geometric coincidence.
export function appendAuthoredTopology(graph,model,entries){
 const index=createAuthoredPortIndex(model);
 const byNode=new Map(),anchorOwner=new Map();
 function bind(c,role,routeId,nodeId){
  if(!index.hasNode(routeId,nodeId)){
   graph.diagnostics ||= [];
   graph.diagnostics.push({code:'ENGINEERING_PORT_NODE_UNRESOLVED',componentId:c.id,role,routeId,nodeId});
   const record=graph.components[c.id];if(record)record.diagnostics=[...new Set([...(record.diagnostics||[]),'ENGINEERING_PORT_NODE_UNRESOLVED'])];
   return;
  }
  const record=graph.components[c.id],anchorId=record?.anchorIds.find(id=>graph.anchors[id]?.role===role);
  if(!anchorId)return;
  const key=nodeKey(routeId,nodeId);let ids=byNode.get(key);if(!ids)byNode.set(key,ids=new Set());ids.add(anchorId);anchorOwner.set(anchorId,{id:c.id,role});
 }
 for(const c of entries)for(const ref of index.refsFor(c))bind(c,ref.role,ref.routeId,ref.nodeId);
 graph.topologyLinks ||= [];
 const add=(ids,metadata)=>{const anchorIds=[...new Set(ids)];if(anchorIds.length>1)graph.topologyLinks.push({anchorIds,metadata});};
 // Physical export corner owns two distinct tangent pairs; preserve the
 // stale-node check above and never create a four-way fictitious junction.
 const bySegment=new Map(entries.filter(c=>c.attributes?.SEGMENT_ID).map(c=>[JSON.stringify([c.attributes.ROUTE_ID,c.attributes.SEGMENT_ID]),c.id]));
 const near=(a,b)=>a&&b&&Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)<=1e-6;
 for(const c of entries){const corner=c.metadata?.cornerOf;if(!corner)continue;
  const key=nodeKey(corner.routeId,corner.nodeId),ids=byNode.get(key);if(!ids||ids.size!==4)continue;
  const find=(owner,role)=>[...ids].find(id=>anchorOwner.get(id)?.id===owner&&anchorOwner.get(id)?.role===role);
  const prev=bySegment.get(JSON.stringify([corner.routeId,corner.prev])),next=bySegment.get(JSON.stringify([corner.routeId,corner.next]));
  const a=find(prev,'EP2'),e1=find(c.id,'EP1'),e2=find(c.id,'EP2'),b=find(next,'EP1');
  if(!a||!e1||!e2||!b||!near(graph.anchors[a].point,graph.anchors[e1].point)||!near(graph.anchors[e2].point,graph.anchors[b].point)){graph.diagnostics||=[];graph.diagnostics.push({code:'ENGINEERING_ELBOW_TANGENTS_UNRESOLVED',componentId:c.id});continue;}
  byNode.delete(key);add([a,e1],{kind:'engineering-elbow',routeId:corner.routeId,nodeId:corner.nodeId,elbowId:c.id});add([e2,b],{kind:'engineering-elbow',routeId:corner.routeId,nodeId:corner.nodeId,elbowId:c.id});
 }
 for(const [key,ids] of byNode){const [routeId,nodeId]=JSON.parse(key);add(ids,{kind:'engineering-node',routeId,nodeId});}
 for(const l of model.connections||[]){
  const a=byNode.get(nodeKey(l.a?.routeId,l.a?.nodeId)),b=byNode.get(nodeKey(l.b?.routeId,l.b?.nodeId));
  if(a?.size&&b?.size)add([...a,...b],{kind:'engineering-connection',connectionId:l.id,a:l.a,b:l.b});
  else{
   graph.diagnostics ||= [];
   graph.diagnostics.push({code:'ENGINEERING_CONNECTION_UNRESOLVED',connection:l});
  }
 }
 return graph;
}
