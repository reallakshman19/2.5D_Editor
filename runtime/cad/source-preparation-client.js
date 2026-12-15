import {cadLoadCancelled} from '../../core/cad-work-slices.js';
export const nativeSourceWorker=()=>typeof Worker==='undefined'?null:new Worker(new URL('./source-preparation-worker.js',import.meta.url),{type:'module'});
/** Each isolated acquisition job owns one worker; terminating it retires pending work. */
export function prepareSourceInWorker(input,{signal,onProgress,workerFactory=nativeSourceWorker}={}){
 if(signal?.aborted)return Promise.reject(cadLoadCancelled());
 let worker;try{worker=workerFactory();}catch(error){return Promise.reject(error);}
 if(!worker)return Promise.resolve(null);
 return new Promise((resolve,reject)=>{
  let settled=false;
  const finish=(error,packet)=>{if(settled)return;settled=true;signal?.removeEventListener('abort',abort);worker.terminate();error?reject(error):resolve(packet);};
  const abort=()=>finish(cadLoadCancelled());
  const receive=message=>{try{if(message.progress)onProgress?.(message.progress);else if(message.packet)finish(null,message.packet);else finish(Error(message.error||'Invalid source preparation reply'));}catch(error){finish(error);}};
  const fail=error=>finish(Error(error?.message||'Source preparation worker failed'));
  if(typeof worker.addEventListener==='function'){worker.addEventListener('message',e=>receive(e.data));worker.addEventListener('error',fail);worker.addEventListener('messageerror',fail);}
  else{worker.on('message',receive);worker.on('error',fail);worker.on('messageerror',fail);worker.on('exit',code=>fail(Error('Source preparation worker exited: '+code)));}
  signal?.addEventListener('abort',abort,{once:true});
  if(signal?.aborted){abort();return;}
  try{const source=typeof input==='string'?input:input instanceof Uint8Array?new Uint8Array(input):input.slice(0);worker.postMessage({source},typeof source==='string'?[]:[source instanceof Uint8Array?source.buffer:source]);}catch(error){finish(error);}
 });
}
