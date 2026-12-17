import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {CadDocumentSession} from '../../js/ui/cad/cad-document-session.js';
import {executeCodec} from '../../runtime/dwg/codec-engine.js';
import {args,getCorpus,digest} from './inventory.mjs';
const o=args(),{root,rows}=await getCorpus(o),out=resolve(o.out);
await mkdir(out,{recursive:true});
const {default:module}=await import('../../runtime/dwg/generated/codec.mjs');
const pairs=[];
for(const id of o.ids.split(',')){
 const row=rows.find(r=>r.id===id),bytes=await readFile(resolve(root,row.path));
 for(let n=0;n<Number(o.repeat);n++){
  const receipt={id,n,sha256:digest(bytes),sourceBytes:bytes.length};
  try{
   const start=performance.now(),r=await executeCodec({op:'open',payload:{bytes}},module);
   receipt.decodeAndProjectMs=performance.now()-start;receipt.entityObjects=r.inventory.objects.filter(x=>x.entity).length;
   receipt.projectionBytes=r.projection.length;receipt.warnings=r.issues.length;
   const baseline=performance.now(),session=new CadDocumentSession();
   session.loadDxf(r.projection,id+'.dxf');receipt.dxfLoadMs=performance.now()-baseline;receipt.geometryEntities=session.document.entities.length;
   receipt.dwgTotalMs=receipt.decodeAndProjectMs+receipt.dxfLoadMs;receipt.rssBytes=process.memoryUsage().rss;
   receipt.status=session.document.readOnly?'FAIL_READ_ONLY_PROJECTION':'MEASURED';receipt.primitiveCount=session.renderModel.primitives.length;session.authority.close();
  }catch(e){receipt.status='FAIL';receipt.reason=e.message;}
  pairs.push(receipt);await writeFile(resolve(out,'timings.json'),JSON.stringify(pairs,null,2));
 }
}
