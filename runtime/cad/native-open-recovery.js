/** An opening worker has not received a mutating command yet. On inactivity,
 * retire that exclusive writer and let the session use its acknowledged source.
 * Progress is receipt-correlated; large active checkpoints are not time-limited.
 * Timeout is a user-configurable runtime policy, not an engineering constraint. */
export async function openNativeCheckpoint(client,params,stallMs){
 if(!(Number.isFinite(stallMs)&&stallMs>0))return client.openDocument(params);
 let timer,unsubscribe,settled=false;
 const transport=client.transport;
 try{
  return await new Promise((resolve,reject)=>{
   const arm=()=>{if(settled)return;clearTimeout(timer);timer=setTimeout(()=>{
    if(settled)return;settled=true;
    const phase=transport.openWire?.phase||'no-worker-receipt';
    const error=Object.assign(Error('Native open stalled during '+phase+' for '+stallMs+' ms; unacknowledged worker retired'),{code:'CAD_NATIVE_OPEN_STALLED',openWire:transport.openWire});
    reject(error);
   },stallMs);};
   unsubscribe=transport.onOpenProgress?.(arm);arm();
   client.openDocument(params).then(value=>{if(!settled){settled=true;resolve(value);}},error=>{if(!settled){settled=true;reject(error);}});
  });
 }finally{settled=true;clearTimeout(timer);unsubscribe?.();}
}
