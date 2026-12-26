// Give any number of pipes and fittings new catalogue records in one step.
//  - Corners, tee centres and valve centres stay where they are; the pipes between them get longer or shorter.
//  - Parts welded face to face move along with their neighbour, up to the next pipe.
//  - Supports and branch outlets stay where they are in space.
//  - Where two fixed corners leave no pipe to take up the difference, the connected network is solved instead.
// Which record a part gets is decided in part-change-plan.js. Nothing here looks up a catalogue.
import {assemblyChain} from './catalogue-assembly-removal.js';
import {flangedAssemblyLayout} from './catalogue-assembly-layout.js';
import {assemblyRelativeTarget} from './coupled-assembly-target.js';
import {catalogueOccurrencePayload,pipeCatalogueProperties} from './catalogue-authoring.js';
import {preparePrescribedSpanEdit} from './connected-span-edit.js';
import {createEndpointLinkIndex,endpointLinkClosure} from './endpoint-link-index.js';
import {routeRecords,componentRecords} from './network-record-index.js';
import {routeDependencies,routeNode,routeSegment} from './route-dependencies.js';
import {fittingRefs,translateBoundFittings} from './legacy-fitting-ports.js';
import {effectivePipeSpecification} from './connected-pipe-specification.js';
import {withoutDimensions} from './replace-pipe-fitting.js';
import {assignSpecification,setRouteSpecificationProperty} from './specification-registry.js';
import {copyRouteForProperty} from '../../editor/route-copy-on-write.js';
import {createRouteNode} from '../../editor/route-contract.js';
import {classifySegmentOrientation} from '../../editor/route-metrics.js';
import {redefineComponent,componentPiece} from './part-change-component.js';
import {registerNetworkOperation} from './network-transaction.js';
import {classChangeProblems} from './piping-class-validation.js';
import {exactOdAssignmentStillValid} from './pipe-od-reconciliation.js';
import {reconcileClassPipeEdits} from './class-pipe-reconciliation.js';
const EPS=1e-6,sub=(a,b)=>({x:a.x-b.x,y:a.y-b.y,z:a.z-b.z}),add=(a,b,k=1)=>({x:a.x+b.x*k,y:a.y+b.y*k,z:a.z+b.z*k}),dot=(a,b)=>a.x*b.x+a.y*b.y+a.z*b.z,mag=v=>Math.hypot(v.x,v.y,v.z);
const unit=v=>{const l=mag(v);return l>EPS?{x:v.x/l,y:v.y/l,z:v.z/l}:null;},mid=(a,b)=>add(a,sub(b,a),.5),xyz=p=>({x:p.x,y:p.y,z:p.z}),ZERO={x:0,y:0,z:0};
export const partKey=(owner,id)=>JSON.stringify([owner,id]);
const isPipe=s=>s&&(!s.kind||s.kind==='PIPE'),held=o=>Boolean(o?.fixed||o?.locked||o?.payload?.fixed||o?.payload?.locked);
/** Tangent length of an elbow record at an angle. A 90° long or short radius record also serves other angles, cut to suit. */
export function elbowTangent(row,angle){return Math.abs(Number(row.angle)-angle)<.01?row.centerToEnd:row.centerToEnd/Math.tan(Number(row.angle)*Math.PI/360)*Math.tan(angle*Math.PI/360);}

