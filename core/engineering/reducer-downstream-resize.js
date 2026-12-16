// WT-01 SP-04 step 1 (E-15): after a reducer, the spans downstream of its small end keep the
// route size. This plans the resize: walk from the small end (runOut) along the route, through
// a tee's run (runIn -> runOut, never into its branch), and stop at the next reducer or the
// route end. Inline fittings sit on segments and are passed. The size is the reducer's small
// end as a DN string (the segments' size format).
import {nominalOutsideDiameterMm,npsToDn} from './nominal-size.js';
import {createCommand,CommandTypes} from '../../editor/command-types.js';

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
 const runThrough=new Map(),stops=new Set();
 for(const e of route.engineering||[]){
  if(e===red||!e.ports)continue;
  if(e.type==='TEE'&&e.ports.runIn&&e.ports.runOut){runThrough.set(e.ports.runIn,e.ports.runOut);runThrough.set(e.ports.runOut,e.ports.runIn);}
  if(e.type==='REDUCER'){if(e.ports.runIn)stops.add(e.ports.runIn);if(e.ports.runOut)stops.add(e.ports.runOut);}
 }
 const branchStarts=new Set((route.engineering||[]).filter(e=>e.ports?.branch).map(e=>e.ports.branch));
 const out=[],seen=new Set([red.ports.runIn]),visited=new Set();let node=start;
 while(node&&!visited.has(node)&&!stops.has(node)){
  visited.add(node);
  const seg=route.segments.find(s=>!seen.has(s.id)&&(s.from===node||s.to===node)&&!branchStarts.has(s.from===node?s.from:s.to)&&!seen.has(s.from===node?s.to:s.from));
  if(!seg){const jump=runThrough.get(node);if(jump&&!visited.has(jump)){node=jump;continue;}break;}
  seen.add(seg.id);out.push(seg);node=seg.from===node?seg.to:seg.from;
 }
 const change=out.filter(s=>String(s.properties?.size??route.spec?.size??'')!==target.size);
 return {ok:true,size:target.size,nps:target.nps,segmentIds:out.map(s=>s.id),changeIds:change.map(s=>s.id),label:'Resize downstream run to NPS '+target.nps+' ('+change.length+' of '+out.length+' spans)'};
}

export function reducerDownstreamResizeCommands(route,reducerId,meta={source:'reducer-downstream-resize'}){
 const plan=reducerDownstreamResizePlan(route,reducerId);if(!plan.ok)return {plan,commands:[]};
 return {plan,commands:plan.changeIds.map(segmentId=>createCommand(CommandTypes.SET_ENGINEERING_PROPERTY,{routeId:route.id,segmentId,key:'size',value:plan.size},meta))};
}
