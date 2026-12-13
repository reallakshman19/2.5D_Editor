// Explicit station/offset intent. No inferred host or hidden displacement.
export function readSupportPlacement({routeId,segmentId,station,placement,offsets=[]}){
 if(!routeId||!segmentId||!placement)throw Error('Choose host route, span, explicit station and placement');
 if(station==null||String(station).trim()===''||!Number.isFinite(Number(station))||Number(station)<0)throw Error('Enter a finite nonnegative station in mm');
 if(!['KEEP_POSITION','MOVE_TO_STATION','KEEP_OFFSET_POSITION','MOVE_WITH_OFFSET'].includes(placement))throw Error('Choose an explicit placement method');
 let offsetMm;
 if(placement==='MOVE_WITH_OFFSET'){
  if(offsets.length!==3||offsets.some(v=>v==null||String(v).trim()===''||!Number.isFinite(Number(v))))throw Error('Enter explicit X, Y and Z offset values');
  offsetMm=Object.fromEntries(['x','y','z'].map((k,i)=>[k,Number(offsets[i])]));
 }
 return {routeId,segmentId,stationMm:Number(station),placement,...(offsetMm?{offsetMm}:{})};
}
export function changedSupportRoutes(before,after){
 const byId=new Map(before.routes.map(r=>[r.id,r]));
 return after.routes.filter(r=>r!==byId.get(r.id));
}