/** The network as pieces that meet at points. Built once for a change, read by the plan and by the geometry. */
export function partNetwork({originals,components=[],links=[]}){
 const records=routeRecords(originals),linkIndex=createEndpointLinkIndex(links),closures=new Map(),pieces=new Map(),bound=new Map();
 const group=k=>{let g=closures.get(k);if(!g){const keys=[...endpointLinkClosure(linkIndex,k)].sort();g={id:keys[0],ports:keys.map(x=>JSON.parse(x)).filter(([r,n])=>records.has(r)&&routeNode(records.get(r),n))};for(const x of keys)closures.set(x,g);}return g;};
 const at=(routeId,nodeId)=>group(partKey(routeId,nodeId)),point=(routeId,nodeId)=>routeNode(records.get(routeId),nodeId);
 for(const c of components)for(const r of fittingRefs(c)){const k=at(r.routeId,r.nodeId).id;if(!bound.has(k))bound.set(k,new Set());bound.get(k).add(c);}
 const spans=g=>g.ports.flatMap(([rid,nid])=>{const r=records.get(rid),d=routeDependencies(r);return (d.incident.get(nid)||[]).map(id=>({route:r,segment:r.segments[d.segments.get(id)],nodeId:nid}));});
 function make(route,e){
  const chain=e.payload?.assemblyId?assemblyChain(route,e.payload.assemblyId):null,id=chain?e.payload.assemblyId:e.id,key=partKey(route.id,id);if(pieces.has(key))return pieces.get(key);
  let piece=null;const p=e.ports||{},n=name=>p[name]&&routeNode(route,p[name]);
  if(chain&&!chain.terminal){
   const ids=[...chain.rows.map(x=>x.ports.runIn),chain.outlet],pts=ids.map(x=>routeNode(route,x));
   if(pts.every(Boolean)){const middle=chain.rows.findIndex(x=>/VALVE$/.test(x.payload.assemblyRole||'')||/BLANK/.test(x.payload.assemblyRole||'')),i=middle<0?Math.floor(chain.rows.length/2):middle;piece={type:'SET',chain,ids,pts,ref:mid(pts[i],pts[i+1]),strong:false,middle:i};}
  }else if(chain){
   // A line closed by a flange, a gasket and a blind. The gasket face stays.
   const ids=chain.rows.map(x=>x.ports.runIn),pts=ids.map(x=>routeNode(route,x));if(pts.length>1&&pts.every(Boolean))piece={type:'BLIND_SET',chain,ids,pts,ref:pts[1],strong:false,middle:chain.rows.length-1};
  }else if(e.closure&&n('runIn'))piece={type:'END',ids:[p.runIn],pts:[n('runIn')],ref:n('runIn'),strong:false};
  else if(e.type==='ELBOW'&&n('runIn')&&n('runOut')&&n('center'))piece={type:'ELBOW',ids:[p.runIn,p.runOut,p.center],pts:[n('runIn'),n('runOut'),n('center')],ref:n('center'),strong:true};
  else if(e.type==='TEE'&&n('runIn')&&n('runOut')&&n('branch'))piece={type:'TEE',ids:[p.runIn,p.runOut,p.branch],pts:[n('runIn'),n('runOut'),n('branch')],ref:mid(n('runIn'),n('runOut')),strong:true};
  else if(e.type==='OLET'&&e.anchor?.segmentId&&n('runOut')){const s=routeSegment(route,e.anchor.segmentId),a=s&&routeNode(route,s.from),b=s&&routeNode(route,s.to);if(a&&b)piece={type:'OLET',ids:[p.runOut],pts:[n('runOut')],ref:add(a,sub(b,a),e.anchor.fraction),strong:true,host:s.id};}
  else if(n('runIn')&&n('runOut')){
   const face=e.type==='FLANGE'?e.payload?.flangeMatingFace==='EP1'?'runIn':e.payload?.flangeMatingFace==='EP2'?'runOut':['runIn','runOut'].find(k=>!spans(at(route.id,p[k])).some(s=>isPipe(s.segment)))??null:null;
   piece={type:e.type,ids:[p.runIn,p.runOut],pts:[n('runIn'),n('runOut')],ref:face?n(face):mid(n('runIn'),n('runOut')),face,strong:false};
  }
  if(!piece)return null;
  Object.assign(piece,{key,routeId:route.id,id,record:e,rows:chain?.rows??[e],groups:piece.ids.map(x=>at(route.id,x)),locked:(chain?.rows??[e]).some(held)});pieces.set(key,piece);return piece;
 }
 /** Pieces with a port at this point. */
 const piecesAt=g=>{const out=new Set();for(const [rid,nid] of g.ports){const r=records.get(rid),d=routeDependencies(r);for(const id of d.byNode.get(nid)||[]){const piece=make(r,r.engineering[d.attachments.get(id)]);if(piece)out.add(piece);}}
  for(const c of bound.get(g.id)||[]){const key=partKey('',c.id);if(!pieces.has(key)){const piece=componentPiece(c,(r,n)=>records.get(r)&&point(r,n));if(piece)Object.assign(piece,{key,routeId:'',id:c.id,component:c,groups:piece.refs.map(r=>at(r.routeId,r.nodeId)),locked:held(c)});pieces.set(key,piece);}const piece=pieces.get(key);if(piece)out.add(piece);}
  return [...out];};
 return {records,at,point,spans,piecesAt,components:bound,
  pieceOf(routeId,id){if(!routeId){const c=components.find(c=>c.id===id),r=c&&fittingRefs(c)[0];return r?piecesAt(at(r.routeId,r.nodeId)).find(x=>x.component===c)??null:null;}const r=records.get(routeId),e=r&&r.engineering?.[routeDependencies(r).attachments.get(id)];return e?make(r,e):null;}};
}

