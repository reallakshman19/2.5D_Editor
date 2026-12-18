import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {args,getCorpus,digest} from './inventory.mjs';
import {executeCodec} from '../../runtime/dwg/codec-engine.js';
const o=args(),{root,rows}=await getCorpus(o);
const {default:createModule}=await import('../../runtime/dwg/generated/codec.mjs');
await mkdir(o.out,{recursive:true});
const receipt=[];
for(const row of rows){
 if(row.status!=='PASS'||(row.holdout&&!o.holdout)||(o.holdout==='only'&&!row.holdout)){receipt.push({...row,status:'UNTESTED',reason:row.reason||'Blind case reserved'});continue;}
 const bytes=await readFile(resolve(root,row.path));
 const run=async(op,payload)=>executeCodec({op,payload},createModule);
 for(const op of ['open','rewrite']){
  const started=performance.now();
  try{
   const r=await run(op,{bytes,version:row.version});
   if(r.bytes)await writeFile(resolve(o.out,row.id+'-'+op+'.dwg'),r.bytes);
   if(r.projection)await writeFile(resolve(o.out,row.id+'.dxf'),r.projection);
   await writeFile(resolve(o.out,row.id+'-'+op+'.json'),JSON.stringify({...r,bytes:undefined,projection:undefined}));
   receipt.push({caseId:row.id,operation:op,sourceSha256:row.sha256,requestedVersion:row.version,observedVersion:r.version,outputSha256:r.bytes?digest(r.bytes):undefined,status:r.issues.length||op==='rewrite'?'PARTIAL':'PASS',issues:r.issues.length,elapsedMs:performance.now()-started,verification:r.verification});
  }catch(error){receipt.push({caseId:row.id,operation:op,status:'FAIL',reason:error.message,elapsedMs:performance.now()-started});}
 }
 await writeFile(resolve(o.out,'cases.json'),JSON.stringify(receipt,null,2));
}
