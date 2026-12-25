// Move a valve, a reducer or a support along its own pipe. What is on one side gets longer, the other side shorter.
import {captureNetworkTransaction} from './network-transaction.js';
import {partNetwork,partRef} from './part-change-geometry.js';
const sub=(a,b)=>({x:a.x-b.x,y:a.y-b.y,z:a.z-b.z}),size=v=>Math.hypot(v.x,v.y,v.z),isPipe=s=>!s.kind||s.kind==='PIPE',STRAIGHT=['SET','VALVE','REDUCER','FLANGE','GASKET','INSTRUMENT','STRAINER','COUPLING'];
/** {axis, before, after, parts, ids, command(mm)}: the way the part can go and the pipe on both sides; null when it can't. */
export function slideOf(model,{routeId,id}){
 const route=model.routes.find(r=>r.id===routeId),e=route?.engineering?.find(x=>x.id===id);if(!e)return null;
 if(e.type==='SUPPORT'&&e.anchor?.segmentId&&!e.ports){
  const s=route.segments.find(s=>s.id===e.anchor.segmentId),n=k=>route.nodes.find(x=>x.id===k),a=s&&n(s.from),b=s&&n(s.to),d=a&&b&&sub(b,a),L=d?size(d):0;if(!(L>1))return null;const station=e.anchor.fraction*L;
  return {kind:'SUPPORT',axis:{x:d.x/L,y:d.y/L,z:d.z/L},before:station,after:L-station,ids:[id],command:mm=>({operation:'moveHostedSupport',routeId,targetRouteId:routeId,id,segmentId:s.id,stationMm:station+mm,placement:e.anchor.offsetMm?'MOVE_WITH_OFFSET':'MOVE_TO_STATION',...(e.anchor.offsetMm?{offsetMm:e.anchor.offsetMm}:{})})};
 }
 const base={type:'changeParts',routeId,routeIds:[routeId]},c=captureNetworkTransaction({model},base),net=partNetwork({originals:c.originals,components:c.components,links:c.localConnections}),piece=net.pieceOf(routeId,id);
 if(!piece||piece.locked||!STRAIGHT.includes(piece.type))return null;
 const side=g=>{const s=net.spans(g).filter(x=>isPipe(x.segment));if(s.length!==1||net.piecesAt(g).length!==1)return 0;const [{route:r,segment}]=s;return size(sub(net.point(r.id,segment.to),net.point(r.id,segment.from)));};
 const d=sub(piece.pts.at(-1),piece.pts[0]),L=size(d),before=side(piece.groups[0]),after=side(piece.groups.at(-1));if(!(L>1)||!before||!after)return null;
 const ref=partRef(piece);return {kind:piece.type,axis:{x:d.x/L,y:d.y/L,z:d.z/L},before,after,ids:piece.rows.map(r=>r.id),command:mm=>({...base,moveParts:[{routeId,id:ref.id}],shift:{x:d.x/L*mm,y:d.y/L*mm,z:d.z/L*mm}})};
}
