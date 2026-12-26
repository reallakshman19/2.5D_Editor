// Plan a change of size, schedule, pressure class, piping class or type for pipes and fittings.
// The before/after list, the command bar, macros and the tests all use this plan:
//   rows    what follows by itself (OK), what is new (ADD) and what needs a choice (ASK)
//   command one network command, so one undo step
// The geometry is in part-change-geometry.js, the choice of catalogue records in part-change-records.js.
import {captureNetworkTransaction} from './network-transaction.js';
import {changePartsGeometry,partNetwork,partKey,partRef} from './part-change-geometry.js';
import {createRecordFinder,classFields,dnText} from './part-change-records.js';
import {changeRows,problemRows} from './part-change-rows.js';
import {effectivePipeSpecification} from './connected-pipe-specification.js';
import {routeRecords} from './network-record-index.js';
import {routeLineNumber} from './line-number.js';
import {nominalForOd} from './reducer-downstream-resize.js';
import {catalogueOccurrencePayload} from './catalogue-authoring.js';
import {isSteelRoute} from './steel-member-edit.js';
import {routeDependencies,routeNode} from './route-dependencies.js';
export const CHANGE_SCOPES=['PARTS','TO_REDUCER','LINE','CLASS'];
const isPipe=s=>!s.kind||s.kind==='PIPE',present=v=>v!==null&&v!==undefined&&v!=='',held=o=>Boolean(o?.fixed||o?.locked||o?.payload?.fixed||o?.payload?.locked);
const uid=()=>globalThis.crypto?.randomUUID?.()||'part-'+Date.now()+'-'+Math.random();
const BW=['ELBOW','TEE','REDUCER','CAP'],typeOf=(e)=>e.type==='FLANGE'||e.type!=='CAP'?e.type:'CAP';

/** The lines that a change looks at. */
export function linesInScope(model,parts,scope){
 const routes=routeRecords(model.routes),byComponent=new Map((model.components||[]).map(c=>[c.id,c])),roots=new Set();
 for(const p of parts){if(p.routeId)roots.add(p.routeId);else{const c=byComponent.get(p.id),r=Object.values(c?.metadata?.portRefs||{})[0]?.routeId||c?.attributes?.ROUTE_ID;if(r)roots.add(r);}}
 const own=[...roots].map(id=>routes.get(id)).filter(r=>r&&!isSteelRoute(r));
 if(scope==='LINE'){const lines=new Set(own.map(routeLineNumber).filter(Boolean));return model.routes.filter(r=>!isSteelRoute(r)&&(roots.has(r.id)||lines.has(routeLineNumber(r))));}
 if(scope==='CLASS'){const classes=new Set(own.map(r=>r.specTemplateId).filter(Boolean));return model.routes.filter(r=>!isSteelRoute(r)&&(roots.has(r.id)||classes.has(r.specTemplateId)));}
 return own;
}
/** The values that name a catalogue record, read from the part and from its present record. */
function identity(e,records){
 const p=e.payload||{},type=typeOf(e),row=present(p.catalogueRecordId)?records.byId(type,p.catalogueRecordId):null,v=k=>present(row?.[k])?row[k]:p[k];
 const q={component:type,size:dnText(v('size')),subtype:v('subtype'),endType:v('endType'),standard:row?.standard};
 if(type==='ELBOW'){const angle=Number(p.angle??row?.angle);q.angle=Math.abs(angle-Math.round(angle))<.01?Math.round(angle):angle;}
 if(BW.includes(type))q.schedule=v('schedule');
 if(type==='TEE'||type==='REDUCER')q.branchSize=dnText(v('branchSize'));
 if(type==='REDUCER'){q.smallSchedule=v('smallSchedule')||q.schedule;if(!q.size)q.size=nominalForOd(p.odMm)?.size||'';if(!q.branchSize)q.branchSize=nominalForOd(p.reducerSmallOdMm)?.size||'';}
 if(['VALVE','FLANGE','GASKET','LINE_BLANK'].includes(type)){q.rating=v('rating');q.facing=v('facing');}
 if(type==='OLET')Object.assign(q,{size:dnText(p.outletSource?.size??v('size')??p.branchSize),oletScheduleOrRating:p.outletSource?.oletScheduleOrRating??v('oletScheduleOrRating')});
 return q;
}

