// What the picked parts are now, and what they can become: the fields and scopes of the change panel.
import {captureNetworkTransaction} from './network-transaction.js';
import {partNetwork} from './part-change-geometry.js';
import {CHANGE_SCOPES,collect,linesInScope,spanSize} from './part-change-plan.js';
import {createRecordFinder,dnText} from './part-change-records.js';
import {effectivePipeSpecification} from './connected-pipe-specification.js';
import {comparePipeSchedules,preferredPipeSizeSteps} from './pipe-selection-order.js';
import {kindName,routeName} from './part-names.js';
import {steelJoints,steelScopes,isLevel} from './steel-joints.js';
import {steelKind} from './steel-change-plan.js';
import {recordOf} from './steel-member-edit.js';
import {routeDependencies} from './route-dependencies.js';
import {isTray,steelSection,steelSections} from '../../data/catalogue/steel-catalogue.js';
const FAMILIES=['ELBOW','REDUCER','VALVE','FLANGE','GASKET'],number=(a,b)=>Number(a)-Number(b),present=v=>v!==null&&v!==undefined&&v!=='',list=(rows,key,sort)=>[...new Set(rows.map(r=>r[key]).filter(present).map(String))].sort(sort);

export async function pipingBasis(model,parts,resolver){
 const records=createRecordFinder(resolver);await records.prepare(FAMILIES);
 const lines=linesInScope(model,parts,'LINE'),scopes={},networks=new Map();let own=null;
 for(const scope of CHANGE_SCOPES){
  const rows=linesInScope(model,parts,scope);if(!rows.length||scope==='CLASS'&&!rows.some(r=>r.specTemplateId))continue;
  const routeIds=rows.map(r=>r.id),key=JSON.stringify(routeIds);
  let net=networks.get(key);
  if(!net){
   const capture=captureNetworkTransaction({model},{type:'changeParts',routeId:routeIds[0],routeIds});
   net=partNetwork({originals:capture.originals,components:capture.components,links:capture.localConnections});networks.set(key,net);
  }
  // "x" stands for a size to come: a change of size only reaches the parts of the size it starts from.
  const plan={model,net,records,spec:null,to:{size:'x'},lines:rows,scope,pipes:new Map(),pieces:new Map()};collect(plan,parts);if(scope==='PARTS')own=plan;
  let hosted=0;
  for(const {route,segment} of plan.pipes.values()){
   const index=routeDependencies(route);
   for(const id of index.bySegment.get(segment.id)||[])if(route.engineering[index.attachments.get(id)].type==='SUPPORT')hosted++;
  }
  scopes[scope]=plan.pipes.size+plan.pieces.size+hosted;
 }
 if(scopes.LINE===scopes.PARTS&&own.pipes.size+own.pieces.size>1)delete scopes.PARTS;
 const specs=[...own.pipes.values()].map(p=>effectivePipeSpecification(p.route,p.segment)),pieces=[...own.pieces.values()].map(v=>v.piece),lead=p=>/SET$/.test(p.type)?p.rows[p.middle]:p.record;
 const all=pieces.map(lead).filter(Boolean),valves=all.filter(e=>e.type==='VALVE'),elbows=all.filter(e=>e.type==='ELBOW'),rated=pieces.flatMap(p=>/SET$/.test(p.type)?p.rows:[p.record]).map(e=>e?.payload?.rating);
 const drawn=specs.map(s=>dnText(s.size)).filter(Boolean),sizes=[...new Set(drawn.length?drawn:[...own.from])].sort(number),schedules=[...new Set([...specs.map(s=>s.schedule),...all.filter(e=>['ELBOW','TEE','REDUCER'].includes(e.type)).map(e=>e.payload?.schedule)].filter(present).map(String))];
 const ratings=[...new Set([...rated,...(specs.length?lines.map(r=>r.spec?.rating):[])].filter(present).map(v=>String(v).replace(/^CL/i,'')))],type=valves.length?'VALVE':all.length&&elbows.length===all.length&&!own.pipes.size?'ELBOW':null,typed=type==='VALVE'?valves:type?elbows:[];
 const rows=f=>resolver.library.rows(f)||[],pipeRows=rows('PIPE').filter(r=>r.odMm>0),of=(r,e)=>dnText(r.size)===dnText(e.payload?.size)&&(type!=='VALVE'||String(r.rating)===String(e.payload?.rating)&&(!e.payload?.endType||r.endType===e.payload.endType))&&(type!=='ELBOW'||Number(r.angle)===Math.round(Number(e.payload?.angle??90)));
 const types=type?[...new Set(typed.map(e=>e.payload?.subtype))]:[],choices=type?list(rows(type==='VALVE'?'VALVE':'FITTING').filter(r=>r.component===type&&!r.placementHold&&typed.every(e=>of(r,e))),'subtype'):[];
 const classes=(model.specifications||[]).map(s=>s.id);
 const available=[...new Set(pipeRows.map(r=>dnText(r.size)))].sort(number);
 return {kind:'PIPING',name:[...new Set(lines.map(routeName))].join(', '),scopes,one:own.pipes.size+own.pieces.size===1,
  now:{size:sizes,schedule:schedules,rating:ratings,spec:[...new Set(lines.map(r=>r.specTemplateId).filter(Boolean))],type:types},component:type,
  sizes:available,stepSizes:preferredPipeSizeSteps(model.projectDefaults?.preferredPipeSizes,available),
  schedules:list(pipeRows.filter(r=>!sizes.length||sizes.includes(dnText(r.size))),'schedule',comparePipeSchedules),
  ratings:list(rows('FLANGE'),'rating',number),classes,types:choices.map(id=>[id,kindName(type,{subtype:id})+(type==='ELBOW'?' '+id:'')])};
}
/** The next bigger or smaller size of the table. */
export const nextSize=(basis,step)=>{
 const now=Number(basis.now.size.at(step>0?-1:0)),sizes=basis.stepSizes??basis.sizes;
 if(!(now>0)||!step)return null;
 const choices=sizes.filter(size=>step>0?Number(size)>now:Number(size)<now);
 return (step>0?choices[step-1]:choices.at(step))??null;
};

