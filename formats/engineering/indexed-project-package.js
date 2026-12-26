// The directory is at the end of the file so a writer needs no seek and a reader
// needs only three initial slices. All byte offsets address the selected Blob.
const encoder=new TextEncoder(),decoder=new TextDecoder('utf-8',{fatal:true});
const header=encoder.encode('SOLIDPX1'),footer=encoder.encode('SPXIDX01');
const footerBytes=56;
export const INDEXED_PAGE_BYTES=128*1024;
export const INDEXED_DIRECTORY_BYTES=16*1024*1024;
const checksumPattern=/^[\da-f]{64}$/;
const keyPattern=/^[pa][0-9]+$/;
const same=(a,b)=>a.length===b.length&&a.every((value,i)=>value===b[i]);
const positive=n=>Number.isSafeInteger(n)&&n>0;
const hex=data=>Array.from(data,n=>n.toString(16).padStart(2,'0')).join('');
const digest=async data=>new Uint8Array(await crypto.subtle.digest('SHA-256',data));
const stopped=signal=>{if(signal?.aborted)throw new DOMException('Indexed project operation canceled','AbortError');};
export const indexedJsonBytes=value=>encoder.encode(JSON.stringify(value));
export const parseIndexedJson=bytes=>JSON.parse(decoder.decode(bytes));

async function slice(file,start,end){return new Uint8Array(await file.slice(start,end).arrayBuffer());}
export async function isIndexedProject(file){return same(await slice(file,0,header.length),header);}

export async function encodeIndexedPage(raw,signal){
 stopped(signal);
 if(!positive(raw.length)||raw.length>INDEXED_PAGE_BYTES)throw Error('Indexed page exceeds the record page limit');
 let bytes=raw,codec='raw';
 if(typeof CompressionStream==='function'){
  const gzip=new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
  if(gzip.length<raw.length){bytes=gzip;codec='gzip';}
 }
 return {blob:new Blob([bytes]),length:bytes.length,raw:raw.length,codec,sha:hex(await digest(bytes))};
}

function checkDescriptor(p){
 if(!positive(p?.raw)||p.raw>INDEXED_PAGE_BYTES||!positive(p.length)||p.length>p.raw||!checksumPattern.test(p.sha)||
  p.codec!=='gzip'&&(p.codec!=='raw'||p.raw!==p.length))throw Error('Invalid indexed page descriptor');
}
export async function readIndexedPage(part,signal,{decode=true}={}){
 stopped(signal);checkDescriptor(part);
 if(part.blob?.size!==part.length)throw Error('Indexed page is truncated');
 const bytes=new Uint8Array(await part.blob.arrayBuffer());
 if(hex(await digest(bytes))!==part.sha)throw Error('Indexed page checksum failed');
 if(!decode||part.codec==='raw')return bytes;
 if(typeof DecompressionStream!=='function')throw Error('This browser cannot read gzip-compressed project pages');
 const reader=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')).getReader(),out=new Uint8Array(part.raw);
 let offset=0;
 try{
  while(true){
   stopped(signal);
   const {value,done}=await reader.read();if(done)break;
   if(offset+value.length>out.length)throw Error('Indexed page exceeds its declared decoded size');
   out.set(value,offset);offset+=value.length;
  }
 }catch(error){await reader.cancel().catch(()=>{});throw error;}
 finally{reader.releaseLock();}
 if(offset!==out.length)throw Error('Indexed page decoded size differs from the directory');
 return out;
}

