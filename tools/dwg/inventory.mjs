import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {resolve,isAbsolute,relative} from 'node:path';
import {createHash} from 'node:crypto';
import {DWG_VERSIONS} from '../../formats/dwg/probe.js';
export const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
export function args(argv=process.argv.slice(2)){
 const o={};for(let i=0;i<argv.length;i+=2)o[argv[i].replace(/^--/,'')]=argv[i+1];return o;
}
export async function getCorpus(options){
 const manifest=JSON.parse(await readFile(options.manifest,'utf8'));
 const root=resolve(options.root||process.env.DWG_CORPUS||'.');
 const rows=[],seen=new Set(),ids=new Set();
 for(const entry of manifest.sources){
  const row={...entry,status:'UNTESTED'};
  try{
    if(ids.has(entry.id))throw Error('Duplicate case ID');
    ids.add(entry.id);
    if(!entry.path||isAbsolute(entry.path)||relative(root,resolve(root,entry.path)).startsWith('..'))throw Error('Invalid or missing relative source path');
    const bytes=await readFile(resolve(root,entry.path));
    row.sha256=digest(bytes);row.byteLength=bytes.length;row.observedVersion=bytes.subarray(0,6).toString('ascii');
    if(seen.has(row.sha256))throw Error('Duplicate source SHA-256');seen.add(row.sha256);
    if(!DWG_VERSIONS.includes(row.observedVersion)||row.byteLength<128)throw Error('Not a plausible supported DWG prefix');
    if(row.observedVersion!==entry.version)throw Error('Wrong planned family');
    row.status='PASS';row.scope='signature and unique bytes only';
  }catch(error){row.reason=error.message;row.status=error.code==='ENOENT'?'UNTESTED':'FAIL';}
  rows.push(row);
 }
 return {root,rows};
}
if(import.meta.url===new URL('file://'+process.argv[1]).href){
 const o=args(),{rows}=await getCorpus(o);await mkdir(o.out,{recursive:true});
 await writeFile(resolve(o.out,'corpus.json'),JSON.stringify({rows},null,2));
 console.log(JSON.stringify({planned:rows.length,prefixPass:rows.filter(x=>x.status==='PASS').length,missing:rows.filter(x=>x.status!=='PASS').map(x=>[x.id,x.reason])}));
}
