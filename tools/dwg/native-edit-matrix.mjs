import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {args,getCorpus} from './inventory.mjs';
import {CadDocumentSession} from '../../js/ui/cad/cad-document-session.js';
import {EditGeometryCommand,MoveEntitiesCommand,ChangePropertiesCommand,EditTextCommand} from '../../core/commands/cad/index.js';
import {buildColorPropertyPatch} from '../../js/ui/cad/cad-inspector-adapter.js';
import {bindProjection} from '../../formats/dwg/identity.js';
import {executeCodec} from '../../runtime/dwg/codec-engine.js';
import {default as reader} from '../../runtime/dwg/generated/codec.mjs';
import {execFileSync} from 'node:child_process';
const o=args(),{root,rows}=await getCorpus(o),out=resolve(o.out),results=[];
await mkdir(out,{recursive:true});
const order=['LINE','CIRCLE','ARC','POINT','INSERT'];
for(const row of rows.filter(r=>r.status==='PASS'&&(!o.ids||o.ids.split(',').includes(r.id)))){
 const record={id:row.id,version:row.version,holdout:row.holdout,sourceSHA:row.sha256};
 try{
  const bytes=await readFile(resolve(root,row.path)),source=await executeCodec({op:'open',payload:{bytes}},reader);
  const s=new CadDocumentSession();s.loadDxf(source.projection,row.path);
  const binding=bindProjection(s.document,source.inventory,source.sourceSha256);
  const candidates=s.document.modelSpace.filter(e=>binding.byEditorId.has(e.id)&&order.includes(e.type));
  const e=order.map(type=>candidates.find(x=>x.type===type)).find(Boolean)||s.document.modelSpace.find(x=>['TEXT','MTEXT','LWPOLYLINE','POLYLINE','ELLIPSE','HATCH'].includes(x.type)&&!s.document.getLayer(x.layerId)?.locked)||s.document.modelSpace.find(x=>!s.document.getLayer(x.layerId)?.locked)||s.document.entities.find(x=>!s.document.getLayer(x.layerId)?.locked);
  if(!e)throw Error('No editable model-space root operand');
  const g=structuredClone(e.geometry);record.operand={type:e.type,handle:e.handle,owner:binding.byEditorId.get(e.id)?.ownerHex??null,before:g};
  let update;
  if(e.type==='LINE')update={end:{...g.end,x:g.end.x+12.5}};
  else if(e.type==='CIRCLE'||e.type==='ARC')update={radius:g.radius+1.25};
  else if(e.type==='POINT')update={point:{...g.point,x:g.point.x+1.25}};
  else if(e.type==='INSERT')update={rotation:g.rotation+2.5};
  else if(['TEXT','MTEXT'].includes(e.type)){update={text:String(e.attributes.text||'')+' [DWG interoperability]'};s.executeCommand(new EditTextCommand(e.id,update));record.editKind='text';}
  else {update=buildColorPropertyPatch(e.style.colorIndex===1?2:1);s.executeCommand(new ChangePropertiesCommand([e.id],update));record.editKind='style';}
  if(!record.editKind){s.executeCommand(e.type==='POINT'?new MoveEntitiesCommand([e.id],1.25,0,0):new EditGeometryCommand(e.id,update));record.editKind='geometry';}
  record.expected=update;const edited=s.document.getEntity(e.id);record.observed=structuredClone(record.editKind==='style'?edited.style:record.editKind==='text'?{text:edited.attributes.text}:edited.geometry);
  const snapshot=s.authority.save().bytes;s.authority.close();
  const r=await executeCodec({op:'apply',payload:{bytes,sourceSha256:source.sourceSha256,originalProjection:source.projection,editedProjection:snapshot,version:row.version}},reader);
  record.issues=r.issues.length;record.patches=r.patches;
  await writeFile(resolve(out,row.id+'.receipt.json'),JSON.stringify({...r,bytes:undefined},null,2));
  if(r.requiresConversion){record.status='CONVERSION_REQUIRED';record.reason=r.issues.slice(0,4).map(x=>x.code).join(', ');}
  else {
   const path=resolve(out,row.id+'.dwg');await writeFile(path,r.bytes);record.status='PARTIAL_NATIVE';record.outputSHA=r.outputSha256;
   if(o.reader)try{const independent=execFileSync(o.reader,[path],{encoding:'utf8'});await writeFile(path+'.independent.txt',independent);record.independentRead='PASS';}catch(e){record.independentRead='FAIL';record.receiverError=e.message;}
  }
 }catch(error){record.status='FAIL';record.reason=error.message;}
 results.push(record);await writeFile(resolve(out,'matrix.json'),JSON.stringify(results,(key,value)=>["rawTags","stream","source"].includes(key)?undefined:value,2));console.log(row.id,record.status,record.reason||'');
}
