let sequence=0;
export function createDwgClient(){
  let active=null;
  function cancel(){
    if(!active)return;
    const job=active;active=null;job.worker.terminate();
    job.reject(Object.assign(Error('DWG operation superseded'),{code:'CAD_LOAD_SUPERSEDED'}));
  }
  function run(op,payload,{generation=0,revision=0,transfer=[]}={}){
    cancel();
    const worker=new Worker(new URL('./codec.worker.js',import.meta.url),{type:'module'});
    const jobId='dwg:'+ ++sequence;
    return new Promise((resolve,reject)=>{
      active={worker,reject,jobId};
      const finish=(value,error)=>{
        if(active?.jobId!==jobId)return;
        active=null;worker.terminate();error?reject(error):resolve(value);
      };
      worker.onmessage=({data})=>{
        if(data.jobId!==jobId||data.generation!==generation||data.revision!==revision)return;
        finish(data,data.ok?null:Error(data.error));
      };
      worker.onerror=e=>finish(null,Error(e.message||'DWG worker failed'));
      worker.onmessageerror=()=>finish(null,Error('DWG worker response could not be decoded'));
      try{worker.postMessage({jobId,generation,revision,op,payload},transfer);}
      catch(error){finish(null,error);}
    });
  }
  return {run,cancel};
}
