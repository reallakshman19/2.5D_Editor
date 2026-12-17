import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {args,getCorpus,digest} from './inventory.mjs';
import {executeCodec} from '../../runtime/dwg/codec-engine.js';
import {executeGeometryCopy} from '../../runtime/dwg/geometry-copy-engine.js';
import {default as reader} from '../../runtime/dwg/generated/codec.mjs';
import {default as writer} from '../../runtime/dwg/generated/geometry-copy.mjs';
import {CadDocumentSession} from '../../js/ui/cad/cad-document-session.js';
import {MoveEntitiesCommand} from '../../core/commands/cad/index.js';
const o=args(),{root,rows}=await getCorpus(o),out=resolve(o.out),results=[];
await mkdir(out,{recursive:true});
for(const id of o.ids.split(',')){
 const row=rows.find(r=>r.id===id);let bytes=await readFile(resolve(root,row.path));
 for(let step=1;step<=5;step++){
  const item={id,step,mode:o.mode,version:row.version,inputHash:digest(bytes)};
  try{
   let r;
   if(o.mode==='geometry-copy'){
    const opened=await executeCodec({op:'open',payload:{bytes}},reader),s=new CadDocumentSession();s.loadDxf(opened.projection,id+'.dxf');
    s.executeCommand(new MoveEntitiesCommand(s.document.modelSpace.map(e=>e.id),1.25,-0.5,0));
    const projection=s.authority.save().bytes;s.authority.close();
    r=await executeGeometryCopy({op:'create-simple',payload:{bytes:projection,version:row.version}},writer,reader);
   }else r=await executeCodec({op:'rewrite',payload:{bytes,version:row.version}},reader);
   bytes=r.bytes;await writeFile(resolve(out,id+'-'+step+'.dwg'),bytes);
   Object.assign(item,{status:o.mode==='geometry-copy'?'PASS_GEOMETRY_ONLY':'PARTIAL_NATIVE',outputHash:r.outputSha256,issueCount:r.issues.length,projectionAudit:r.projectionAudit});
  }catch(e){item.status='FAIL';item.reason=e.message;}
  results.push(item);console.log(id,step,item.status,item.reason||'');await writeFile(resolve(out,'chains.json'),JSON.stringify(results,null,2));
  if(item.status==='FAIL')break;
 }
}