export function steelBasis(model,routeIds){
 const joints=steelJoints(model.routes),ids=routeIds.filter(id=>joints.position.has(id)),member=id=>joints.members[joints.position.get(id)],lead=member(ids.at(-1));if(!lead)throw Error('Pick steel first');
 const kind=steelKind(lead),section=recordOf(lead.route).sectionId,like=m=>steelKind(m)===kind&&recordOf(m.route).sectionId===section,all=joints.members.filter(like).map(m=>m.route.id),raw=steelScopes(joints,lead.route.id,ids),only=list=>list.filter(id=>like(member(id)));
 const scopes={PICKED:ids};if(all.length!==ids.length)scopes.ALIKE=all;if(kind==='Beam')scopes.LEVEL=only(raw.LEVEL);const frame=only(raw.FRAME);if(frame.length!==all.length&&frame.length!==ids.length)scopes.FRAME=frame;
 const now=steelSection(section),records=ids.map(id=>recordOf(member(id).route)),trays=isTray(now);
 return {kind:'STEEL',name:kind,scopes,one:ids.length===1,trays,level:isLevel(lead.a,lead.b),now:{section:[...new Set(records.map(r=>r.sectionId))],grade:[...new Set(records.map(r=>r.grade).filter(Boolean))]},
  grades:[...new Set(['S235','S275','S355','S460','A36','A572-50','A992',...joints.members.map(m=>recordOf(m.route).grade).filter(Boolean)])],
  sections:steelSections({trays}).map(s=>({id:s.id,massKgM:s.massKgM,family:s.family,D:s.D})).sort((a,b)=>(b.family===now?.family)-(a.family===now?.family))};
}
/** The next heavier or lighter section of the same family. */
export function nextSection(basis,step){const now=basis.now.section[0],me=basis.sections.find(s=>s.id===now),row=basis.sections.filter(s=>s.family===me?.family).sort((a,b)=>a.massKgM-b.massKgM),i=row.findIndex(s=>s.id===now);return i<0?null:row[i+step]?.id??null;}
