import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,access} from 'node:fs/promises';
import {resolve} from 'node:path';
import {executeTypedDrawing} from '../../runtime/dwg/typed-drawing-engine.js';
import {executeCodec} from '../../runtime/dwg/codec-engine.js';
import {compareNativeGraph} from '../../formats/dwg/native-graph-audit.js';
import {CadDocumentSession} from '../../js/ui/cad/cad-document-session.js';
import {bindProjection} from '../../formats/dwg/identity.js';
import {EditGeometryCommand} from '../../core/commands/cad/index.js';
const root=process.env.DWG_CORPUS;
const versions=JSON.parse(await readFile(new URL('./typed-corpus.json',import.meta.url))).sources;
const ready=!!root&&await access(new URL('../../runtime/dwg/generated/typed-drawing.wasm',import.meta.url)).then(()=>true,()=>false);
const opts={skip:!ready?'Set pinned corpus root and build both codecs':false};
const get=async id=>readFile(resolve(root,versions.find(s=>s.id===id).path));
let writer,reader;
async function modules(){writer??=(await import('../../runtime/dwg/generated/typed-drawing.mjs')).default;reader??=(await import('../../runtime/dwg/generated/codec.mjs')).default;}
async function source(){await modules();const bytes=await get('P06'),opened=await executeCodec({op:'probe',payload:{bytes,includeNativeGraph:true}},reader);return {bytes,opened};}
test('C1 source hash and malformed binary are rejected before reconstruction',opts,async()=>{
 const {bytes}=await source();
 await assert.rejects(executeTypedDrawing({op:'typed-rewrite',payload:{bytes,version:'AC1032',sourceSha256:'0'.repeat(64)}},writer,reader),/hash mismatch/);
 await assert.rejects(executeTypedDrawing({op:'typed-rewrite',payload:{bytes:bytes.subarray(0,6),version:'AC1032'}},writer,reader),/Truncated/);
});
test('C2 stale authoritative projection cannot be applied',opts,async()=>{
 const {bytes,opened}=await source(),altered=opened.projection.slice();altered[0]^=1;
 const r=await executeTypedDrawing({op:'typed-apply',payload:{bytes,version:'AC1032',sourceSha256:opened.sourceSha256,originalProjection:altered,editedProjection:opened.projection}},writer,reader);
 assert.equal(r.requiresConversion,true);assert.equal(r.bytes,undefined);assert(r.issues.some(x=>x.code==='SOURCE_PROJECTION_MISMATCH'));
});
let edit;
async function edited(){
 if(edit)return edit;
 const {bytes,opened}=await source(),s=new CadDocumentSession();s.loadDxf(opened.projection,'P06');const bind=bindProjection(s.document,opened.inventory,opened.sourceSha256),e=s.document.modelSpace.find(e=>e.type==='LINE'&&bind.byEditorId.has(e.id)),end={...e.geometry.end,x:e.geometry.end.x+12.5};
 s.executeCommand(new EditGeometryCommand(e.id,{end}));const changed=s.authority.save().bytes;s.authority.close();
 const result=await executeTypedDrawing({op:'typed-apply',payload:{bytes,version:'AC1032',sourceSha256:opened.sourceSha256,originalProjection:opened.projection,editedProjection:changed}},writer,reader);
 assert(result.bytes);return edit={opened,result,patch:result.patches[0]};
}
test('C3 independent receiver verifies real modern edited LINE and labels partial copy',opts,async()=>{
 const {result}=await edited();assert.equal(result.nativeGraphAudit.verifiedPatches,1);assert.equal(new TextDecoder().decode(result.bytes.slice(0,6)),'AC1032');assert(result.issues.some(x=>x.code==='TYPED_RECONSTRUCTION_COPY'));assert(result.nativeGraphAudit.mapped<result.nativeGraphAudit.source);
});
test('C4 mutate actual receiver owner, layer or space: reject otherwise correct edit',opts,async()=>{
 const {opened,result,patch}=await edited(),mapping=result.writerReceipt.mapping;
 const dest=mapping.find(x=>x[0]===patch.ref.handleHex)[1];
 for(const [key,value] of [['ownerHex','FFFF'],['layerHex','FFFF'],['space','paper']]){
  const after=structuredClone(result.inventory),row=after.objects.find(x=>x.handleHex===dest);row[key]=value;
  assert.equal(compareNativeGraph(opened.inventory,after,{mapping,patches:[patch]}).summary.verifiedPatches,0);
 }
});
test('C5 ambiguous source mapping cannot certify the edited entity',opts,async()=>{
 const {opened,result,patch}=await edited(),mapping=result.writerReceipt.mapping;
 const duplicate=mapping.find(x=>x[0]===patch.ref.handleHex);
 assert.equal(compareNativeGraph(opened.inventory,result.inventory,{mapping:[...mapping,duplicate],patches:[patch]}).summary.verifiedPatches,0);
});
test('G1 unavailable opaque data is never equality evidence',opts,async()=>{
 const {opened,result}=await edited(),graph=structuredClone(opened.inventory),same=structuredClone(opened.inventory),row=graph.objects.find(x=>x.graph?.opaqueBits>0);
 assert(row);row.graph.opaque=null;same.objects.find(x=>x.handleHex===row.handleHex).graph.opaque=null;
 const a=compareNativeGraph(graph,same);
 assert(a.issues.some(x=>x.code==='NATIVE_OPAQUE_UNVERIFIED'&&x.handleHex===row.handleHex));
 assert(result.issues.some(x=>x.code==='NATIVE_GRAPH_SCOPE'));
});
test('G2 source binary immutable after independently reopened output; exact target validation',opts,async()=>{
 const {bytes,opened}=await source(),before=structuredClone(bytes),{result}=await edited();
 assert.deepEqual(new Uint8Array(bytes),before);assert.notEqual(result.outputSha256,opened.sourceSha256);
 await assert.rejects(executeTypedDrawing({op:'typed-rewrite',payload:{bytes,version:'AC9999'}},writer,reader),/exact supported/);
});
test('C6 actual typed output projection ledger uses only unique matching type correspondences',opts,async()=>{
 const {opened,result,patch}=await edited(),{compareProjectedRecords}=await import('../../formats/dwg/projection-audit.js');
 const out=await executeCodec({op:'probe',payload:{bytes:result.bytes}},reader);
 assert.equal(result.projectionAudit.status,'MAPPED_PROJECTED_TAGS_ONLY');assert(result.projectionAudit.mappedRecords>0);
 const duplicate=result.writerReceipt.mapping.find(x=>x[0]===patch.ref.handleHex);
 const diff=compareProjectedRecords(opened.projection,out.projection,{mapping:[...result.writerReceipt.mapping,duplicate]});
 assert(diff.issues.some(x=>x.code==='PROJECTED_MAPPING_UNRESOLVED'&&x.handleHex===patch.ref.handleHex));
 assert(diff.issues.some(x=>x.code==='PROJECTED_RECORD_MISSING'&&x.handleHex===patch.ref.handleHex));
});
test('G3 authentic unsupported typed modeler drawing requires explicit nonempty native recovery',opts,async()=>{
 await modules();const corpus=JSON.parse(await readFile(new URL('./corpus.json',import.meta.url))).sources;
 const fixture=corpus.find(x=>x.id==='D04'),bytes=await readFile(resolve(root,fixture.path));
 const r=await executeTypedDrawing({op:'typed-rewrite',payload:{bytes,version:fixture.version}},writer,reader);
 assert(r.bytes);assert.equal(r.typedFailureReceipt.emittedEntities,0);
 assert.equal(r.codec,'libredwg-native-recovery');assert.equal(r.nativeGraphAudit.modelerPayloads.matched,1);
 assert(r.issues.some(x=>x.code==='TYPED_NATIVE_RECOVERY'&&x.outcome==='changed'));
});
