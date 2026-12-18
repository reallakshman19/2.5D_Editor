import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {execFileSync} from 'node:child_process';
import {CadDocumentSession} from '../../js/ui/cad/cad-document-session.js';
import {EditGeometryCommand} from '../../core/commands/cad/index.js';
import {executeCodec} from '../../runtime/dwg/codec-engine.js';
import {args} from './inventory.mjs';
const o=args(),out=resolve(o.out);await mkdir(out,{recursive:true});
const {default:codec}=await import('../../runtime/dwg/generated/codec.mjs');
const receipts=[];
for(const [type,path] of [['ARC',o.arc],['CIRCLE',o.circle]]){
 const bytes=await readFile(path),opened=await executeCodec({op:'open',payload:{bytes}},codec);
 const session=new CadDocumentSession();session.loadDxf(opened.projection,type+'.dwg');
 const e=session.document.entities.find(x=>x.type===type),receipt={type,sourceSha256:opened.sourceSha256,handle:e?.handle,original:e?.geometry};
 try{
  if(!e)throw Error('No source entity');
  const target=type==='ARC'?{center:{...e.geometry.center,z:e.geometry.center.z+10},startAngle:330,endAngle:20}:{radius:e.geometry.radius+12.5,center:{...e.geometry.center,z:e.geometry.center.z+10}};
  session.executeCommand(new EditGeometryCommand(e.id,target));receipt.expected=session.document.getEntity(e.id).geometry;
  const r=await executeCodec({op:'apply',payload:{bytes,originalProjection:opened.projection,editedProjection:session.authority.save().bytes,version:'AC1015'}},codec);
  receipt.issues=r.issues;receipt.patches=r.patches;
  if(!r.bytes)throw Error('Native patch not encoded');
  const file=resolve(out,type+'-edit.dwg');await writeFile(file,r.bytes);
  receipt.native=r.inventory.objects.find(x=>x.handleHex===e.handle);
  receipt.independent=execFileSync(o.reader,[file],{encoding:'utf8'});receipt.status='PARTIAL';
 }catch(error){receipt.status='FAIL';receipt.reason=error.message;}
 receipts.push(receipt);await writeFile(resolve(out,'curves.json'),JSON.stringify(receipts,null,2));
}
