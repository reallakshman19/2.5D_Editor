import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {args,digest} from './inventory.mjs';
import {CadDocumentSession} from '../../js/ui/cad/cad-document-session.js';
import {executeCodec} from '../../runtime/dwg/codec-engine.js';
import {default as reader} from '../../runtime/dwg/generated/codec.mjs';
import {executeTypedDrawing} from '../../runtime/dwg/typed-drawing-engine.js';
import {execFileSync} from 'node:child_process';
const o=args(),out=resolve(o.out),root=resolve(o.root||'.');await mkdir(out,{recursive:true});
const sources=JSON.parse(await readFile(o.sources)),rows=[];
for(const source of sources){
 const started=performance.now(),file=resolve(root,source.path),bytes=await readFile(file),row={...source,sha256:digest(bytes),size:bytes.length};
 try{
  const session=new CadDocumentSession();session.loadDxf(bytes,source.path);
  row.entityCount=session.document.entityIndex.size;
  const projection=session.authority.save().bytes;session.authority.close();
  const result=o.method==='typed'?await executeTypedDrawing({op:'typed-create',payload:{bytes:projection,version:source.version}},(await import('../../runtime/dwg/generated/typed-drawing.mjs')).default,reader):await executeCodec({op:'create',payload:{bytes:projection,version:source.version}},reader);
  if(!result.bytes){await writeFile(resolve(out,source.id+'.failure.json'),JSON.stringify(result,null,2));throw Error(result.issues?.at(-1)?.message||'No binary produced');}
  const path=resolve(out,source.id+'.dwg');await writeFile(path,result.bytes);
  Object.assign(row,{status:'PARTIAL',outputSha256:result.outputSha256,projectionAudit:result.projectionAudit,issues:result.issues.length});
  await writeFile(path+'.receipt.json',JSON.stringify({...result,bytes:undefined},null,2));
  if(o.reader)try{execFileSync(o.reader,['dwg',path,path+'.native.json',path+'.native.dxf']);row.nativeRead='PASS';}catch(e){row.nativeRead='FAIL';row.nativeError=e.message;}
 }catch(e){row.status='FAIL';row.reason=e.message;}
 row.elapsedMs=performance.now()-started;rows.push(row);await writeFile(resolve(out,'conversions.json'),JSON.stringify(rows,null,2));console.log(row.id,row.status,row.reason||'');
}