export class IndexedPackageWriter{
 constructor(sink,signal){this.sink=sink;this.signal=signal;this.offset=0;this.pages=new Map();this.parts=new Map();}
 async write(chunk){stopped(this.signal);await this.sink.write(chunk);this.offset+=chunk.size??chunk.byteLength;}
 async add(key,part){
  if(this.pages.has(key)||!keyPattern.test(key))throw Error('Invalid or repeated indexed page key');
  checkDescriptor(part);stopped(this.signal);
  if(part.blob?.size!==part.length)throw Error('Indexed page is truncated');
  if(!this.offset)await this.write(header);
  const signature=[part.sha,part.raw,part.codec].join('/');
  let descriptor=this.parts.get(signature);
  if(!descriptor){
   const {length,raw,codec,sha}=part;descriptor={offset:this.offset,length,raw,codec,sha};
   await this.write(part.blob);this.parts.set(signature,descriptor);
  }
  this.pages.set(key,descriptor);
 }
 async finish(layout){
  if(!this.offset)await this.write(header);
  const body=indexedJsonBytes({...layout,format:'solid-plan-indexed',version:1,units:'mm',pages:Object.fromEntries(this.pages)});
  if(body.length>INDEXED_DIRECTORY_BYTES)throw Error('Indexed project directory exceeds the supported size');
  const tail=new Uint8Array(footerBytes),view=new DataView(tail.buffer);
  tail.set(footer);view.setBigUint64(8,BigInt(this.offset),true);view.setBigUint64(16,BigInt(body.length),true);
  tail.set(await digest(body),24);await this.write(body);await this.write(tail);
  return {bytes:this.offset,pages:this.pages.size,directoryBytes:body.length};
 }
}

export async function openIndexedPackage(file){
 if(file.size<header.length+footerBytes||!await isIndexedProject(file))throw Error('Unsupported indexed project header');
 const tail=await slice(file,file.size-footerBytes,file.size),view=new DataView(tail.buffer);
 if(!same(tail.subarray(0,8),footer))throw Error('Incomplete indexed project footer');
 const start=Number(view.getBigUint64(8,true)),length=Number(view.getBigUint64(16,true));
 if(!positive(start)||start<header.length||!positive(length)||length>INDEXED_DIRECTORY_BYTES||start+length+footerBytes!==file.size){
  throw Error('Invalid indexed project directory bounds');
 }
 const bytes=await slice(file,start,start+length);
 if(!same(await digest(bytes),tail.subarray(24)))throw Error('Indexed project directory checksum failed');
 const manifest=parseIndexedJson(bytes);
 if(manifest?.format!=='solid-plan-indexed'||manifest.version!==1||manifest.units!=='mm'||!manifest.pages||
  typeof manifest.pages!=='object'||Array.isArray(manifest.pages))throw Error('Unsupported indexed project directory');
 const physical=new Map();
 for(const [key,part] of Object.entries(manifest.pages)){
  checkDescriptor(part);
  if(!keyPattern.test(key)||!positive(part.offset)||part.offset<header.length||part.offset+part.length>start)throw Error('Indexed page falls outside the payload');
  const previous=physical.get(part.offset);
  if(previous&&(previous.sha!==part.sha||previous.raw!==part.raw||previous.codec!==part.codec||previous.length!==part.length)){
   throw Error('Conflicting descriptions of an indexed page');
  }
  physical.set(part.offset,part);
 }
 let offset=header.length;
 for(const part of [...physical.values()].sort((a,b)=>a.offset-b.offset)){
  if(part.offset!==offset)throw Error('Indexed payload contains an overlap or an unlisted gap');
  offset+=part.length;
 }
 if(offset!==start)throw Error('Indexed payload length differs from the directory');
 return {manifest,directoryBytes:length,fileBytes:file.size,
  part(key){
   const p=manifest.pages[key];if(!p||!Object.hasOwn(manifest.pages,key))throw Error('Unknown indexed page: '+key);
   return {...p,blob:file.slice(p.offset,p.offset+p.length)};
  }};
}

export async function verifyIndexedPayload(source,signal){
 const offsets=new Set();
 for(const key of Object.keys(source.manifest.pages)){
  const part=source.part(key);if(offsets.has(part.offset))continue;
  await readIndexedPage(part,signal);offsets.add(part.offset);
 }
 return {verifiedPages:offsets.size};
}