/** Offsets of the ports from the reference point of a piece with its new record. A held end stays where it is. */
function newOffsets(piece,edit,hostRadius){
 const r=rawOffsets(piece,edit,hostRadius),h=edit?.hold;if(h===undefined||!r.offsets)return r;
 const k=sub(sub(piece.pts[h],piece.ref),r.offsets[h]);return {...r,offsets:r.offsets.map(o=>add(o,k))};
}
function rawOffsets(piece,edit,hostRadius){
 const from=i=>sub(piece.pts[i],piece.ref),row=edit?.row,old=piece.pts.map((_,i)=>from(i));
 if(piece.type==='OLET'){const n=unit(old[0]),was=hostRadius.before,now=hostRadius.after,rise=mag(old[0])-was;if(!n||!(now>0)||!(was>0))return {offsets:old};return {offsets:[add(ZERO,n,now+(edit?.riseMm??rise))]};}
 if(!edit||piece.type==='END')return {offsets:old};
 if(piece.type==='BLIND_SET'){const u=unit(sub(piece.pts[1],piece.pts[0])),parts=edit.layout?.parts;if(!parts?.length)return {problem:edit.layout?.warnings?.[0]||'its new parts do not fit together'};let s=-parts[0].payload.length;return {offsets:parts.map((x,i)=>{const at=s;s+=parts[i].payload.length;return add(ZERO,u,at);})};}
 if(piece.type==='ELBOW'){const a=unit(old[0]),b=unit(old[1]);if(!a||!b)return {problem:'its corner is not between two pipes'};const angle=180-Math.acos(Math.max(-1,Math.min(1,dot(a,b))))*180/Math.PI,t=elbowTangent(row,angle);return t>0?{offsets:[add(ZERO,a,t),add(ZERO,b,t),ZERO],angle,tangent:t}:{problem:'the catalogue gives no centre to end length'};}
 const axis=unit(sub(piece.pts[1],piece.pts[0]));if(!axis)return {problem:'its two ends are at the same point'};
 if(piece.type==='TEE'){const branch=unit(from(2));if(!branch||!(row.length>0)||!(row.branchCenterToEnd>0))return {problem:'the catalogue gives no tee lengths'};// On a sloping header the branch pipe is a little off the branch axis: the end slides along its pipe, which stays straight.
  const along=piece.branchWay&&dot(piece.branchWay,branch)>.998?piece.branchWay:branch;return {offsets:[add(ZERO,axis,-row.length/2),add(ZERO,axis,row.length/2),add(old[2],along,row.branchCenterToEnd-mag(old[2])),...old.slice(3)]};}
 if(piece.type==='SET'){
  if(edit.target.reason)return {problem:edit.target.reason};
  const lengths=edit.target.parts.map(p=>mag(sub(p.ep2,p.ep1))),whole=unit(sub(piece.pts.at(-1),piece.pts[0])),before=lengths.slice(0,piece.middle).reduce((a,b)=>a+b,0)+lengths[piece.middle]/2;let s=-before;
  return {offsets:[s,...lengths.map(l=>s+=l)].map(v=>add(ZERO,whole,v))};
 }
 const length=piece.type==='GASKET'?mag(sub(piece.pts[1],piece.pts[0])):Number(row.length??row.faceToFaceMm);
 if(!(length>0))return {problem:'the catalogue gives no length'};
 if(piece.type==='REDUCER'&&/ECC/i.test(row.subtype||'')){
  if(edit.flip)return {problem:'turn the eccentric reducer first, its large end changes side'};
  const u=unit(piece.record?.payload?.reducerAxis||axis),side=sub(sub(piece.pts[1],piece.pts[0]),add(ZERO,u,dot(sub(piece.pts[1],piece.pts[0]),u))),radial=unit(side)||(edit.direction&&unit(edit.direction));
  if(!radial)return {problem:'the flat side of the eccentric reducer is not known'};
  const whole=add(add(ZERO,u,length),radial,(row.odMm-row.reducerSmallOdMm)/2);return {offsets:[add(ZERO,whole,-.5),add(ZERO,whole,.5)],axis:u,radial};
 }
 if(piece.face){const other=piece.face==='runIn'?1:0,sign=other?1:-1;return {offsets:other?[ZERO,add(ZERO,axis,sign*length)]:[add(ZERO,axis,sign*length),ZERO]};}
 return {offsets:[add(ZERO,axis,-length/2),add(ZERO,axis,length/2)]};
}

