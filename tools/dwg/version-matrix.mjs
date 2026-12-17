import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {execFileSync} from 'node:child_process';
import {executeCodec} from '../../runtime/dwg/codec-engine.js';
import {DWG_VERSIONS} from '../../formats/dwg/probe.js';
import {args,getCorpus,digest} from './inventory.mjs';
const o=args(),{root,rows}=await getCorpus(o),out=resolve(o.out);
await mkdir(out,{recursive:true});const {default:codec}=await import('../../runtime/dwg/generated/codec.mjs');
const cases=rows.filter(r=>r.holdout||/^D(0[1-9]|1[0-2])$/.test(r.id)),receipts=[];
for(const row of cases){
 const bytes=await readFile(resolve(root,row.path));
 for(const version of DWG_VERSIONS){
  const start=performance.now(),item={id:row.id,sourceVersion:row.version,requestedVersion:version,sourceSha256:row.sha256};
  try{
   const result=await executeCodec({op:'rewrite',payload:{bytes,version}},codec);
   const path=resolve(out,row.id+'-'+version+'.dwg');await writeFile(path,result.bytes);
   item.observedVersion=result.version;item.outputSha256=digest(result.bytes);item.bytes=result.bytes.length;
   item.issueCount=result.issues.length;item.status='PARTIAL';
   if(o.reader){try{const observed=execFileSync(o.reader,[path],{encoding:'utf8',maxBuffer:20*1024*1024});await writeFile(path+'.independent.txt',observed);item.independent='OPENED';}
    catch(error){item.independent='FAILED';item.status='FAIL';item.independentError=error.message;}}
  }catch(error){item.status='FAIL';item.reason=error.message;}
  item.elapsedMs=performance.now()-start;receipts.push(item);
  await writeFile(resolve(out,'version-matrix.json'),JSON.stringify(receipts,null,2));
 }
}
