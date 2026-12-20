// Geometry-only projection from explicit route ownership and tangent datums.
// Source topology/anchors remain untouched. No nominal-size lookup or guessed wall.
import {componentToGeometryView} from '../../core/geometry/geometry-view.js';
import {componentOutsideDiameter,pipeInnerRatio} from '../../core/engineering/physical-dimensions.js';
const finite=p=>p&&[p.x,p.y,p.z].every(Number.isFinite);
const vec=(a,b)=>[a.x-b.x,a.y-b.y,a.z-b.z],dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0);
const length=v=>Math.hypot(...v),dist=(a,b)=>finite(a)&&finite(b)?length(vec(a,b)):Infinity;
const dimension=(c,g)=>{const od=componentOutsideDiameter({...c,geometry:g}),ratio=pipeInnerRatio({...c,geometry:g});return od!==null&&ratio!==null?{odMm:od,wallThicknessMm:od*(1-ratio)/2}:null;};
const attrs=c=>({...c.derived?.engineeringAttributes,...c.attributes});
const key=(route,segment)=>JSON.stringify([route,segment]);
const sameDim=(a,b)=>a&&b&&Math.abs(a.odMm-b.odMm)<1e-8&&Math.abs(a.wallThicknessMm-b.wallThicknessMm)<1e-8;
const explicitUnknown=(c,k)=>{const g=c.derived?.engineeringGeometry||{},d=c.derived?.dimensions||{};return Object.hasOwn(g,k)?g[k]===null:Object.hasOwn(d,k)&&d[k]===null;};
function matches(c,field,d){const a=c.geometry[field]??(field==='odMm'?componentOutsideDiameter({...c,geometry:c.geometry}):c.attributes.wallThicknessMm);return a==null?!explicitUnknown(c.original,field):Math.abs(Number(a)-d)<1e-8;}
function endpointAt(pipe,p,tol){
 const ends=['ep1','ep2'].filter(k=>dist(pipe.geometry[k],p)<=tol);
 return ends.length===1?ends[0]:null;
}
function onSegment(pipe,at,tangent,tol){
 const end=pipe.geometry[at],other=pipe.geometry[at==='ep1'?'ep2':'ep1'],d=vec(other,end),v=vec(tangent,end),s=dot(v,d)/dot(d,d);
 return Number.isFinite(s)&&s>=0&&s<1&&length(v.map((x,i)=>x-s*d[i]))<=tol;
}
// Existing tangent endpoints are equally valid when the opposite endpoint
// extends along the outward ray; a mixed already-trimmed/CP model can be
// repaired without moving the intact leg or inventing an elbow datum.
function tangentLegEnd(pipe,cp,tangent,tol){
 const at=endpointAt(pipe,cp,tol);
 if(at&&onSegment(pipe,at,tangent,tol))return at;
 const end=endpointAt(pipe,tangent,tol);if(!end)return null;
 const ray=vec(tangent,cp),direction=vec(pipe.geometry[end==='ep1'?'ep2':'ep1'],tangent),L=length(ray),D=length(direction);
 if(!(L>tol&&D>tol))return null;
 const t=dot(direction,ray)/(L*L);
 return t>0&&length(direction.map((x,i)=>x-t*ray[i]))<=tol?end:null;
}
export function projectRouteGeometry(graph,policy){
 const projections=new Map(),issues=new Map();
 const tol=policy.exportUxmlGeometryMatchToleranceUm/1000;
 if(!Number.isFinite(tol)||tol<=0)return {projections,issues};
 const records=Object.values(graph.components||{}).map(original=>({original,id:original.id,type:original.type,attributes:attrs(original),geometry:componentToGeometryView(original,graph).geometry}));
 const pipeByKey=new Map();
 function add(map,k,value){const a=map.get(k)||[];a.push(value);map.set(k,a);}
 const byRoute=new Map();
 for(const p of records){const a=p.attributes;if(p.type!=='PIPE'||!a.ROUTE_ID||!a.SEGMENT_ID||!finite(p.geometry.ep1)||!finite(p.geometry.ep2))continue;
  add(byRoute,a.ROUTE_ID,p);
  if(p.geometry.equipmentJoint||p.geometry.equipmentJoints)continue;
  add(pipeByKey,key(a.ROUTE_ID,a.SEGMENT_ID),p);
 }
 const candidates=[],cuts=new Map();
 const geometricPipes=records.filter(p=>p.type==='PIPE'&&finite(p.geometry.ep1)&&finite(p.geometry.ep2)&&!p.geometry.equipmentJoint&&!p.geometry.equipmentJoints);
 // Raw source bends (e.g. BM1) carry explicit typed tangency and physical
 // OD/wall but no editor route IDs. Unique CP incidence and collinear EP
 // stations establish a geometric interface, never a new engineering link.
 const incident=(g)=>finite(g.cp)?geometricPipes.filter(p=>endpointAt(p,g.cp,tol)): [];
 if(policy?.exportUxmlRecoverRouteTangents!==1){
  for(const e of records.filter(r=>['ELBOW','BEND'].includes(r.type))){
   const pipes=incident(e.geometry);if(!pipes.length)continue;
   const warning='Physical tangent projection disabled; adjacent pipe walls may overlap at the bend control point';
   issues.set(e.id,warning);for(const p of pipes)issues.set(p.id,warning+' ('+e.id+')');
  }
  return {projections,issues};
 }
 for(const e of records.filter(r=>r.type==='ELBOW'||r.type==='BEND')){
  const a=e.attributes,g=e.geometry,cpPipes=incident(g),reason=msg=>{
   issues.set(e.id,msg);
   if(cpPipes.length>=1)for(const p of cpPipes)issues.set(p.id,'Unresolved adjacent bend '+e.id+': possible physical overlap at control point; no unsupported trim applied');
  };
  if(!finite(g.cp)||!finite(g.ep1)||!finite(g.ep2)){reason('Missing typed elbow control or tangent points');continue;}
  const hasRoute=!!(a.ROUTE_ID||a.PREV_SEGMENT_ID||a.NEXT_SEGMENT_ID||a.SOURCE==='route-engine');
  let p,q,sourceBasis;
  if(hasRoute){
   if(a.SOURCE!=='route-engine'||!a.ROUTE_ID||!a.PREV_SEGMENT_ID||!a.NEXT_SEGMENT_ID){reason('Incomplete explicit route tangent ownership');continue;}
   const prev=pipeByKey.get(key(a.ROUTE_ID,a.PREV_SEGMENT_ID)),next=pipeByKey.get(key(a.ROUTE_ID,a.NEXT_SEGMENT_ID));
   if(prev?.length!==1||next?.length!==1||prev[0]===next[0]){reason('Missing or ambiguous adjoining route segment');continue;}
   p=prev[0];q=next[0];sourceBasis='Explicit route ownership and declared tangent/radius';
  }else{
   const typed=e.original.derived?.sourceAnchorRolesExplicit&&['EP1','EP2','CP'].every(role=>(e.original.anchorIds||[]).filter(id=>graph.anchors[id]?.role===role).length===1);
   const own=dimension(e,g);
   if(!typed||!own){reason('Raw bend requires explicit typed CP/EP and physical OD/wall');continue;}
   const m1=geometricPipes.filter(p=>tangentLegEnd(p,g.cp,g.ep1,tol)),m2=geometricPipes.filter(p=>tangentLegEnd(p,g.cp,g.ep2,tol));
   if(m1.length!==1||m2.length!==1||m1[0]===m2[0]){reason('Raw bend tangent-to-pipe ownership ambiguous');continue;}
   p=m1[0];q=m2[0];sourceBasis='Unique typed CP incidence and explicit source tangent stations; circular radius derived from source points';
  }
  const d=dimension(p,p.geometry),d2=dimension(q,q.geometry),base1=tangentLegEnd(p,g.cp,g.ep1,tol),base2=tangentLegEnd(q,g.cp,g.ep2,tol);
  if(!sameDim(d,d2)||!d||!matches(e,'odMm',d.odMm)||!matches(e,'wallThicknessMm',d.wallThicknessMm)){reason('Adjoining physical end dimensions missing, conflicting or explicitly unknown');continue;}
  if(!base1||!base2){reason('Tangent datums do not lie on the uniquely identified pipe legs');continue;}
  const u=vec(g.cp,g.ep1),v=vec(g.ep2,g.cp),l1=length(u),l2=length(v);
  const angle=Math.acos(Math.max(-1,Math.min(1,dot(u,v)/l1/l2))),r=l1/Math.tan(angle/2),declaredR=Number(a['BEND-RADIUS-MM']),declaredAngle=Number(a.ANGLE)*Math.PI/180;
  const rDeclared=Object.hasOwn(a,'BEND-RADIUS-MM'),angleDeclared=Object.hasOwn(a,'ANGLE');
  if(!(r>d.odMm/2)||!(angle>1e-6&&angle<Math.PI-1e-6)||Math.abs(l1-l2)>Math.min(tol,1e-6*Math.max(l1,l2))||
   ((hasRoute||rDeclared)&&(!(declaredR>0)||Math.abs(r-declaredR)>tol))||((hasRoute||angleDeclared)&&(!(declaredAngle>0)||Math.abs(angle-declaredAngle)>tol/Math.max(r,1)))){reason('Circular bend radius/angle/tangent datums disagree');continue;}
  const c={e,p,q,d,sourceBasis,r,angle,parts:[[p,base1,g.ep1],[q,base2,g.ep2]]};
  candidates.push(c);for(const [pipe,end] of c.parts)add(cuts,key(pipe.id,end),c);
 }
 // Detect competing ownership or two trims which would cross. Do not partially
 // publish an elbow or change an unaffected leg.
 const failed=new Set();
 for(const list of cuts.values())if(list.length!==1)list.forEach(c=>failed.add(c));
 for(const p of records.filter(r=>r.type==='PIPE')){
  const a=cuts.get(key(p.id,'ep1'))||[],b=cuts.get(key(p.id,'ep2'))||[];
  if(a.length===1&&b.length===1){
   const x=a[0].parts.find(t=>t[0]===p&&t[1]==='ep1')[2],y=b[0].parts.find(t=>t[0]===p&&t[1]==='ep2')[2];
   if(dot(vec(y,x),vec(p.geometry.ep2,p.geometry.ep1))<=tol*dist(p.geometry.ep1,p.geometry.ep2)){failed.add(a[0]);failed.add(b[0]);}
  }
 }
 for(const c of candidates){
  if(failed.has(c)){issues.set(c.e.id,'Conflicting route tangent ownership or overlapping trims');for(const [p] of c.parts)issues.set(p.id,'Unresolved adjacent bend '+c.e.id+': conflicting trims, possible control-point overlap');continue;}
  const source=[c.p.id,c.q.id];
  projections.set(c.e.id,{geometry:{...c.e.geometry,...c.d},basis:c.sourceBasis+'; equal adjoining source pipe-end dimensions; modelled wall, not manufacturing certification',source});
  for(const [p,end,point] of c.parts){
   const existing=projections.get(p.id)||{geometry:{...p.geometry},basis:'Physical pipe end trimmed to explicitly owned elbow tangent; source topology unchanged',source:[]};
   existing.geometry[end]={...point};existing.source.push(c.e.id);projections.set(p.id,existing);
  }
 }
 // Reducer mating source: exact end correspondence, unique within route,
 // matching declared small end dimensions; no inference from NPS.
 for(const c of records.filter(r=>r.type==='REDUCER'||r.type==='CONCENTRIC-REDUCER')){
  const g=c.geometry,a=c.attributes;
  if(String(a.SUBTYPE||'').toUpperCase().includes('ECC')||!finite(g.ep1)||!finite(g.ep2)||!(g.reducerSmallOdMm>0&&g.reducerSmallWallThicknessMm>0)||!a.ROUTE_ID)continue;
  if(dimension(c,g))continue;
  const route=byRoute.get(a.ROUTE_ID)||[],m1=route.filter(p=>endpointAt(p,g.ep1,tol)),m2=route.filter(p=>endpointAt(p,g.ep2,tol));
  if(m1.length!==1||m2.length!==1||m1[0]===m2[0]){issues.set(c.id,'Reducer mating pipe ends not unique');continue;}
  const big=dimension(m1[0],m1[0].geometry),small=dimension(m2[0],m2[0].geometry);
  if(!big||!sameDim(small,{odMm:g.reducerSmallOdMm,wallThicknessMm:g.reducerSmallWallThicknessMm})||big.odMm<small.odMm||!matches(c,'odMm',big.odMm)||!matches(c,'wallThicknessMm',big.wallThicknessMm)){issues.set(c.id,'Reducer source dimensions conflict');continue;}
  const axis=vec(g.ep2,g.ep1),L=length(axis);let aligned=L>tol;
  for(const [p,pt,sign] of [[m1[0],g.ep1,-1],[m2[0],g.ep2,1]]){
   const at=endpointAt(p,pt,tol),d=vec(p.geometry[at==='ep1'?'ep2':'ep1'],pt),n=length(d),cos=dot(d,axis)/n/L;
   aligned&&=Number.isFinite(cos)&&Math.abs(cos-sign)<1e-8;
  }
  if(!aligned){issues.set(c.id,'Reducer mating legs not coaxial and outward');continue;}
  projections.set(c.id,{geometry:{...g,...big},basis:'Explicit source mating pipe end walls; tapered model, not certified manufacturing profile',source:[m1[0].id,m2[0].id]});
 }
 return {projections,issues};
}
