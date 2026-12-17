import {executeCodec} from './codec-engine.js';
import {readOnlyDwg} from './read-only-codec.js';
self.onmessage=async({data:job})=>{
  const {jobId,generation,revision}=job;
  try{
    let createModule,result;
    try{({default:createModule}=await import('./generated/codec.mjs'));}
    catch(error){
      if(job.op!=='open'&&job.op!=='probe')throw Error('Binary writer not installed. Build the pinned codec locally; Export DXF remains available.');
      const {default:reader}=await import('./generated/read-only.mjs');
      result=await readOnlyDwg(new Uint8Array(job.payload.bytes),reader);
    }
    if(!result)result=await executeCodec(job,createModule);
    const transfers=[];
    for(const key of ['bytes','projection'])if(result[key])transfers.push(result[key].buffer);
    self.postMessage({jobId,generation,revision,ok:true,...result},transfers);
  }catch(error){self.postMessage({jobId,generation,revision,ok:false,error:String(error?.message||error)});}
};
