// Compare DXF SAT with the REGION payload and owner recovered by both readers.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {devNull} from 'node:os';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {DxfTokenStream} from '../../formats/dxf/parser/dxf-token-stream.js';
import {CadDocumentSession} from '../../js/ui/cad/cad-document-session.js';
import {executeTypedDrawing} from '../../runtime/dwg/typed-drawing-engine.js';
import {executeCodec} from '../../runtime/dwg/codec-engine.js';
import {args,digest} from './inventory.mjs';

function sourceRegions(bytes){
 const rows=[];
 let region=null,modeler=false;
 for(const tag of new DxfTokenStream(bytes).tokens){
  if(tag.code===0){
   region=tag.value.trim()==='REGION'?{chunks:[]}:null;
   if(region)rows.push(region);
   modeler=false;
  }else if(region){
   if(tag.code===5)region.handle=tag.value.trim();
   else if(tag.code===330&&!region.owner)region.owner=tag.value.trim();
   else if(tag.code===100)modeler=tag.value.trim()==='AcDbModelerGeometry';
   else if(modeler&&tag.code===70)region.version=Number(tag.value);
   else if(modeler&&[1,3].includes(tag.code))
    region.chunks.push(tag.value.replaceAll('^ ','^')+(tag.code===1?'\n':''));
  }
 }
 return rows.map(({chunks,...region})=>({...region,sat:Buffer.from(chunks.join(''),'ascii')}));
}

const o=args(),out=resolve(o.out),rows=JSON.parse(await readFile(o.sources)),results=[];
const wasmPath=o['libdxfrw-wasm'];
assert(wasmPath||o.libdxfrw&&o.libredwg,'Provide both standalone readers or a libdxfrw WebAssembly receiver module');
const [writer,reader]=await Promise.all(['typed-drawing','codec'].map(async name=>
 (await import(`../../runtime/dwg/generated/${name}.mjs`)).default));
const dxfrwWasm=wasmPath?(await import(pathToFileURL(resolve(wasmPath)).href)).default:null;
const readerBuildSHA256={
 libdxfrw:digest(await readFile(wasmPath?wasmPath.replace(/\.mjs$/u,'.wasm'):o.libdxfrw)),
 libredwg:digest(await readFile(wasmPath?new URL('../../runtime/dwg/generated/codec.wasm',import.meta.url):o.libredwg)),
};
async function readCandidate(file,bytes){
 if(dxfrwWasm){
  let stdout='',stderr='';
  const m=await dxfrwWasm({noInitialRun:true,print:text=>stdout+=text+'\n',printErr:text=>stderr+=text+'\n'});
  m.FS.writeFile('/input.dwg',bytes);
  assert.equal(m.callMain(['/input.dwg']),0,stderr);
  const {inventory}=await executeCodec({op:'probe',payload:{bytes,includeNativeGraph:true}},reader);
  return {dxfrw:JSON.parse(stdout),redwg:inventory};
 }
 const dxfrw=JSON.parse(execFileSync(o.libdxfrw,[file],{timeout:120000,maxBuffer:16*1024*1024}));
 const inventory=file+'.inventory.json';
 execFileSync(o.libredwg,['dwg',file,inventory,devNull],{timeout:120000});
 return {dxfrw,redwg:JSON.parse(await readFile(inventory))};
}
await mkdir(out,{recursive:true});
for(const row of rows){
 const receipt={id:row.id,target:row.version,readerRuntime:wasmPath?'WebAssembly':'standalone',readerBuildSHA256,regions:[]};
 try{
  const original=await readFile(resolve(o.root||'.',row.path));
  receipt.sourceSHA=digest(original);
  const expected=sourceRegions(original);
  assert(expected.length&&expected.every(x=>x.version===1&&x.sat.length));
  const session=new CadDocumentSession();
  session.loadDxf(original,row.path);
  let bytes;
  try{bytes=session.authority.save().bytes;}finally{session.authority.close();}
  const output=await executeTypedDrawing({op:'typed-create',payload:{bytes,version:row.version}},writer,reader);
  assert(output.bytes,JSON.stringify(output.writerReceipt?.omissions??output.issues));
  assert.equal(output.writerReceipt?.emitFamilies.REGION,expected.length);
  const file=resolve(out,row.id+'.dwg');
  receipt.outputSHA=digest(output.bytes);
  await writeFile(file,output.bytes);
  const {dxfrw,redwg}=await readCandidate(file,output.bytes);
  const maps=new Map(output.writerReceipt.mapping);
  assert.equal(dxfrw.regions.length,expected.length);
  assert.equal(redwg.objects.filter(x=>x.type==='REGION').length,expected.length);
  for(const {handle,owner,sat,version} of expected){
   const mapped=maps.get(handle),mappedOwner=maps.get(owner);
   assert(mapped&&mappedOwner,`Missing REGION mapping ${handle} or owner ${owner}`);
   const a=dxfrw.regions.find(x=>x.handle===mapped);
   const b=redwg.objects.find(x=>x.handleHex===mapped&&x.type==='REGION');
   assert(a&&b,`Missing mapped REGION ${mapped}`);
   assert.equal(a.owner,mappedOwner);
   assert.equal(b.ownerHex,mappedOwner);
   assert.equal(a.version,version);
   assert.equal(b.graph.modelerVersion,version);
   assert(b.graph.modelerPayloadComplete);
   const obfuscated=Buffer.concat(b.graph.modelerPayload.map(x=>Buffer.from(x,'hex')));
   const decoded=Buffer.from(sat.map(x=>x===9?32:x>32?159-x:x));
   const satSHA=digest(sat),redwgSHA=digest(obfuscated),decodedSHA=digest(decoded),dxfrwSHA=digest(Buffer.from(a.satHex,'hex'));
   assert.equal(redwgSHA,satSHA,`Obfuscated SAT mismatch at ${handle}`);
   assert.equal(dxfrwSHA,decodedSHA,`Decoded SAT mismatch at ${handle}`);
   receipt.regions.push({handle,owner,mapped,mappedOwner,satBytes:sat.length,satSHA,redwgSHA,decodedSHA,dxfrwSHA});
  }
  receipt.status='PASS';
 }catch(error){receipt.status='FAIL';receipt.reason=error.message;}
 results.push(receipt);
 await writeFile(resolve(out,'matrix.json'),JSON.stringify(results,null,2));
 console.log(row.id,receipt.status,receipt.regions.length,receipt.reason||'');
 if(global.gc)global.gc();
}
if(!results.length||results.some(row=>row.status!=='PASS'))process.exitCode=1;
