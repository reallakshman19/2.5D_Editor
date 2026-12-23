// WT-01 SP-09 (E-22, E-10): a fitting placed flush at an open route end.
//   CAP    closes the end: the pipe is cut back by the cap length, the cap owns one port.
//   PLUG   closes a threaded female end the same way; the length is the plug head only.
//   BLIND  a blind flange closes the end the same way (closure BLIND_INLET, thickness = length).
//   FLANGE a weld-neck or slip-on flange at the end (for example at a nozzle): the pipe is cut
//          back by the flange length and the route end node stays where it is, so a nozzle
//          link on that node is kept; the flange runs between the new pipe end and that node.
// Size and class come from the route spec and the host span unless given.
import {segmentFrame,trimSegmentEndpoint} from './pipe-attachments.js';
import {routeDependencies} from './route-dependencies.js';
import {createRouteNode} from '../../editor/route-contract.js';
import {inheritElevation} from '../../editor/route-elevation.js';
import {uid} from '../../editor/route-engine-utils.js';

const EPS=1e-6;
export const END_FITTING_KINDS=Object.freeze(['CAP','PLUG','BLIND','FLANGE']);
const fail=warning=>({records:[],warnings:[warning+'; route unchanged']});

export function insertEndFitting(route,payload,access=null){
 const kind=String(payload.endFitting||'').toUpperCase();
 if(!END_FITTING_KINDS.includes(kind))return fail('End fitting must be CAP, PLUG, BLIND or FLANGE');
 const idx=access?.index??routeDependencies(route),endpoint=payload.nodeId;
 const node=route.nodes.find(n=>n.id===endpoint);
 if(!node)return fail('Route end '+endpoint+' not found');
 const incident=idx.incident.get(endpoint)||[];
 if(incident.length!==1)return fail('Node '+endpoint+' is not an open route end (it has '+incident.length+' pipes)');
 if((idx.byNode.get(endpoint)||[]).length)return fail('A fitting already owns route end '+endpoint);
 const segment=route.segments.find(s=>s.id===incident[0]),frame=segment&&segmentFrame(route,segment.id);
 if(!frame||String(segment.kind||'PIPE').toUpperCase()!=='PIPE')return fail('Route end '+endpoint+' is not on a straight pipe');
 const closes=kind!=='FLANGE',linked=(payload.protectedPorts||[]).includes(endpoint);
 if(closes&&(linked||node.fixed||node.locked))return fail('A '+kind.toLowerCase()+' closes the end, but '+endpoint+' is connected or locked');
 const length=Number(payload.length);
 if(!(length>EPS))return fail('End fitting length missing');
 if(!(length<frame.length-EPS))return fail(`not enough pipe: the ${length.toFixed(1)} mm fitting needs a pipe longer than ${frame.length.toFixed(1)} mm`);
 const atEnd=segment.to===endpoint,axis=atEnd?frame.axis:{x:-frame.axis.x,y:-frame.axis.y,z:-frame.axis.z};
 // Supports at the very end (for example a nozzle anchor) stay on the end node.
 const endSupports=(route.engineering||[]).filter(e=>e.type==='SUPPORT'&&e.anchor?.segmentId===segment.id&&Math.abs(e.anchor.fraction-(atEnd?1:0))*frame.length<=1e-3);
 if(closes&&endSupports.length)return fail('A support sits at route end '+endpoint+'; a '+kind.toLowerCase()+' cannot close it');
 const p={x:node.x-axis.x*length,y:node.y-axis.y*length,z:node.z-axis.z*length};
 const face=inheritElevation(createRouteNode(uid('end-fitting'),p.x,p.y,p.z),frame.a,frame.b);
 const segIndex=access?access.index.segments.get(segment.id):route.segments.indexOf(segment);
 trimSegmentEndpoint(route,segIndex,face,atEnd?'to':'from');
 const id=payload.id||uid(),spec={...route.spec,...segment.properties},size=payload.size??spec.size??null;
 const common={routeId:route.id,id,size,rating:payload.rating??spec.rating??spec.class??null,length,endFitting:kind};
 let record;
 if(closes){
  // The cut-off end node is no longer part of the pipe; the fitting's back face is not a port.
  route.nodes=route.nodes.filter(n=>n.id!==endpoint);
  const type=kind==='BLIND'?'FLANGE':'CAP';
  record={id,type,payload:{...payload,...common,component:type,...(kind==='BLIND'?{subtype:'BLIND',flangeThicknessMm:length}:{subtype:payload.subtype||kind,flangeThicknessMm:length})},
   anchor:null,ports:{runIn:face.id},lastPoint:{x:face.x,y:face.y,z:face.z},sourceSegmentId:segment.id,geometryStatus:'CLOSED_END',
   closure:{kind:kind==='BLIND'?'BLIND_INLET':'END_CAP',thicknessMm:length},placement:{mode:'end-fitting',nominalLengthMm:length,installedLengthMm:length}};
 }else{
  // Keep the route end (and any nozzle link on it) as the last node for LINE continuation.
  const end=route.nodes.find(n=>n.id===endpoint);route.nodes=route.nodes.filter(n=>n.id!==endpoint).concat(end);
  const subtype=String(payload.subtype||'WN').toUpperCase();
  record={id,type:'FLANGE',payload:{...payload,...common,component:'FLANGE',subtype},anchor:null,
   ports:atEnd?{runIn:face.id,runOut:endpoint}:{runIn:endpoint,runOut:face.id},
   lastPoint:{x:(face.x+node.x)/2,y:(face.y+node.y)/2,z:(face.z+node.z)/2},sourceSegmentId:segment.id,geometryStatus:'SPAN_MATCHED',
   placement:{mode:'end-fitting',nominalLengthMm:length,installedLengthMm:length}};
 }
 for(const s of endSupports){const i=route.engineering.findIndex(e=>e.id===s.id);route.engineering[i]={...s,anchor:null,ports:{runIn:endpoint},supportAxis:axis,lastPoint:{x:node.x,y:node.y,z:node.z}};delete route.engineering[i].warning;}
 delete record.payload.protectedPorts;delete record.payload.hasUnboundRouteComponents;
 route.engineering=(route.engineering||[]).concat(record);
 return {records:[record],warnings:closes?[({CAP:'Cap',PLUG:'Plug',BLIND:'Blind'})[kind]+' closes route end '+endpoint+'; pipe cut back '+length.toFixed(1)+' mm']:[]};
}