/** Where every point goes. Clusters of parts that touch are placed from their corners outwards. */
function place(net,changed,offsetsOf,shiftOf){
 const next=new Map(),seen=new Set(),conflicts=[];
 for(const start of changed){
  if(seen.has(start))continue;
  const cluster=[start];seen.add(start);
  for(const piece of cluster)for(const g of piece.groups)for(const other of net.piecesAt(g))if(!seen.has(other)){seen.add(other);cluster.push(other);}
  const strong=cluster.filter(p=>p.strong||p.locked),anchors=strong.length?strong:[cluster.find(p=>p.type==='SET')||cluster.find(p=>p.type==='VALVE')||cluster.find(p=>p.face)||start],placed=new Map();
  for(const anchor of anchors){
   if(placed.has(anchor))continue;
   const queue=[[anchor,add(anchor.ref,shiftOf(anchor))]];placed.set(anchor,queue[0][1]);
   for(const [piece,ref] of queue)piece.groups.forEach((g,i)=>{
    const p=add(ref,offsetsOf(piece)[i]),old=next.get(g.id);if(old&&mag(sub(old,p))>1e-5){conflicts.push(piece);return;}next.set(g.id,p);
    for(const other of net.piecesAt(g)){if(other===piece)continue;const j=other.groups.findIndex(x=>x.id===g.id),r=add(p,offsetsOf(other)[j],-1),was=placed.get(other);
     if(was){if(mag(sub(was,r))>1e-5)conflicts.push(other);continue;}
     if(other.strong&&mag(sub(r,add(other.ref,shiftOf(other))))>1e-5){conflicts.push(other);continue;}
     placed.set(other,r);queue.push([other,r]);}
   });
  }
 }
 return {next,conflicts:[...new Set(conflicts)]};
}
/** Corners with no pipe between them: let the connected network take the difference. Supports do not hold a pipe back. */
function solve(net,{originals,components,links},changed,offsetsOf,rootId){
 const plain=originals.map(r=>r.engineering?.some(e=>e.type==='SUPPORT')?{...r,engineering:r.engineering.filter(e=>e.type!=='SUPPORT')}:r),relative=[],exclude=new Set(),key=(p,i)=>partKey(p.component?p.refs[i].routeId:p.routeId,p.component?p.refs[i].nodeId:p.ids[i]);
 for(const piece of changed){if(piece.type==='OLET'||piece.component)return {reason:'the corners next to it have no pipe between them'};
  for(const e of piece.rows)exclude.add(partKey(piece.routeId,e.id));const o=offsetsOf(piece);for(let i=1;i<piece.pts.length;i++)relative.push({a:key(piece,0),b:key(piece,i),delta:sub(sub(o[i],o[0]),sub(piece.pts[i],piece.pts[0]))});}
 const fit=preparePrescribedSpanEdit({originals:plain,components:components.filter(c=>c.type!=='SUPPORT'),connections:links,localConnections:links,rootId,prescribed:new Map(),relative,excludeFittings:exclude});
 if(fit.warnings.length)return {reason:fit.warnings.join('; ').replace('; original geometry retained','')};
 const next=new Map();for(const r of fit.routes){const old=net.records.get(r.id);r.nodes.forEach((n,i)=>{if(mag(sub(n,old.nodes[i]))>1e-9)next.set(net.at(r.id,n.id).id,xyz(n));});}
 return {next};
}

