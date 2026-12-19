import {executeCodec} from './codec-engine.js';
import {executeGeometryCopy} from './geometry-copy-engine.js';
import {executeTypedDrawing} from './typed-drawing-engine.js';
import {readOnlyDwg} from './read-only-codec.js';
self.onmessage=async({data:job})=>{
  const {jobId,generation,revision}=job;
  try{
    let createModule,result;
    try{({default:createModule}=await import('./generated/codec.mjs'));}
    catch{
      if(job.op!=='open'&&job.op!=='probe')throw Error('Binary writer not installed. Build the pinned codec locally; Export DXF remains available.');
      let reader;
      try{({default:reader}=await import('./generated/read-only.mjs'));}
      catch{throw Error('DWG reader unavailable in this preview. Use a local preview with the DWG codec installed or open a DXF copy.');}
      result=await readOnlyDwg(new Uint8Array(job.payload.bytes),reader);
    }
    if(!result&&['typed-create','typed-apply','typed-rewrite'].includes(job.op)){
      let writer;try{({default:writer}=await import('./generated/typed-drawing.mjs'));}catch{throw Error('Optional typed DWG writer not installed; build the pinned local codec or choose another explicit copy method');}
      result=await executeTypedDrawing(job,writer,createModule);
    }
    if(!result&&job.op==='create-simple'){
      let writer;
      try{({default:writer}=await import('./generated/geometry-copy.mjs'));}
      catch{if(job.payload.version!=='AC1015')throw Error('Modern geometry-copy writer not installed; build the optional local libdxfrw codec or choose AC1015');}
      if(writer)result=await executeGeometryCopy(job,writer,createModule);
    }
    if(!result)result=await executeCodec(job,createModule);
    const transfers=[];
    for(const key of ['bytes','projection'])if(result[key])transfers.push(result[key].buffer);
    self.postMessage({jobId,generation,revision,ok:true,...result},transfers);
  }catch(error){self.postMessage({jobId,generation,revision,ok:false,error:String(error?.message||error)});}
};
