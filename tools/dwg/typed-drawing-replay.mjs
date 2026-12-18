import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {args,getCorpus,digest} from './inventory.mjs';
import {CadDocumentSession} from '../../js/ui/cad/cad-document-session.js';
import {EditGeometryCommand,MoveEntitiesCommand} from '../../core/commands/cad/index.js';
import {bindProjection} from '../../formats/dwg/identity.js';
import {executeCodec} from '../../runtime/dwg/codec-engine.js';
import {executeTypedDrawing} from '../../runtime/dwg/typed-drawing-engine.js';
import writer from '../../runtime/dwg/generated/typed-drawing.mjs';
import reader from '../../runtime/dwg/generated/codec.mjs';
import {DWG_VERSIONS} from '../../formats/dwg/probe.js';
import {execFileSync} from 'node:child_process';
const o=args(),{root,rows}=await getCorpus(o),out=resolve(o.out),results=[];
await mkdir(out,{recursive:true});
for(const row of rows.filter(x=>!o.ids||o.ids.split(',').includes(x.id))){
 const r={id:row.id,version:row.version,holdout:row.holdout,sourceSHA:row.sha256};
 const started=performance.now();try{
  if(row.status!=='PASS')throw Error(row.reason||'Source unavailable');
  const bytes=await readFile(resolve(root,row.path));r.target=o.cycle==='yes'?DWG_VERSIONS[(DWG_VERSIONS.indexOf(row.version)+1)%DWG_VERSIONS.length]:row.version;let payload={bytes,version:r.target};
  if(o.edit==='yes'){
    const source=await executeCodec({op:'open',payload:{bytes}},reader),session=new CadDocumentSession();session.loadDxf(source.projection,row.path);
    const binding=bindProjection(session.document,source.inventory,source.sourceSha256);
    const e=session.document.modelSpace.find(e=>binding.byEditorId.has(e.id)&&['LINE','CIRCLE','ARC','POINT'].includes(e.type));
    if(!e)throw Error('No supported authoritative model edit');
    const g=structuredClone(e.geometry);r.operand={type:e.type,handle:e.handle,owner:binding.byEditorId.get(e.id).ownerHex,before:g};
    const update=e.type==='LINE'?{end:{...g.end,x:g.end.x+12.5}}:e.type==='POINT'?{point:{...g.point,x:g.point.x+1.25}}:{radius:g.radius+1.25};
    session.executeCommand(e.type==='POINT'?new MoveEntitiesCommand([e.id],1.25,0,0):new EditGeometryCommand(e.id,update));r.expected=update;r.observed=session.document.getEntity(e.id).geometry;
    payload={...payload,sourceSha256:source.sourceSha256,originalProjection:source.projection,editedProjection:session.authority.save().bytes};session.authority.close();
  }
  const result=await executeTypedDrawing({op:o.edit==='yes'?'typed-apply':'typed-rewrite',payload},writer,reader);
  r.writer=result.writerReceipt?{sourceFrames:result.writerReceipt.sourceFrames,emittedEntities:result.writerReceipt.emittedEntities,readFamilies:result.writerReceipt.readFamilies,emitFamilies:result.writerReceipt.emitFamilies,omissions:result.writerReceipt.omissions,failures:result.writerReceipt.failures}:null;
  r.graph=result.nativeGraphAudit;r.issues=result.issues?.length;r.patches=result.patches;
  await writeFile(resolve(out,row.id+'.receipt.json'),JSON.stringify({...result,bytes:undefined,inventory:undefined},null,2));
  if(!result.bytes){r.status='NO_BINARY';r.reason=result.issues?.slice(-5).map(x=>x.code+': '+x.message).join('; ');}
  else{
    const destination=resolve(out,row.id+'.dwg');await writeFile(destination,result.bytes);r.outputSHA=digest(result.bytes);r.status='PARTIAL_TYPED_COPY';
    // Native standalone decoder, outside JS/WASM writer and receiver.
    if(o.reader){try{execFileSync(o.reader,['dwg',destination,destination+'.inventory.json',destination+'.dxf'],{encoding:'utf8',timeout:60000,stdio:['ignore','pipe','pipe']});r.nativeReopen='PASS';}catch(e){r.nativeReopen='FAIL';r.reason=e.message;}}
  }
 }catch(error){r.status='FAIL';r.reason=error.message;}
 r.elapsedMs=performance.now()-started;results.push(r);await writeFile(resolve(out,'matrix.json'),JSON.stringify(results,null,2));console.log(row.id,r.status,r.graph?.verifiedPatches??'',r.reason?.slice(0,160)||'');if(global.gc)global.gc();
}