export function changePartsGeometry(capture){
 const {command,originals,components=[]}=capture,links=capture.localConnections??capture.connections??[],net=partNetwork({originals,components,links}),problems=[],edits=new Map(),pipeEdits=new Map();
 for(const e of command.edits||[])(e.component==='PIPE'?pipeEdits:edits).set(partKey(e.routeId||'',e.assembly?e.assemblyId:e.id),e);
 // New pipes first: a set and an outlet read the pipe that they sit on.
 const routes=new Map(originals.map(r=>[r.id,r])),byRoute=new Map();
 for(const e of pipeEdits.values()){if(!byRoute.has(e.routeId))byRoute.set(e.routeId,new Map());byRoute.get(e.routeId).set(e.id,e);}
 for(const [id,list] of byRoute){
  const r=routes.get(id),idx=r&&routeDependencies(r);
  for(const [sid,e] of list){
   const s=r?.segments[idx.segments.get(sid)];
   if(!isPipe(s)||s.fixed||s.locked||s.properties?.fixed||s.properties?.locked)problems.push({parts:[{routeId:id,id:sid}],kind:'locked',text:s?'the pipe is locked':'the pipe span is missing'});
   else if(command.reconcileOutsideDiameters&&!exactOdAssignmentStillValid(r,s,e.row))
    problems.push({parts:[{routeId:id,id:sid}],kind:'record',text:'The missing OD or its exact source section changed'});
  }
  if(r)routes.set(id,{...r,segments:r.segments.map(s=>{const e=list.get(s.id);return e?{...s,properties:pipeCatalogueProperties(s.properties,e.row,{classManaged:Boolean(command.spec?.specId||r.specTemplateId)})}:s;})});
 }
 if(problems.length)return {problems,routes:[],components:[],net,moved:false};
 if(command.reconcileOutsideDiameters){
  const fitted=reconcileClassPipeEdits(routes,net.records,links,[...pipeEdits.values()],{authoredBaseline:true,checkOnly:true});
  if(fitted.rejected.length)return {problems:fitted.rejected.map((e,i)=>({parts:[e],kind:'fit',text:fitted.warnings[i]})),routes:[],components:[],net,moved:false};
 }
 const changed=[],offsets=new Map(),details=new Map();
 const radius=piece=>{const r=net.records.get(piece.routeId),d=routeDependencies(r),i=d.segments.get(piece.host);return {before:effectivePipeSpecification(r,r.segments[i]).odMm/2,after:effectivePipeSpecification(routes.get(r.id),routes.get(r.id).segments[i]).odMm/2};};
 const offsetsOf=piece=>{let o=offsets.get(piece);if(!o){const edit=edits.get(piece.key),r=newOffsets(piece,edit,piece.type==='OLET'?radius(piece):null);if(r.problem)problems.push({parts:[partRef(piece)],kind:'record',text:r.problem});details.set(piece,r);offsets.set(piece,o=r.offsets??piece.pts.map(p=>sub(p,piece.ref)));}return o;};
 for(const [k,e] of edits){
  const piece=net.pieceOf(e.routeId||'',e.id);if(!piece){problems.push({parts:[{routeId:e.routeId||'',id:e.id}],kind:'ports',text:'it is not joined to a pipe'});continue;}
  if(piece.locked){problems.push({parts:[partRef(piece)],kind:'locked',text:'it is locked'});continue;}
  if(e.assembly&&piece.type==='SET')e.target=assemblyRelativeTarget(routes.get(e.routeId),{id:e.id,assembly:e.assembly});
  else if(e.assembly)e.layout=flangedAssemblyLayout({...e.assembly,assemblyId:piece.id,a:xyz(add(piece.pts[0],sub(piece.pts[0],piece.pts[1]),20)),b:xyz(piece.pts.at(-1))});
  if(!edits.has(piece.key))edits.set(piece.key,e);changed.push(piece);
  if(piece.type==='TEE'){const s=net.spans(piece.groups[2]).find(x=>isPipe(x.segment));piece.branchWay=s?unit(sub(net.point(s.route.id,s.segment.from===s.nodeId?s.segment.to:s.segment.from),net.point(s.route.id,s.nodeId))):null;}
 }
 for(const [rid,list] of byRoute){const r=net.records.get(rid),d=routeDependencies(r);for(const sid of list.keys())for(const id of d.bySegment.get(sid)||[]){const e=r.engineering[d.attachments.get(id)];if(e.type==='OLET'){const piece=net.pieceOf(rid,id);if(piece&&!changed.includes(piece))changed.push(piece);}}}
 const slides=[];for(const p of command.moveParts||[]){const piece=net.pieceOf(p.routeId||'',p.id);if(!piece||piece.locked){problems.push({parts:[p],kind:piece?'locked':'ports',text:piece?'it is locked':'it is not joined to a pipe'});continue;}slides.push(piece.key);if(!changed.includes(piece))changed.push(piece);}
 for(const piece of changed)offsetsOf(piece);
 const shift=command.shift,shifted=new Set([...slides,...(command.shiftParts||[]).map(p=>partKey(p.routeId||'',p.id))]),shiftOf=piece=>shift&&shifted.has(piece.key)?shift:ZERO;
 let {next,conflicts}=place(net,changed,offsetsOf,shiftOf),moved=false;
 if(conflicts.length&&!problems.length){const solved=solve(net,{originals,components,links},changed,offsetsOf,command.routeId);if(solved.next){next=solved.next;moved=true;}else problems.push({parts:conflicts.slice(0,3).map(partRef),kind:'room',text:solved.reason});}
 if(shift){
  // Ends of the pipe with nothing on them go along. A pipe in the direction of the shift takes it up in its length.
  const own=new Set((command.shiftPipes||[]).map(p=>partKey(p.routeId,p.id))),along=unit(shift),upright=(r,s)=>Math.abs(dot(unit(sub(net.point(r.id,s.to),net.point(r.id,s.from)))||ZERO,along))>.9999;
  for(const p of command.shiftPipes||[]){const r=net.records.get(p.routeId),s=r?.segments.find(x=>x.id===p.id);if(!s||upright(r,s))continue;
   for(const nid of [s.from,s.to]){const g=net.at(r.id,nid);if(next.has(g.id)||net.piecesAt(g).length||net.spans(g).some(x=>!own.has(partKey(x.route.id,x.segment.id))&&!upright(x.route,x.segment)))continue;next.set(g.id,add(net.point(r.id,nid),shift));}}
 }
 for(const [id,p] of [...next])if(mag(sub(p,net.point(...JSON.parse(id))))<=1e-9)next.delete(id);
 // Every pipe must keep its direction and some length.
 const touched=new Map(),spans=new Map(),where=(rid,nid)=>next.get(net.at(rid,nid).id)??net.point(rid,nid);
 for(const id of next.keys()){const g=net.at(...JSON.parse(id));
  for(const [rid,nid] of g.ports){const node=net.point(rid,nid);if(node.fixed||node.locked)problems.push({parts:[{routeId:rid,id:nid}],kind:'locked',text:'an end is locked'});if(!touched.has(rid))touched.set(rid,new Set());touched.get(rid).add(nid);}
  for(const c of net.components.get(id)||[])if(/NOZZLE|EQUIPMENT/i.test(c.type))problems.push({parts:[{routeId:'',id:c.id}],kind:'locked',text:'the nozzle holds this end'});
  for(const {route,segment} of net.spans(g))spans.set(partKey(route.id,segment.id),{route,segment});}
 for(const {route,segment} of spans.values()){
  const a=net.point(route.id,segment.from),b=net.point(route.id,segment.to),v=sub(b,a),u=unit(v),w=sub(where(route.id,segment.to),where(route.id,segment.from)),along=u?dot(w,u):0,part={routeId:route.id,id:segment.id};
  if(!u)continue;if(mag(sub(w,add(ZERO,u,along)))>1e-5)problems.push({parts:[part],kind:'direction',text:'it would no longer be straight'});
  else if(along<1)problems.push({parts:[part],kind:'room',text:'needs '+Math.ceil(mag(v)-along)+' mm, '+Math.floor(mag(v))+' available',shortBy:Math.ceil(1-along),available:mag(v)});
 }
 if(problems.length)return {problems,routes:[],components:[],net,moved};
 const result=[];
 for(const route of originals){const r=rebuildRoute(route,routes.get(route.id),{net,touched:touched.get(route.id),where,edits,details,command});if(r!==route)result.push(r);}
 const withAdds=new Map(result.map(r=>[r.id,r])),current=id=>withAdds.get(id)??net.records.get(id);
 for(const d of command.drops||[]){const done=dropReducer(current(d.routeId),d,links);if(done.problem)problems.push({parts:[{routeId:d.routeId,id:d.id}],kind:'room',text:done.problem});else withAdds.set(d.routeId,done.route);}
 for(const reducer of command.adds||[]){const done=insertReducer(current(reducer.routeId),reducer);if(done.problem)problems.push({parts:[{routeId:reducer.routeId,id:reducer.segmentId}],kind:'room',text:done.problem});else withAdds.set(reducer.routeId,done.route);}
 if(problems.length)return {problems,routes:[],components:[],net,moved};
 const after=originals.map(r=>withAdds.get(r.id)??r),changedComponents=new Set(changed.filter(p=>p.component).map(p=>p.component.id)),others=translateBoundFittings(components.filter(c=>!changedComponents.has(c.id)),originals,after);
 for(const [i,route] of after.entries())if(route!==originals[i])problems.push(...classChangeProblems(originals[i],route));
 if(problems.length)return {problems,routes:[],components:[],net,moved};
 if(others.warnings.length)return {problems:others.warnings.map(text=>({parts:[],kind:'ports',text})),routes:[],components:[],net,moved};
 const redefined=changed.filter(p=>p.component&&edits.has(p.key)).map(p=>redefineComponent(p,edits.get(p.key),p.refs.map(r=>xyz(where(r.routeId,r.nodeId))),details.get(p),net.records.get(p.refs[0].routeId)));
 return {problems:[],routes:after.filter((r,i)=>r!==originals[i]),components:[...others.updated,...redefined],net,moved,after};
}
const isSet=piece=>/SET$/.test(piece.type);
export const partRef=piece=>({routeId:piece.routeId,id:isSet(piece)?piece.rows[piece.middle].id:piece.id,...(isSet(piece)?{assemblyId:piece.id}:{})});

