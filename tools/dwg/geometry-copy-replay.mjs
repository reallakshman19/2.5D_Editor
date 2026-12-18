import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {args,getCorpus} from './inventory.mjs';
import {executeCodec} from '../../runtime/dwg/codec-engine.js';
import {executeGeometryCopy} from '../../runtime/dwg/geometry-copy-engine.js';
import {default as reader} from '../../runtime/dwg/generated/codec.mjs';
import {default as writer} from '../../runtime/dwg/generated/geometry-copy.mjs';
import {DWG_VERSIONS} from '../../formats/dwg/probe.js';
import {execFileSync} from 'node:child_process';
const o=args(),{root,rows}=await getCorpus(o),out=resolve(o.out);
await mkdir(out,{recursive:true});
const results=[];
for(const row of rows.filter(r=>o.ids.split(',').includes(r.id)&&r.status==='PASS')){
 const source=await executeCodec({op:'open',payload:{bytes:await readFile(resolve(root,row.path))}},reader);
 for(const version of DWG_VERSIONS){
  const record={id:row.id,sourceSHA:row.sha256,version,scope:'explicit geometry-only copy'};
  try{
   const r=await executeGeometryCopy({op:'create-simple',payload:{bytes:source.projection,version}},writer,reader);
   const path=resolve(out,row.id+'-'+version+'.dwg');await writeFile(path,r.bytes);
   if(o.reader)execFileSync(o.reader,['dwg',path,path+'.independent.json',path+'.independent.dxf'],{encoding:'utf8'});
   Object.assign(record,{status:'PASS',bytes:r.bytes.length,outputSHA:r.outputSha256,elapsedMs:r.elapsedMs,verification:r.verification});
  }catch(e){Object.assign(record,{status:'FAIL',reason:e.message});}
  results.push(record);console.log(record.id,version,record.status,record.reason||'');
  await writeFile(resolve(out,'matrix.json'),JSON.stringify(results,null,2));
 }
}
