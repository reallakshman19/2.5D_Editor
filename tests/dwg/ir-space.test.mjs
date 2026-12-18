import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {DxfDocumentParser} from '../../formats/dxf/parser/dxf-document-parser.js';
import {bindProjection} from '../../formats/dwg/identity.js';
import {diffProjection} from '../../formats/dwg/diff.js';
import {executeCodec} from '../../runtime/dwg/codec-engine.js';
import {CadDocumentSession} from '../../js/ui/cad/cad-document-session.js';
import {EditGeometryCommand} from '../../core/commands/cad/index.js';

const root=process.env.DWG_CORPUS;
const opts={skip:!root&&'Set DWG_CORPUS to root of authentic pinned DWG inputs and build native codec'};
const sources=JSON.parse(await readFile(new URL('./corpus.json',import.meta.url))).sources;
async function open(id){
  const p=sources.find(s=>s.id===id);
  const original=await readFile(resolve(root,p.path));
  const {default:createModule}=await import('../../runtime/dwg/generated/codec.mjs');
  const source=await executeCodec({op:'open',payload:{bytes:original}},createModule);
  return {source,original,createModule};
}
function insertSpaceTag(bytes,handle,code,value){
  const doc=DxfDocumentParser.parse(bytes),e=doc.getEntity(handle);
  const base=e.source.rawTags.find(t=>t.code===100&&t.value==='AcDbEntity');
  assert(base,'Real entity base subclass absent');
  const newline=Buffer.from(bytes).includes(Buffer.from('\r\n'))?'\r\n':'\n';
  return Buffer.concat([Buffer.from(bytes.subarray(0,base.end)),Buffer.from(String(code)+newline+value+newline),Buffer.from(bytes.subarray(base.end))]);
}
test('IR C3 source-space custody: actual D01, clean patch and two false paper projections',opts,async()=>{
  const {source,original,createModule}=await open('D01'),session=new CadDocumentSession();
  session.loadDxf(source.projection,'D01.dxf');
  const e=session.document.getEntity('1CA');
  assert.equal(e.space,'model');
  const native=source.inventory.objects.find(x=>x.handleHex==='1CA');
  assert.equal(native.space,'model');
  assert.equal(bindProjection(session.document,source.inventory,source.sourceSha256).byEditorId.get(e.id).ownerHex,'1F');
  session.executeCommand(new EditGeometryCommand(e.id,{end:{...e.geometry.end,x:e.geometry.end.x+12.5}}));
  const edited=session.authority.save().bytes;
  const good=diffProjection(source.projection,edited,source.inventory);
  assert.equal(good.issues.length,0);assert.equal(good.patches.length,1);
  const saved=await executeCodec({op:'apply',payload:{bytes:original,sourceSha256:source.sourceSha256,
    version:'AC1015',originalProjection:source.projection,editedProjection:edited}},createModule);
  assert(saved.bytes);
  assert.notEqual(saved.outputSha256,source.sourceSha256);
  assert.equal(saved.editVerification.status,'verified');
  assert.equal(saved.editVerification.verified,1);
  for(const [code,value] of [[67,'1'],[410,'Layout1']]){
    const badOriginal=insertSpaceTag(source.projection,'1CA',code,value);
    const badEdited=insertSpaceTag(edited,'1CA',code,value);
    const parsed=DxfDocumentParser.parse(badOriginal),wrong=parsed.getEntity('1CA');
    assert(!parsed.readOnly);assert.equal(wrong.space,'paper');
    const binding=bindProjection(parsed,source.inventory,source.sourceSha256);
    assert(!binding.byEditorId.has(wrong.id));
    assert(binding.issues.some(i=>i.handleHex==='1CA'&&i.code==='SPACE_MISMATCH'));
    const rejected=diffProjection(badOriginal,badEdited,source.inventory);
    assert.equal(rejected.patches.length,0);assert(rejected.issues.some(i=>i.code==='SPACE_MISMATCH'));
    const onlyEdited=diffProjection(source.projection,badEdited,source.inventory);
    assert.equal(onlyEdited.patches.length,0);assert(onlyEdited.issues.some(i=>i.code==='SPACE_MISMATCH'));
    const nativeRejected=await executeCodec({op:'apply',payload:{bytes:original,sourceSha256:source.sourceSha256,version:'AC1015',originalProjection:badOriginal,editedProjection:badEdited}},createModule);
    assert(nativeRejected.requiresConversion);assert(!nativeRejected.bytes);
  }
});
test('IR C3 authentic D19 coincident nested lines preserve distinct owners',opts,async()=>{
  const {source}=await open('D19'),doc=DxfDocumentParser.parse(source.projection);
  const binding=bindProjection(doc,source.inventory,source.sourceSha256);
  const a=doc.getEntity('B08'),b=doc.getEntity('B1D');
  assert(a.definitionId);assert(b.definitionId);assert.notEqual(a.definitionId,b.definitionId);
  assert.deepEqual(a.geometry,b.geometry);
  assert.equal(binding.byEditorId.get(a.id).ownerHex,'AFB');
  assert.equal(binding.byEditorId.get(b.id).ownerHex,'B11');
  assert.equal(binding.byEditorId.get(a.id).space,'owned');
  assert.equal(binding.byEditorId.get(b.id).space,'owned');
});
