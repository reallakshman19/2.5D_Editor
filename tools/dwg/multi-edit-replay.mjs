import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {CadDocumentSession} from '../../js/ui/cad/cad-document-session.js';
import {EditGeometryCommand,MoveEntitiesCommand} from '../../core/commands/cad/index.js';
import {executeCodec} from '../../runtime/dwg/codec-engine.js';
import {args} from './inventory.mjs';
const o=args(),out=resolve(o.out);await mkdir(out,{recursive:true});
const {default:codec}=await import('../../runtime/dwg/generated/codec.mjs');
const bytes=await readFile(o.source),opened=await executeCodec({op:'open',payload:{bytes}},codec);
const session=new CadDocumentSession();session.loadDxf(opened.projection,'source.dwg');
const supported=session.document.entities.filter(e=>['LINE','ARC','CIRCLE','POINT','INSERT'].includes(e.type));
const receipts=[],delta=0.125;
for(let i=0;i<50;i++){
 const e=session.document.getEntity(supported[i%supported.length].id),g=structuredClone(e.geometry);
 let target;
 if(e.type==='LINE')target={end:{...g.end,x:g.end.x+delta,z:g.end.z+delta}};
 else if(e.type==='ARC'||e.type==='CIRCLE')target={radius:g.radius+delta};
 else if(e.type==='POINT')target={point:{...g.point,y:g.point.y-delta}};
 else if(e.type==='INSERT')target={rotation:g.rotation+delta};
 const row={i,type:e.type,handle:e.handle,before:g,target};try{
  session.executeCommand(e.type==="POINT"?new MoveEntitiesCommand([e.id],0,-delta,0):new EditGeometryCommand(e.id,target));
  const actual=structuredClone(session.document.getEntity(e.id).geometry);
  Object.entries(target).forEach(([k,v])=>assert.deepEqual(actual[k],v));
  session.undo();assert.deepEqual(session.document.getEntity(e.id).geometry,g);
  session.redo();assert.deepEqual(session.document.getEntity(e.id).geometry,actual);
  row.status='PASS';row.actual=actual;
 }catch(error){row.status='FAIL';row.reason=error.message;}
 receipts.push(row);
}
await writeFile(resolve(out,'50-edits.json'),JSON.stringify(receipts,null,2));
try{
 const r=await executeCodec({op:'apply',payload:{bytes,sourceSha256:opened.sourceSha256,version:'AC1015',originalProjection:opened.projection,editedProjection:session.authority.save().bytes}},codec);
 const receipt={...r,bytes:undefined,inventory:undefined,source:opened.sourceSha256};
 if(r.bytes){const file=resolve(out,'50-edits.dwg');await writeFile(file,r.bytes);
  try{receipt.independent=execFileSync(o.reader,[file],{encoding:'utf8'});}catch(error){receipt.independentError=error.message;}
 }
 await writeFile(resolve(out,'50-edits-save.json'),JSON.stringify(receipt,null,2));
}catch(error){await writeFile(resolve(out,'50-edits-save.json'),JSON.stringify({status:'FAIL',reason:error.message}));}