export async function planPartChange(model,{parts=[],scope='PARTS',to={},keep='CENTRE'}={},resolver,{answers={}}={}){
 if(!parts.length)throw Error('Pick a pipe or a fitting first');
 const lines=linesInScope(model,parts,scope);if(!lines.length)throw Error('The picked parts do not belong to a pipe line');
 const spec=to.specId?(model.specifications||[]).find(s=>s.id===to.specId):null;if(to.specId&&!spec)throw Error('The class '+to.specId+' is not in this project');
 const records=createRecordFinder(resolver);
 await records.prepare(['FITTING','REDUCER','VALVE','FLANGE','GASKET','LINE_BLANK','OLET'].map(f=>f==='FITTING'?'ELBOW':f));
 const base={type:'changeParts',routeId:lines[0].id,routeIds:lines.map(r=>r.id)},capture=captureNetworkTransaction({model},base),net=partNetwork({originals:capture.originals,components:capture.components,links:capture.localConnections});
 const plan={model,net,records,spec,to:{...to,size:dnText(to.size)},answers,lines,scope,keep,pipes:new Map(),pieces:new Map(),supports:[],asks:[],adds:[],drops:[],edits:[]};
 collect(plan,parts);
 decideSizes(plan);
 for(const p of plan.pipes.values())pipeRecord(plan,p);
 for(const p of plan.pieces.values())pieceRecord(plan,p);
 if(plan.to.size)joints(plan);
 supports(plan);
 const command={...base,edits:plan.edits,adds:plan.adds,drops:plan.drops,supports:plan.supports.filter(s=>s.size).map(({routeId,id,size})=>({routeId,id,size})),...(specOf(plan)),...(keep==='BOTTOM'?bottomShift(plan):{}),notes:[]};
 const geometry=changePartsGeometry({...capture,command:structuredClone(command)}),rows=[...changeRows(plan,geometry),...problemRows(plan,geometry)];
 command.notes=rows.filter(r=>r.note).map(r=>r.note);
 const unresolved=rows.filter(r=>r.status==='STOP'||r.status==='ASK'&&!r.answer);
 if(unresolved.length)command.unresolvedChoices=unresolved.map(row=>row.what+' · '+row.change);
 const nothing=!command.edits.length&&!command.adds.length&&!command.drops.length&&!command.spec;
 const affected=geometry.routes.map(r=>r.id),scoped=new Set(lines.map(r=>r.id));
 const waiting=new Set(unresolved.flatMap(r=>r.parts.map(p=>partKey(p.routeId||'',p.id))));
 const changed=[...plan.pipes.values(),...plan.pieces.values()].filter(p=>p.changed||p.dropped).length;
 const matched=[...plan.pipes.values(),...plan.pieces.values()].filter(p=>!p.follows).length;
 const impact={matched,changed,unchanged:Math.max(0,plan.pipes.size+plan.pieces.size-changed-waiting.size),
  waiting:waiting.size,dependentRoutes:affected.filter(id=>!scoped.has(id)),affectedRoutes:affected};
 return {rows,command,impact,moved:geometry.moved,problems:geometry.problems,blocked:Boolean(unresolved.length)||nothing,nothing,
  totals:totals(plan,geometry),after:geometry.routes,components:geometry.components||[],lines:lines.map(r=>r.id)};
}

