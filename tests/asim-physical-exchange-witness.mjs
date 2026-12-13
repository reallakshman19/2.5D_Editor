import {nativeNodeIncidence} from './asim-native-incidence-witness.mjs';
// Independent native-row witness. The live geometry and incidence, not the export adapter,
// provide the expected physical positions and explicit topology.
const xyz=['x','y','z'],finite=p=>p&&xyz.every(k=>Number.isFinite(p[k]));
const distance=(a,b)=>Math.hypot(...xyz.map(k=>a[k]-b[k]));
const scale=(p,f)=>({x:p.x*f,y:p.y*f,z:p.z*f});
const key=ids=>JSON.stringify([...new Set(ids)].sort());
const epRoles=[['EP1','RUN_IN'],['EP2','RUN_OUT']];
const rolePoint=(rows,roles)=>{const matches=rows.filter(a=>roles.includes(a.role)&&finite(a.point));return matches.length===1?matches[0]:null;};
export function inspectAsimPhysicalExchange({items,anchors,ports,supports,segments},model,live,factor){
 const errors=[],gaskets=[],supportRows=[],connections=[],source=model.uxmlSource.graph,projection=new Map(model.uxmlSource.projectionIds),bySource=new Map(live.map(c=>[projection.get(c.id)||c.id,c]));
 const components=new Map(items.map(c=>[c.id,c])),byAnchor=new Map(anchors.map(a=>[a.id,a])),byPort=new Map(ports.map(p=>[p.id,p])),bySegment=new Map(segments.map(s=>[s.id,s])),byOwner=new Map(),nativeSupports=new Map(supports.map(s=>[s.componentId,s]));
 for(const a of anchors){if(!byOwner.has(a.componentId))byOwner.set(a.componentId,[]);byOwner.get(a.componentId).push(a);}
 const near=(a,b)=>finite(a)&&finite(b)&&distance(scale(a,factor),b)<=1e-5;
 const errorsFor=(id,condition,reason)=>{if(!condition)errors.push({id,reason});};
 errorsFor('anchors',byAnchor.size===anchors.length,'duplicate native anchor identity');errorsFor('ports',byPort.size===ports.length,'duplicate native port identity');
 for(const [id,c] of Object.entries(source.components||{})){
  if(!['GASKET','SUPPORT'].includes(c.type))continue;
  const item=components.get(id),g=bySource.get(id)?.geometry,rows=byOwner.get(id)||[];
  errorsFor(id,item?.type===c.type&&!!g,'missing or mistyped source occurrence');
  if(c.type==='GASKET'){
   const a=rolePoint(rows,epRoles[0]),b=rolePoint(rows,epRoles[1]),expected=finite(g?.ep1)&&finite(g?.ep2)?distance(g.ep1,g.ep2):null,actual=a&&b?distance(a.point,b.point)*factor:null;
   errorsFor(id,near(a?.point,g?.ep1)&&near(b?.point,g?.ep2),'gasket face coordinates differ');
   errorsFor(id,expected!==null&&expected>0&&actual!==null&&Math.abs(actual-expected)<=1e-5,'gasket thickness lost or changed');gaskets.push({id,expectedMm:expected,actualMm:actual});
  }else{
   const a=rolePoint(rows,['ORIGIN','SUPPORT_ORIGIN','SUPPORT_POINT','POS']),s=nativeSupports.get(id);
   errorsFor(id,near(a?.point,g?.origin),'support origin differs');errorsFor(id,s?.supportAnchorId===a?.id&&!!a,'support native anchor ownership differs');
   const hosts=(s?.hostCandidates||[]).filter(h=>['EXACT_SOURCE','EXPLICIT_ENGINEERING'].includes(h.confidence));errorsFor(id,hosts.length<=1,'ambiguous explicit support host');
   for(const h of hosts){const seg=bySegment.get(h.segmentId),p=byAnchor.get(seg?.startAnchorId)?.point,q=byAnchor.get(seg?.endAnchorId)?.point;const length=finite(p)&&finite(q)?distance(p,q)*factor:null;errorsFor(id,seg?.componentId===h.componentId&&length!==null&&Number.isFinite(h.stationMm)&&h.stationMm>=0&&h.stationMm<=length+1e-5,'invalid explicit support station');}
   supportRows.push({id,expected:g?.origin??null,actual:a?scale(a.point,factor):null,explicitHosts:hosts.length});
  }
 }
 const groups=new Set();for(const c of items)for(const l of c.derived?.engineeringTopologyLinks||[]){const ids=[...new Set(l.anchorIds||[])];errorsFor(c.id,ids.length>1&&ids.every(id=>byAnchor.has(id)),'dangling structured topology anchor');groups.add(key(ids));}
 for(const p of ports){if(!p.connectsTo||p.connectsTo==='ENDPOINT')continue;const q=byPort.get(p.connectsTo);errorsFor(p.id,q?.connectsTo===p.id&&q.componentId!==p.componentId,'nonreciprocal or self native port');if(q&&['EXACT_SOURCE','EXPLICIT_ENGINEERING'].includes(p.connectionConfidence))errorsFor(p.id,groups.has(key([p.anchorId,q.anchorId])),'native explicit port absent from canonical link group');}
 // Resolve every terminal by actual segment, attachment or inline port ownership.
 const incidence=nativeNodeIncidence(model,byOwner,projection),groupRows=[...groups].map(k=>new Set(JSON.parse(k)));
 for(const l of model.connections||[]){const a=incidence.anchorsFor(l.a),b=incidence.anchorsFor(l.b);if(!a.length||!b.length){errors.push({id:l.id,reason:'unresolved explicit connection endpoint'});connections.push({id:l.id,status:'UNRESOLVED_ENDPOINT',a,b});continue;}const expected=[...new Set([...a,...b])],contained=groupRows.some(g=>expected.every(id=>g.has(id)));errorsFor(l.id,contained,'explicit route connection lost');connections.push({id:l.id,status:contained?'MATCH':'MISSING',a,b});}
 return {gaskets,supports:supportRows,connections,groups:groups.size,incidenceIssues:incidence.issues,errors};
}
