// WT-01 SP-04 step 1 (E-15): after a reducer, the spans downstream of its small end keep the
// route size. This plans the resize: walk from the small end (runOut) along the route, through
// a tee's run (runIn -> runOut, never into its branch), and stop at the next reducer or the
// route end. Inline fittings sit on segments and are passed. The size is the reducer's small
// end as a DN string (the segments' size format).
import {nominalOutsideDiameterMm,npsToDn} from './nominal-size.js';
import {createCommand,CommandTypes} from '../../editor/command-types.js';
import {spanNominalDn} from './catalogue-authoring.js';

const NPS=[0.125,0.25,0.375,0.5,0.75,1,1.25,1.5,2,2.5,3,3.5,4,5,6,8,10,12,14,16,18,20,22,24,26,28,30,32,34,36,42,48];
export function nominalForOd(odMm){
 const od=Number(odMm);if(!(od>0))return null;
 let best=null;for(const nps of NPS){const o=nominalOutsideDiameterMm('NPS'+nps);if(o&&Math.abs(o-od)<=0.6&&(!best||Math.abs(o-od)<best.d))best={nps,d:Math.abs(o-od)};}
 if(!best)return null;const dn=npsToDn(best.nps);return {nps:best.nps,dn,size:String(dn)};
}

export function reducerDownstreamResizePlan(route,reducerId){
 const red=(route?.engineering||[]).find(e=>e.id===reducerId&&e.type==='REDUCER');
 if(!red)return {ok:false,reason:'Not a reducer on this route.'};
 const target=nominalForOd(red.payload?.reducerSmallOdMm);
 if(!target)return {ok:false,reason:'The reducer has no small-end OD to size from.'};
 const start=red.ports?.runOut;if(!start)return {ok:false,reason:'The reducer has no small-end port.'};
 const through=new Map(),stops=new Set(),branches=new Set(),warnings=[];
 const port=(a,b)=>{if(!through.has(a))through.set(a,new Set());through.get(a).add(b);};
 for(const e of route.engineering||[]){
  if(e===red||!e.ports)continue;
  const {runIn,runOut,branch}=e.ports;if(branch)branches.add(branch);
  if(e.type==='REDUCER'){if(runIn)stops.add(runIn);if(runOut)stops.add(runOut);continue;}
  if(['TEE','ELBOW','VALVE','FLANGE','GASKET'].includes(e.type)&&runIn&&runOut){port(runIn,runOut);port(runOut,runIn);}
 }
 const incident=new Map();for(const s of route.segments||[]){if(s.kind&&s.kind!=='PIPE')continue;for(const n of [s.from,s.to]){if(!incident.has(n))incident.set(n,[]);incident.get(n).push(s);}}
 const out=[],seen=new Set(),visited=new Set([red.ports.runIn]);let node=start,previous=null;
 while(node&&!stops.has(node)){
  if(visited.has(node)){warnings.push('Downstream loop at '+node+'; no continuation inferred');break;}
  visited.add(node);
  const candidates=(incident.get(node)||[]).filter(s=>!seen.has(s.id)).map(s=>({segment:s,other:s.from===node?s.to:s.from})).filter(x=>!branches.has(x.other));
  const jumps=[...(through.get(node)||[])].filter(n=>n!==previous&&!branches.has(n));
  if(candidates.length+jumps.length>1){warnings.push('Ambiguous downstream junction at '+node+'; only the unambiguous run is selected');break;}
  const next=candidates[0]||{other:jumps[0]};if(!next.other)break;
  if(visited.has(next.other)){warnings.push('Downstream loop at '+next.other+'; no continuation inferred');break;}
  if(next.segment){seen.add(next.segment.id);out.push(next.segment);}
  previous=node;node=next.other;
 }
 const change=out.filter(s=>spanNominalDn(route,s)!==target.dn);
 if(change.length)warnings.push('Nominal resize only: select an exact pipe catalogue section for OD and wall thickness; check mating fittings.');
 return {ok:true,size:target.size,nps:target.nps,segmentIds:out.map(s=>s.id),changeIds:change.map(s=>s.id),warnings,label:'Resize downstream run to NPS '+target.nps+' ('+change.length+' of '+out.length+' spans)'};
}

export function reducerDownstreamResizeCommands(route,reducerId,meta={source:'reducer-downstream-resize'}){
 const plan=reducerDownstreamResizePlan(route,reducerId);if(!plan.ok)return {plan,commands:[]};
 return {plan,commands:plan.changeIds.map(segmentId=>createCommand(CommandTypes.SET_ENGINEERING_PROPERTY,{routeId:route.id,segmentId,key:'size',value:plan.size,reselectPipeSection:true},meta))};
}
