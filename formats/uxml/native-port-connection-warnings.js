// ENDPOINT is the native unconnected sentinel; all other explicit port IDs
// must identify a unique reciprocal target. Warning only, never repair source.
export function nativePortConnectionWarnings(ports=[]){
 const ids=new Map();for(const p of ports)ids.set(p.id,ids.has(p.id)?null:p);
 const rows=[];
 for(const p of ports){
  const target=p.connectsTo;
  if(target==null||target===''||target==='ENDPOINT')continue;
  const t=ids.get(target),reason=target===p.id?'self connected port':!t?'missing or ambiguous connected port target':t.connectsTo!==p.id?'non-reciprocal native port connection':null;
  if(reason)rows.push({schema:'native-port-connection-warning/1',record:structuredClone(p),target,reason,message:p.id+': '+reason+' ('+String(target)+'); original connection retained, connectivity unverified'});
 }
 return rows;
}