/** Every pipe and fitting that the scope covers. */
export function collect(plan,parts){
 const {net,lines,scope,to}=plan,picked=new Set(parts.map(p=>partKey(p.routeId||'',p.id))),spans=[],pieces=new Set();
 for(const route of lines){
  for(const s of route.segments)if(isPipe(s))spans.push({route,segment:s,key:partKey(route.id,s.id)});
  for(const e of route.engineering||[]){const piece=net.pieceOf(route.id,e.id);if(piece)pieces.add(piece);}
 }
 const lineIds=new Set(lines.map(r=>r.id));for(const set of net.components.values())for(const c of set){const piece=net.pieceOf('',c.id);if(piece&&piece.refs.some(r=>lineIds.has(r.routeId)))pieces.add(piece);}
 const isPicked=piece=>picked.has(piece.key)||piece.rows.some(e=>picked.has(partKey(piece.routeId,e.id)));
 const info=piece=>{let v=plan.pieces.get(piece);if(!v)v={piece,ends:endSizes(plan,piece)};return v;};
 let chosenSpans=spans.filter(s=>picked.has(s.key)),chosen=[...pieces].filter(isPicked);
 if(!chosenSpans.length&&!chosen.length)throw Error('The picked parts are not pipes or fittings');
 if(scope==='REDUCER_RUN')({spans:chosenSpans,pieces:chosen}=reducerRun(net,chosen));
 const from=new Set([...chosenSpans.map(s=>spanSize(s)),...chosen.flatMap(p=>info(p).ends.map(e=>e.size))].filter(Boolean));plan.from=from;
 if(scope==='TO_REDUCER')({spans:chosenSpans,pieces:chosen}=walk(net,chosenSpans,chosen,info));
 else if(scope!=='PARTS'&&scope!=='REDUCER_RUN'){
  chosenSpans=to.size?spans.filter(s=>from.has(spanSize(s))):spans;
  chosen=[...pieces].filter(p=>!to.size||info(p).ends.some(e=>from.has(e.size)));
 }
 for(const s of chosenSpans)plan.pipes.set(s.key,{...s,size:spanSize(s)});
 for(const p of chosen)plan.pieces.set(p,info(p));
}
// Use small-end incidence even when an earlier edit sized pipes without
// sizing their fittings. Tee branches keep their own authored sizes.
function reducerRun(net,picked){
 const [reducer]=picked;
 if(picked.length!==1||reducer.type!=='REDUCER'||!reducer.groups[1])throw Error('Select a reducer with a physical small-end port');
 const spans=[],pieces=[],seenSpans=new Set(),seenPieces=new Set([reducer]),seenGroups=new Set();
 const owned=p=>p.routeId===reducer.routeId||!p.routeId&&p.refs?.every(ref=>ref.routeId===reducer.routeId);
 let group=reducer.groups[1];
 while(group&&!seenGroups.has(group.id)){
  seenGroups.add(group.id);
  const pipes=net.spans(group).filter(x=>x.route.id===reducer.routeId&&isPipe(x.segment)&&!seenSpans.has(x.segment.id));
  const fittings=net.piecesAt(group).filter(p=>owned(p)&&!seenPieces.has(p)&&p.type!=='OLET');
  if(pipes.length+fittings.length>1)throw Error('Downstream run branches ambiguously; select spans and fittings in Change');
  if(pipes.length){
   const {route,segment,nodeId}=pipes[0];
   spans.push({route,segment,key:partKey(route.id,segment.id)});seenSpans.add(segment.id);
   group=net.at(route.id,segment.from===nodeId?segment.to:segment.from);
  }else{
   const fitting=fittings[0];
   if(!fitting||fitting.type==='REDUCER')break;
   const face=fitting.groups.findIndex(port=>port.id===group.id);
   if(fitting.type==='TEE'&&face===2)break;
   pieces.push(fitting);seenPieces.add(fitting);
   if(['END','BLIND_SET'].includes(fitting.type))break;
   group=fitting.groups[face===0?(fitting.type==='SET'?fitting.groups.length-1:1):0];
  }
 }
 if(!spans.length&&!pieces.length)throw Error('No physical run found after the reducer small end');
 return {spans,pieces};
}
export const spanSize=s=>dnText(effectivePipeSpecification(s.route,s.segment).size);
/** The nominal size at every end of a fitting, from its record or from the pipe beside it. */
function endSizes({net,records},piece){
 const beside=g=>{const s=net.spans(g).find(x=>isPipe(x.segment));return s?dnText(effectivePipeSpecification(s.route,s.segment).size):'';},q=identity(piece.type==='SET'||piece.type==='BLIND_SET'?piece.rows[piece.middle]:piece.record,records),end=(i,size)=>({i,group:piece.groups[i],size:size||beside(piece.groups[i])});
 piece.identity=q;
 if(piece.type==='TEE')return [end(0,q.size),end(1,q.size),end(2,q.branchSize||'')];
 if(piece.type==='REDUCER')return [end(0,q.size),end(1,q.branchSize)];
 if(piece.type==='OLET'||piece.type==='END'||piece.type==='BLIND_SET')return [end(0,q.size)];
 return [end(0,q.size),end(piece.type==='SET'?piece.groups.length-1:1,q.size)];
}
/** From the picked parts along the pipe, through tees along their run, up to the next reducer. */
function walk(net,spans,pieces,info){
 const outS=new Map(spans.map(s=>[s.key,s])),outP=new Set(pieces),queue=[],seen=new Set();
 const enqueue=(group,size)=>{if(!group||!size)return;const key=JSON.stringify([group.id,size]);if(!seen.has(key)){seen.add(key);queue.push({group,size});}};
 for(const s of spans)for(const node of [s.segment.from,s.segment.to])enqueue(net.at(s.route.id,node),spanSize(s));
 for(const p of pieces)if(p.type!=='REDUCER'&&p.type!=='OLET')for(const e of info(p).ends)if(!(p.type==='TEE'&&e.i===2))enqueue(e.group,e.size);
 for(const {group,size} of queue){
  for(const x of net.spans(group)){
   const s={route:x.route,segment:x.segment,key:partKey(x.route.id,x.segment.id)};
   if(!isPipe(s.segment)||outS.has(s.key)||spanSize(s)!==size)continue;
   outS.set(s.key,s);for(const node of [s.segment.from,s.segment.to])enqueue(net.at(s.route.id,node),size);
  }
  for(const p of net.piecesAt(group)){
   if(outP.has(p)||p.type==='REDUCER'||p.type==='OLET')continue;
   const physical=info(p).ends.filter(e=>p.type!=='TEE'||e.i!==2);
   if(!physical.some(e=>e.group.id===group.id&&e.size===size))continue;
   outP.add(p);for(const e of physical)enqueue(e.group,e.size);
  }
 }
 return {spans:[...outS.values()],pieces:[...outP]};
}
/** The new size at every end. A tee keeps the size of a branch that is not in scope; reducers and branch fittings next to a changed pipe follow. */
function decideSizes(plan){
 const {net,to,from,pipes,pieces,scope}=plan,N=to.size;
 for(const p of pipes.values())p.next=N||p.size;
 for(const v of pieces.values())for(const e of v.ends)e.next=e.size;
 if(!N)return;
 const changedAt=new Set();for(const p of pipes.values())if(p.next!==p.size)for(const n of [p.segment.from,p.segment.to])changedAt.add(net.at(p.route.id,n).id);
 for(const v of pieces.values()){
  const type=v.piece.type,inScope=e=>changedAt.has(e.group.id)||net.piecesAt(e.group).some(o=>o!==v.piece&&pieces.has(o)&&!['TEE','REDUCER','OLET'].includes(o.type));
  for(const e of v.ends){
   if(!from.has(e.size))continue;const free=net.spans(e.group).length===0&&net.piecesAt(e.group).length===1;
   if(type==='REDUCER'||type==='OLET'||type==='TEE'&&e.i===2){if(inScope(e)||free&&scope!=='PARTS'&&scope!=='REDUCER_RUN')e.next=N;}else e.next=N;
  }
 }
 for(const id of changedAt){const g=net.at(...JSON.parse(id));for(const piece of net.piecesAt(g)){
  if(scope==='REDUCER_RUN'&&piece.type==='REDUCER')continue;
  if(pieces.has(piece)&&!['REDUCER','OLET','TEE'].includes(piece.type))continue;
  let v=pieces.get(piece);if(!v){v={piece,ends:endSizes(plan,piece),follows:true};for(const e of v.ends)e.next=e.size;}
  const e=v.ends.find(x=>x.group.id===g.id);if(!e||e.next===N)continue;
  const branch=piece.type==='OLET'||piece.type==='TEE'&&e.i===2;
  if(piece.type==='REDUCER'||branch&&(piece.type==='OLET'||Number(N)<=Number(v.ends[0].next))){e.next=N;pieces.set(piece,v);}
 }}
}
/** The class that gives the rules for a part, and the pipe schedule that goes with it. */
const classOf=(plan,route)=>plan.spec?plan.spec.values:route?.specTemplateId?route.spec:null;
function pipeRecord(plan,p){
 const old=effectivePipeSpecification(p.route,p.segment),q={component:'PIPE',size:p.next,schedule:plan.to.schedule??old.schedule},values=classOf(plan,p.route),rule=values&&(plan.spec||p.next!==p.size)?classFields(values,q,null):null;
 if(!plan.to.size&&!plan.to.schedule&&!plan.spec)return;
 if(rule&&!plan.to.schedule&&rule.fields.schedule)q.schedule=rule.fields.schedule;
 Object.assign(p,{old,schedule:q.schedule});
 const hit=records(plan,'PIPE',q,'pipe',{routeId:p.route.id,id:p.segment.id},rule?.warnings);if(!hit)return;
 p.row=hit;
 const sameDimensions=!old.sources&&Math.abs((old.odMm??0)-hit.odMm)<.01&&Math.abs((old.wallThicknessMm??0)-hit.wallThicknessMm)<.01;
 const sameRecord=p.segment.properties?.custom?.['CATALOGUE-RECORD-ID']===hit.id;
 if(p.next===p.size&&sameDimensions&&String(old.schedule)===hit.schedule&&(!plan.spec||sameRecord))return;
 if(p.segment.fixed||p.segment.locked||p.segment.properties?.fixed||p.segment.properties?.locked)
  return ask(plan,'LOCKED:pipe',{status:'STOP',what:'Pipe',change:'locked',parts:[{routeId:p.route.id,id:p.segment.id}],choices:[]});
 p.changed=true;plan.edits.push({routeId:p.route.id,id:p.segment.id,component:'PIPE',row:hit});
}
/** One question for all parts of a kind. */
function ask(plan,key,row){let q=plan.asks.find(a=>a.key===key);if(!q){q={key,status:'ASK',count:0,choices:[['LEAVE','leave as it is']],answer:plan.answers[key],...row,parts:[]};plan.asks.push(q);}q.count++;q.parts.push(...row.parts);return q;}
function records(plan,component,q,what,part,warnings=[]){
 if(warnings?.length){ask(plan,'RULE:'+warnings[0],{what,change:warnings[0],parts:[part]});return null;}
 const key='RECORD:'+component+':'+[q.subtype,q.size,q.branchSize,q.schedule,q.rating,q.facing,q.angle].filter(present).join('|'),hit=plan.records.find(component,q),own=plan.answers[key],picked=own&&own!=='LEAVE'?hit.near?.find(r=>r.id===own):null;
 if(hit.row||picked)return hit.row||picked;
 ask(plan,key,{what,change:recordText(component,q)+': '+hit.reason,parts:[part],choices:[...(hit.near||[]).map(r=>[r.id,recordText(component,r)]),['LEAVE','leave as it is']]});
 return null;
}
export function recordText(component,r){
 const size=r.branchSize&&component!=='OLET'?r.size+'x'+r.branchSize:'DN '+r.size,s=v=>present(v)?(/^\d/.test(String(v))?'S'+v:String(v)):'';
 return [size,r.subtype&&!['PIPE'].includes(component)?String(r.subtype).replace(/_/g,' ').toLowerCase():'',present(r.rating)?'CL'+r.rating:'',['RF','RTJ'].includes(r.facing)?r.facing:'',component==='PIPE'||BW.includes(component)?s(r.schedule):'',component==='ELBOW'&&present(r.angle)?r.angle+'°':''].filter(Boolean).join(' ');
}
/** Wanted values of one fitting: its own, with the new size, schedule, class and type. */
function wanted(plan,v,e,route,member){
 const {to,spec}=plan,q=member?identity(e,plan.records):{...v.piece.identity},type=q.component,ends=v.ends,schedule=to.schedule??scheduleBeside(plan,v)??q.schedule;
 if(type==='TEE'){q.size=ends[0].next;q.branchSize=ends[2].next||q.size;q.subtype=q.size===q.branchSize?'EQUAL':'REDUCING';q.branchSchedule=scheduleAt(plan,v.piece.groups[2]);}
 else if(type==='REDUCER'){const [a,b]=ends;v.flip=Number(b.next)>Number(a.next);q.size=v.flip?b.next:a.next;q.branchSize=v.flip?a.next:b.next;}
 else q.size=ends[0].next;
 const resized=ends.some(x=>x.next!==x.size);
 if(BW.includes(type)&&(to.schedule||resized||spec)&&present(schedule)){q.schedule=schedule;if(type==='REDUCER')q.smallSchedule=schedule;}
 if(to.rating&&['VALVE','FLANGE','GASKET','LINE_BLANK'].includes(type)&&q.rating!=='RTJ')q.rating=String(to.rating);
 if(to.subtype&&type===(to.component||'VALVE')){q.subtype=to.subtype;if(to.endType)q.endType=to.endType;}
 const values=classOf(plan,route);let warnings=[];
 if(values&&(spec||resized)){const rule=classFields(values,q,null),fields={...rule.fields};warnings=rule.warnings;if(to.schedule){delete fields.schedule;delete fields.smallSchedule;}if(to.rating)delete fields.rating;if(q.rating==='RTJ')delete fields.rating;if(to.subtype)delete fields.subtype;Object.assign(q,fields);if(fields.schedule&&type==='REDUCER'&&!fields.smallSchedule)q.smallSchedule=fields.schedule;}
 return {q,warnings};
}
const scheduleAt=(plan,g)=>{for(const s of plan.net.spans(g)){const p=plan.pipes.get(partKey(s.route.id,s.segment.id));if(p?.schedule)return p.schedule;}const s=plan.net.spans(g).find(x=>isPipe(x.segment));return s?effectivePipeSpecification(s.route,s.segment).schedule:null;};
const scheduleBeside=(plan,v)=>{for(const e of v.ends)if(!(v.piece.type==='TEE'&&e.i===2)){for(const s of plan.net.spans(e.group)){const p=plan.pipes.get(partKey(s.route.id,s.segment.id));if(p?.schedule)return p.schedule;}}return null;};
const ROLE=e=>e.type==='GASKET'?'gasket':e.type==='FLANGE'?(/BLIND/.test(e.payload.assemblyRole)?'blind':'flange'):e.type==='LINE_BLANK'?'lineBlank':'valve';
function pieceRecord(plan,v){
 const {piece}=v,route=plan.net.records.get(piece.routeId||piece.refs?.[0]?.routeId),part=partRef(piece),isSet=/SET$/.test(piece.type);
 const resized=v.ends.some(e=>e.next!==e.size);if((v.follows||plan.scope==='REDUCER_RUN')&&!resized)return;
 if(piece.locked&&(resized||plan.spec||plan.to.schedule||plan.to.rating||plan.to.subtype))return ask(plan,'LOCKED:'+piece.key,{what:v,change:'locked',parts:[part]});
 if(piece.type==='REDUCER'&&v.ends[0].next===v.ends[1].next){v.dropped=true;plan.drops.push({routeId:piece.routeId,id:piece.id});return;}
 const byHand=(isSet?piece.rows:[piece.record]).filter(e=>Object.keys(e.payload?.catalogueOverrides||{}).some(k=>e.type!=='GASKET'&&e.type!=='OLET')||e.type!=='SUPPORT'&&!present(e.payload?.catalogueRecordId)&&present(e.payload?.length)&&e.type!=='ELBOW'&&!e.payload?.subtype);
 if(isSet){
  const assembly={kind:piece.rows[0].payload.assemblyKind};let changed=false;
  for(const e of piece.rows){
   const {q,warnings}=wanted(plan,v,e,route,true),row=records(plan,e.type,q,v,part,warnings);if(!row)return;
   const role=ROLE(e);assembly[role]=row;if(row.id!==e.payload.catalogueRecordId)changed=true;
   if(e.type==='GASKET')assembly.installedGasketMm=e.payload.gasketThicknessMm;
   if(e.type==='LINE_BLANK')assembly.lineBlankClockDeg=e.payload.lineBlankClockDeg;
   if(e.payload.assemblyRole==='INLET_FLANGE'&&Number.isFinite(e.payload.flangeBoltClockDeg))assembly.boltClockDeg=e.payload.flangeBoltClockDeg;
  }
  if(!changed)return;v.assembly=assembly;v.changed=true;
  if(byHand.length&&hand(plan,v,part)==='LEAVE')return void(v.changed=false);
  plan.edits.push({routeId:piece.routeId,id:part.id,component:'ASSEMBLY',assemblyId:piece.id,assembly});return;
 }
 const {q,warnings}=wanted(plan,v,piece.record,route,false),found=records(plan,q.component,q,v,part,warnings);if(!found)return;
 const row=plan.records.mate(found,q);v.row=row;
 if(found.id===piece.record.payload?.catalogueRecordId&&!resized)return;
 if(byHand.length&&hand(plan,v,part)==='LEAVE')return;
 v.changed=true;
 plan.edits.push({routeId:piece.routeId,id:piece.id,component:piece.type==='END'?piece.record.type:piece.type,row,...(v.flip?{flip:true}:{}),...(piece.type==='REDUCER'&&resized?{hold:v.ends[0].next===v.ends[0].size?0:v.ends[1].next===v.ends[1].size?1:undefined}:{}),...(piece.type==='OLET'?outlet(plan,v,row):{})});
}
/** Dimensions that someone typed are not replaced in silence. */
function hand(plan,v,part){const q=ask(plan,'HAND:'+v.piece.type,{what:v,change:'dimensions typed by hand',choices:[['CATALOGUE','use the catalogue'],['LEAVE','leave as it is']],answer:plan.answers['HAND:'+v.piece.type]??'CATALOGUE',parts:[part]});return q.answer;}
/** An outlet on a pipe: height and diameter of its record, bore of the branch pipe. */
function outlet(plan,v,row){
 const pipe=plan.records.pipe(row.size,scheduleAt(plan,v.piece.groups[0])||'STD'),bore=row.oletBoreMm||(pipe?pipe.odMm-2*pipe.wallThicknessMm:null),od=row.oletOdMm,rise=row.oletHeightMm;
 return {riseMm:rise,outlet:{...catalogueOccurrencePayload(row),outletSource:row,odMm:od,wallThicknessMm:bore?(od-bore)/2:null,length:rise,outletBoreMm:bore,branchSize:row.size,catalogueOverrides:{odMm:od,outletBoreMm:bore,length:rise},outletProfile:'AUTHORED_STRAIGHT_BORE'}};
}
/** Where a changed part meets one that keeps its size, a reducer goes into the pipe. */
function joints(plan){
 const {net,pipes,pieces}=plan,seen=new Set(),groups=[];
 const left=new Set(plan.asks.filter(a=>a.answer==='LEAVE'||!a.answer).flatMap(a=>a.parts.map(p=>partKey(p.routeId,p.assemblyId||p.id))));
 const changedPipes=[...pipes.values()].filter(p=>p.changed);for(const p of changedPipes)groups.push(net.at(p.route.id,p.segment.from),net.at(p.route.id,p.segment.to));
 for(const v of pieces.values())if(v.changed||v.dropped)for(const e of v.ends)if(e.next!==e.size)groups.push(e.group);
 for(const g of groups){
  if(seen.has(g.id))continue;seen.add(g.id);const sides=[];
  for(const s of net.spans(g)){if(!isPipe(s.segment))continue;const key=partKey(s.route.id,s.segment.id),p=pipes.get(key),size=dnText(effectivePipeSpecification(s.route,s.segment).size);sides.push({pipe:s,size,next:p?.changed?p.next:size,schedule:p?.changed?p.row.schedule:effectivePipeSpecification(s.route,s.segment).schedule,changed:p?.changed});}
  for(const piece of net.piecesAt(g)){const v=pieces.get(piece),ends=v?.ends||endSizes(plan,piece),e=ends.find(x=>x.group.id===g.id);if(e)sides.push({piece,size:e.size,next:v&&(v.changed||v.dropped)&&!left.has(piece.key)?e.next:e.size,changed:v?.changed});}
  for(const c of net.components.get(g.id)||[])if(c.type==='NOZZLE'){const size=dnText(c.attributes?.SIZE||c.attributes?.BORE);sides.push({nozzle:c,size:size||plan.from.values().next().value,next:size||plan.from.values().next().value});}
  const sizes=[...new Set(sides.map(s=>s.next).filter(Boolean))];if(sizes.length!==2||new Set(sides.map(s=>s.size)).size>1&&!sides.some(s=>s.changed))continue;
  const host=sides.find(s=>s.pipe&&s.changed)||sides.find(s=>s.pipe);
  const other=sides.find(s=>s.next!==(host?.next??sides[0].next)),[big,small]=sizes.sort((a,b)=>b-a);
  if(!host){plan.asks.push({key:'JOINT:'+g.id,status:'ASK',what:'Joint',count:1,change:'DN '+big+' meets DN '+small+', no pipe between for a reducer',parts:sides.filter(s=>s.piece).map(s=>partRef(s.piece)),choices:[['LEAVE','leave as it is']],answer:plan.answers['JOINT:'+g.id]});continue;}
  const key='ADD:'+big+'x'+small,type=plan.answers[key]||'CONCENTRIC',inward=Number(host.next)>Number(other.next),schedule=host.schedule||'40',smallSchedule=inward?other.schedule||schedule:schedule,bigSchedule=inward?schedule:other.schedule||schedule;
  if(type==='LEAVE'){ask(plan,key,{what:'Reducer',change:big+'x'+small+' left out',parts:[{routeId:host.pipe.route.id,id:host.pipe.segment.id}]});continue;}
  const q={component:'REDUCER',subtype:type,size:big,branchSize:small,schedule:bigSchedule,smallSchedule},at={routeId:host.pipe.route.id,id:host.pipe.segment.id};
  let row=plan.records.find('REDUCER',q).row||plan.records.find('REDUCER',{...q,smallSchedule:bigSchedule}).row||plan.records.find('REDUCER',{...q,schedule:smallSchedule}).row;
  const steps=row?[row]:twoSteps(plan,q)||[records(plan,'REDUCER',q,'Reducer',at)];if(!steps[0])continue;const text=steps.map(r=>r.size+'x'+r.branchSize).join(' + ')+', '+Math.round(steps.reduce((sum,r)=>sum+r.length,0)*10)/10+' mm';
  // The one at the joint first; the next one goes between it and the pipe.
  for(const [n,step] of (inward?[...steps].reverse():steps).entries()){const own=plan.records.mate(step,q),direction=/ECC/.test(own.subtype)?{x:0,y:0,z:-1}:undefined;plan.adds.push({id:uid(),nodeId:uid(),routeId:at.routeId,segmentId:at.id,end:host.pipe.segment.from===host.pipe.nodeId?'from':'to',large:inward?'inward':'outward',row:own,...(direction?{direction}:{}),key,joint:g.id,text:n?null:text});}
 }
}
/** Two reducers in a row where the catalogue has none in one piece, the shortest pair first. */
function twoSteps(plan,q){
 const pairs=[];for(const size of ['20','25','32','40','50','65','80','100','125','150','200','250','300','350','400','450','500','600','750','900']){if(Number(size)>=Number(q.size)||Number(size)<=Number(q.branchSize))continue;
  const a=plan.records.find('REDUCER',{...q,branchSize:size,smallSchedule:q.schedule}).row,b=plan.records.find('REDUCER',{...q,size,schedule:q.smallSchedule}).row;if(a?.length>0&&b?.length>0)pairs.push([a,b]);}
 return pairs.sort((x,y)=>x[0].length+x[1].length-y[0].length-y[1].length)[0]||null;
}
/** Supports are made for one size of pipe. The catalogue has no sizes for them, so they stay and are marked. */
function supports(plan){
 for(const p of plan.pipes.values()){
  if(!p.changed||p.next===p.size)continue;
  for(const e of p.route.engineering||[]){if(e.type!=='SUPPORT'||e.anchor?.segmentId!==p.segment.id)continue;
   const made=e.payload?.madeForSize||p.size,key='SUPPORT:'+made;if(made===p.next)continue;
   ask(plan,key,{what:'Support'+(e.payload?.subtype?' '+String(e.payload.subtype).toLowerCase():''),change:'made for DN '+made,parts:[{routeId:p.route.id,id:e.id}],choices:[['KEEP','keep and flag'],['SUITS','it suits DN '+p.next]],answer:plan.answers[key]??'KEEP'});
   plan.supports.push({routeId:p.route.id,id:e.id,size:(plan.answers[key]??'KEEP')==='KEEP'?made:p.next});
  }
 }
}
/** The bottom of the pipe stays: everything that changes goes up by half of what the diameter gains. */
function bottomShift(plan){
 const rises=new Set([...plan.pipes.values()].filter(p=>p.changed).map(p=>Math.round((p.row.odMm-p.old.odMm)*50)/100));if(!rises.size||rises.size===1&&rises.has(0))return {};
 if(rises.size>1)throw Error('The picked pipes have different sizes. Keep the centreline, or change one size at a time');
 const [z]=rises;plan.rise=z;return {shift:{x:0,y:0,z},shiftParts:[...plan.pieces.values()].map(v=>({routeId:v.piece.routeId,id:v.piece.id})),shiftPipes:[...plan.pipes.values()].map(p=>({routeId:p.route.id,id:p.segment.id}))};
}
/** A line whose pipes all change gets the new size itself, so that what is drawn next has it too. */
function specOf(plan){
 const {to,spec,lines,pipes}=plan;if(!spec&&!to.size&&!to.schedule&&!to.rating)return {};
 const whole=lines.filter(r=>r.segments.filter(isPipe).every(s=>pipes.has(partKey(r.id,s.id)))||spec&&plan.scope!=='PARTS'&&plan.scope!=='TO_REDUCER');if(!whole.length)return {};
 const sizes=whole.filter(r=>r.segments.filter(isPipe).every(s=>pipes.get(partKey(r.id,s.id))?.changed));
 const ids=spec?whole:sizes;if(!ids.length&&!to.rating)return {};
 const one=ids.map(r=>[...new Set(r.segments.filter(isPipe).map(s=>pipes.get(partKey(r.id,s.id))?.row?.schedule))]).flat(),schedule=new Set(one).size===1?one[0]:undefined;
 return {spec:{routeIds:(ids.length?ids:whole).map(r=>r.id),...(spec?{specId:spec.id,revision:spec.revision,values:spec.values}:{}),...(to.size&&ids.length?{size:to.size}:{}),...(schedule&&(to.schedule||to.size)?{schedule}:{}),...(to.rating?{rating:String(to.rating)}:{})}};
}
function totals(plan,geometry){
 const before={mm:0,shortest:Infinity},after={mm:0,shortest:Infinity},next=new Map((geometry.after||plan.net.records.rows||[]).map(r=>[r.id,r]));
 const add=(sum,route,s)=>{const idx=routeDependencies(route),a=routeNode(route,s.from,idx),b=routeNode(route,s.to,idx);if(!a||!b)return;const L=Math.hypot(b.x-a.x,b.y-a.y,b.z-a.z);sum.mm+=L;sum.shortest=Math.min(sum.shortest,L);};
 for(const line of plan.lines){for(const s of line.segments)if(isPipe(s))add(before,line,s);const r=next.get(line.id)||line;for(const s of r.segments)if(isPipe(s))add(after,r,s);}
 return {before,after};
}