/** One route with its new points, records and stations. */
function rebuildRoute(old,route,{net,touched,where,edits,details,command}){
 const d=routeDependencies(old),spec=command.spec?.routeIds?.includes(old.id),supports=new Map((command.supports||[]).filter(s=>s.routeId===old.id).map(s=>[s.id,s]));
 const own=(old.engineering||[]).some(e=>edits.has(partKey(old.id,e.payload?.assemblyId??e.id))||edits.has(partKey(old.id,e.id)));
 if(route===old&&!touched&&!spec&&!supports.size&&!own)return old;
 let next=route;const at=id=>touched?.has(id)?{...old.nodes[d.nodes.get(id)],...where(old.id,id)}:old.nodes[d.nodes.get(id)];
 if(touched)next={...next,nodes:old.nodes.map(n=>touched.has(n.id)?at(n.id):n),segments:next.segments.map(s=>{if(!touched.has(s.from)&&!touched.has(s.to))return s;const orientation=classifySegmentOrientation(at(s.from),at(s.to));return orientation===s.orientation?s:{...s,orientation};})};
 if(old.engineering?.length){
  const done=new Map();
  const engineering=next.engineering.map(e=>{
   const piece=e.ports||e.type==='OLET'?net.pieceOf(old.id,e.id):null,edit=piece&&edits.get(piece.key);
   if(edit?.assembly){if(!done.has(piece.key))done.set(piece.key,assemblyRecords(old,piece,edit,at));return done.get(piece.key)[piece.rows.findIndex(x=>x.id===e.id)];}
   if(edit)return newRecord(old,e,edit,details.get(piece),at);
   if(e.anchor?.segmentId)return restation(old,e,d,at,supports.get(e.id));
   if(touched&&Object.values(e.ports||{}).some(id=>touched.has(id)))return follow(e,sub(at(e.ports.runIn??e.ports.runOut),old.nodes[d.nodes.get(e.ports.runIn??e.ports.runOut)]));
   return e;
  });
  if(engineering.some((e,i)=>e!==next.engineering[i]))next={...next,engineering};
 }
 if(spec){
  const s=command.spec;next=s.specId?assignSpecification(next,{id:s.specId,revision:s.revision,values:s.values},{retain:true}):copyRouteForProperty(next);
  if(s.specId&&s.values.rating&&next.spec.rating!==s.values.rating){next.specOverrides={...next.specOverrides,rating:s.values.rating};next.spec={...next.spec,rating:s.values.rating};}
  for(const k of ['size','schedule','rating'])if(s[k]!==undefined&&s[k]!==next.spec?.[k])setRouteSpecificationProperty(next,k,s[k]);
 }
 return next;
}
const follow=(e,by)=>{
 if(mag(by)<=EPS)return e;const p=q=>q&&[q.x,q.y,q.z].every(Number.isFinite)?{...q,...add(q,by)}:q,next={...e,lastPoint:p(e.lastPoint),payload:{...e.payload}};
 for(const k of ['point','origin','ep1','ep2','cp','bp','supportCoord','center'])if(next.payload[k])next.payload[k]=p(next.payload[k]);return next;
};
/** A support or an outlet keeps its place in space, so its station along the pipe is worked out again. */
function restation(route,e,d,at,answer){
 const s=route.segments[d.segments.get(e.anchor.segmentId)];if(!s)return e;
 const a0=route.nodes[d.nodes.get(s.from)],b0=route.nodes[d.nodes.get(s.to)],a=at(s.from),b=at(s.to);let next=e;
 if(a!==a0||b!==b0){
  const p=add(a0,sub(b0,a0),e.anchor.fraction),v=sub(b,a),L=mag(v),f=dot(sub(p,a),v)/(L*L),inside=Math.max(0,Math.min(1,f)),point=add(a,v,inside),off=e.anchor.offsetMm;
  next={...e,anchor:{...e.anchor,fraction:inside}};
  // Its point is written again only when it really moved, so that it does not drift by rounding.
  if(mag(sub(point,p))>1e-6)Object.assign(next,{lastPoint:{...e.lastPoint,...(off?add(point,off):point)},...(e.payload?.point?{payload:{...e.payload,point:{...e.payload.point,...(off?add(point,off):point)}}}:{})});
  if(Math.abs(f-inside)*L>.5)next.warning='Moved '+Math.round(Math.abs(f-inside)*L)+' mm along the line, because a fitting now covers its old place';
 }
 return answer?{...next,payload:{...next.payload,madeForSize:answer.size}}:next;
}
function newRecord(route,e,edit,detail,at){
 const row=edit.row,prior=withoutDimensions(e.payload),payload={...prior,...catalogueOccurrencePayload(row),...(prior.custom?{custom:prior.custom}:{}),id:e.id,component:e.type,routeId:route.id},properties=e.properties&&withoutDimensions(e.properties);
 const next={...e,payload,...(properties?{properties}:{}),geometryStatus:'SPAN_MATCHED'};for(const k of ['warning','teeCatalogueReference'])delete next[k];
 if(e.type==='ELBOW'){const radians=detail.angle*Math.PI/180;Object.assign(payload,{radiusMm:detail.tangent/Math.tan(radians/2),angle:detail.angle,centerToEnd:detail.tangent,length:detail.tangent/Math.tan(radians/2)*radians,requestedAngle:e.payload.requestedAngle??null,requestedDirection:e.payload.requestedDirection??null});next.lastPoint={...e.lastPoint,...xyz(at(e.ports.center))};return next;}
 if(e.type==='OLET'){Object.assign(payload,edit.outlet||{});return restation(route,next,routeDependencies(route),at);}
 if(e.closure){const length=row.length??row.endFittingLengthMm??row.flangeThicknessMm;Object.assign(payload,{length,flangeThicknessMm:row.flangeThicknessMm??length});return {...next,geometryStatus:'CLOSED_END',lastPoint:{...e.lastPoint,...xyz(at(e.ports.runIn))},closure:{...e.closure,thicknessMm:length},placement:{...e.placement,nominalLengthMm:length,installedLengthMm:length}};}
 if(edit.flip)next.ports={...e.ports,runIn:e.ports.runOut,runOut:e.ports.runIn};
 const a=at(next.ports.runIn),b=at(next.ports.runOut),installed=mag(sub(b,a));next.lastPoint={...e.lastPoint,...mid(a,b)};next.placement={mode:'change',nominalLengthMm:installed,installedLengthMm:installed};
 if(e.type==='TEE')payload.branchLength=row.branchCenterToEnd;
 if(e.type==='REDUCER'&&detail.radial)Object.assign(payload,{reducerAxis:detail.axis,eccentricDirection:detail.radial});
 if(e.type==='FLANGE')for(const k of ['flangeMatingFace','flangeBoltClockDeg','fittingRadialReference'])if(e.payload[k]!==undefined)payload[k]=e.payload[k];
 if(e.type==='GASKET'){payload.gasketThicknessMm=e.payload.gasketThicknessMm;payload.length=installed;payload.catalogueOverrides={gasketThicknessMm:e.payload.gasketThicknessMm};}
 return next;
}
function assemblyRecords(route,piece,edit,at){
 const last=piece.rows.length-1;
 return (edit.target||edit.layout).parts.map((part,i)=>{
  const old=piece.rows[i],blind=piece.type==='BLIND_SET'&&i===last,a=at(piece.ids[i]),b=blind?a:at(piece.ids[i+1]),{warning,...rest}=old,keep=withoutDimensions(old.payload);
  return {...rest,payload:{...keep,...part.payload,id:old.id,assemblyId:old.payload.assemblyId,assemblyRole:old.payload.assemblyRole,assemblyKind:old.payload.assemblyKind,routeId:route.id},lastPoint:{...old.lastPoint,...mid(a,b)},geometryStatus:blind?'CLOSED_END':'SPAN_MATCHED',...(blind?{closure:{...old.closure,thicknessMm:part.payload.length}}:{}),placement:{mode:'change',nominalLengthMm:part.payload.length,installedLengthMm:part.payload.length}};
 });
}
/** A reducer between a pipe and the part at its end. The end of the line stays; the pipe gets shorter. */
export function insertReducer(route,{id,nodeId,segmentId,end,large,row,direction}){
 const i=route.segments.findIndex(s=>s.id===segmentId),s=route.segments[i];if(!s)return {problem:'the pipe is no longer there'};
 const node=x=>route.nodes.find(n=>n.id===x),near=node(s[end]),far=node(s[end==='from'?'to':'from']),v=sub(far,near),L=mag(v),u=unit(v),length=row.length;
 if(!(length>0))return {problem:'the catalogue gives no reducer length'};if(L-length<1)return {problem:'needs '+Math.ceil(length)+' mm, '+Math.floor(L)+' available'};
 const p=add(near,u,length),fresh={...createRouteNode(nodeId,p.x,p.y,p.z),...(near.elevationBasis?{elevationBasis:near.elevationBasis}:{})},segments=route.segments.slice();
 segments[i]={...s,[end]:fresh.id};const nodes=route.nodes.slice();nodes.splice(Math.max(1,nodes.length-1),0,fresh);
 const inner=large==='inward',ports=inner?{runIn:fresh.id,runOut:near.id}:{runIn:near.id,runOut:fresh.id};
 const record={id,type:'REDUCER',anchor:null,ports,payload:{...catalogueOccurrencePayload(row),id,component:'REDUCER',routeId:route.id,...(direction?{eccentricDirection:direction}:{})},lastPoint:mid(near,p),geometryStatus:'SPAN_MATCHED',placement:{mode:'change',nominalLengthMm:length,installedLengthMm:length}};
 const engineering=(route.engineering||[]).map(e=>{if(e.anchor?.segmentId!==segmentId)return e;const from=e.anchor.fraction*L,station=end==='from'?from-length:from,rest=L-length,f=Math.max(0,Math.min(1,station/rest));return {...e,anchor:{...e.anchor,fraction:f}};});
 return {route:{...route,nodes,segments,engineering:[...engineering,record]}};
}

