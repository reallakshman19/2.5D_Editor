import {openIndexedPackage,verifyIndexedPayload} from '../../formats/engineering/indexed-project-package.js';
import {validateIndexedLayout,verifyIndexedNativeHeader} from '../../formats/engineering/indexed-project-layout.js';

const dirName='solid-plan-indexed-staging';
const stale=24*60*60*1000;
const stagePattern=/^stage-[\da-f-]{36}\.part$/;
const check=signal=>{if(signal?.aborted)throw new DOMException('Indexed file operation canceled','AbortError');};

async function diskStage(name,type){
 const root=await globalThis.navigator?.storage?.getDirectory?.();
 if(!root)return null;
 const directory=await root.getDirectoryHandle(dirName,{create:true});
 for await(const [name,entry] of directory.entries())if(entry.kind==='file'&&stagePattern.test(name)){
  try{if(Date.now()-(await entry.getFile()).lastModified>stale)await directory.removeEntry(name);}catch{/* A concurrent tab may own this stage. */}
 }
 const token='stage-'+crypto.randomUUID()+'.part',handle=await directory.getFileHandle(token,{create:true});
 const remove=()=>directory.removeEntry(token).catch(()=>{});
 try{
  const writable=await handle.createWritable();
  return {write:chunk=>writable.write(chunk),async finish(){await writable.close();const saved=await handle.getFile();return new File([saved],name,{type});},
   async abort(){await writable.abort().catch(()=>{});await remove();},remove,token,storage:'OPFS'};
 }catch(error){await remove();throw error;}
}

function boundedStage(name,type,limit){
 const pieces=[];let bytes=0;
 return {write(chunk){
  bytes+=chunk.size??chunk.byteLength;
  if(bytes>limit)throw Error('This output exceeds the bounded download allowance. Local file staging storage is required.');
  pieces.push(chunk);
 },finish(){return new File(pieces,name,{type});},abort(){pieces.length=0;},remove(){pieces.length=0;},storage:'bounded download'};
}

export async function stageIndexedOutput({name,type,limit,handle,signal,verifyProject=false},write){
 let stage;
 try{stage=await diskStage(name,type);}catch{/* Persistent staging is optional for bounded documents. */}
 stage??=boundedStage(name,type,Math.min(limit,16*1024*1024));
 let bytes=0;
 try{
  const report=await write({async write(chunk){check(signal);await stage.write(chunk);bytes+=chunk.size??chunk.byteLength;}});
  check(signal);const file=await stage.finish();
  if(file.size!==bytes)throw Error('Staged file length differs from the written output');
  let verification=null;
  if(verifyProject){
   const reopened=await openIndexedPackage(file);validateIndexedLayout(reopened.manifest);await verifyIndexedNativeHeader(reopened);
   verification=await verifyIndexedPayload(reopened,signal);
  }
  check(signal);
  if(handle){
   // The user destination is opened only after the staged file verifies. The
   // file system access stream commits on close and aborts on a failed copy.
   const target=await handle.createWritable();
   try{await file.stream().pipeTo(target,{signal});}
   catch(error){await target.abort().catch(()=>{});throw error;}
   const written=await handle.getFile();
   if(written.size!==bytes)throw Error('The saved file could not be verified after closing');
   if(verifyProject)await openIndexedPackage(written);
   await stage.remove();return {...report,bytes,verification,storage:stage.storage,delivery:'file',name:handle.name};
  }
  return {...report,bytes,verification,storage:stage.storage,delivery:'download',file,name};
 }catch(error){await stage.abort();throw error;}
}