/** A reducer with the same size on both sides is not needed: the pipe beside it closes the gap. */
export function dropReducer(route,{id},links=[]){
 const e=route.engineering.find(x=>x.id===id),tied=n=>links.some(l=>[l.a,l.b].some(r=>r.routeId===route.id&&r.nodeId===n))||route.engineering.some(x=>x!==e&&Object.values(x.ports||{}).includes(n)),node=x=>route.nodes.find(n=>n.id===x);
 for(const [keep,gone] of [[e.ports.runIn,e.ports.runOut],[e.ports.runOut,e.ports.runIn]]){
  const spans=route.segments.filter(s=>s.from===gone||s.to===gone),s=spans[0];if(tied(gone)||spans.length!==1||!isPipe(s))continue;
  const end=s.from===gone?'from':'to',far=node(s[end==='from'?'to':'from']),v=sub(node(gone),far),w=sub(node(keep),far),u=unit(v),L=mag(v),along=u?dot(w,u):0;if(!u||mag(sub(w,add(ZERO,u,along)))>1e-3||along<L)continue;
  const engineering=route.engineering.filter(x=>x!==e).map(x=>x.anchor?.segmentId===s.id?{...x,anchor:{...x.anchor,fraction:end==='from'?(x.anchor.fraction*L+along-L)/along:x.anchor.fraction*L/along}}:x);
  return {route:{...route,nodes:route.nodes.filter(n=>n.id!==gone),segments:route.segments.map(x=>x===s?{...s,[end]:keep}:x),engineering}};
 }
 return {problem:'it has the same size on both sides now, and no pipe beside it can close the gap'};
}

/** The network transaction for a change. A change that does not fit leaves everything as it was. */
export function prepareChangeParts(capture){
 if(capture.command.unresolvedChoices?.length)return {kind:'network',routes:[],components:[],connections:capture.connections,warnings:capture.command.unresolvedChoices};
 const {connections}=capture,r=changePartsGeometry(capture);
 return {kind:'network',routes:r.routes,components:r.components,connections,warnings:[...(r.problems||[]).map(p=>[p.parts.map(x=>[x.routeId,x.id].filter(Boolean).join('/')).join(', '),p.text].filter(Boolean).join(': ')),...(r.problems.length?[]:capture.command.notes||[])]};
}
registerNetworkOperation('changeParts',prepareChangeParts);
