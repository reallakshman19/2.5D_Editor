import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,access} from 'node:fs/promises';
import {resolve} from 'node:path';
import {executeCodec} from '../../runtime/dwg/codec-engine.js';
import {executeGeometryCopy} from '../../runtime/dwg/geometry-copy-engine.js';
import {simpleGeometryInput,verifyProjectedGeometry} from '../../formats/dwg/simple-creation.js';
import {compareProjectedRecords} from '../../formats/dwg/projection-audit.js';
import {CadDocumentSession} from '../../js/ui/cad/cad-document-session.js';
import {EditGeometryCommand} from '../../core/commands/cad/index.js';
import {sha256} from '../../formats/dwg/probe.js';
const root=process.env.DWG_CORPUS,sources=JSON.parse(await readFile(new URL('./corpus.json',import.meta.url))).sources;
const available=await access(new URL('../../runtime/dwg/generated/geometry-copy.mjs',import.meta.url)).then(()=>true,()=>false);
const opts={skip:!root||!available?'Build both actual codecs and set DWG_CORPUS':false};
let cached=new Map();
async function source(id){
 if(cached.has(id))return cached.get(id);
 const {default:reader}=await import('../../runtime/dwg/generated/codec.mjs');
 const {default:writer}=await import('../../runtime/dwg/generated/geometry-copy.mjs');
 const entry=sources.find(x=>x.id===id),bytes=await readFile(resolve(root,entry.path));
 const opened=await executeCodec({op:'open',payload:{bytes}},reader);
 const v={bytes,opened,reader,writer};cached.set(id,v);return v;
}
test('C1 actual new modern writer must round-trip polyline and ellipse with independent differential receiver',opts,async()=>{
 for(const [id,version] of [['D09','AC1027'],['H04','AC1032']]){
  const {opened,reader,writer}=await source(id),out=await executeGeometryCopy({op:'create-simple',payload:{bytes:opened.projection,version}},writer,reader);
  assert.equal(Buffer.from(out.bytes.subarray(0,6)).toString(),version);
  assert.equal(out.verification,'separate-codec-geometry-readback');
  assert(out.issues.some(x=>x.code==='GEOMETRY_ONLY_COPY'));
 }
});
test('C2 unsupported authentic nonprimitive DWG must not silently lose geometry',opts,async()=>{
 const {opened,reader,writer}=await source('D06');
 await assert.rejects(executeGeometryCopy({op:'create-simple',payload:{bytes:opened.projection,version:'AC1032'}},writer,reader),/cannot represent|extrusion/);
});
test('C3 native source projection cannot be substituted even when valid edited drawing',opts,async()=>{
 const {bytes,opened,reader}=await source('D01'),s=new CadDocumentSession();s.loadDxf(opened.projection,'D01.dxf');
 const e=s.document.getEntity('1CA');s.executeCommand(new EditGeometryCommand(e.id,{end:{...e.geometry.end,x:e.geometry.end.x+12.5}}));
 const edited=s.authority.save().bytes;
 const forged=await executeCodec({op:'apply',payload:{bytes,originalProjection:edited,editedProjection:edited,version:'AC1015'}},reader);
 assert(forged.requiresConversion);assert(!forged.bytes);assert(forged.issues.some(i=>i.code==='SOURCE_PROJECTION_MISMATCH'));
 const good=await executeCodec({op:'apply',payload:{bytes,originalProjection:opened.projection,editedProjection:edited,version:'AC1015'}},reader);
 assert(good.bytes);assert.equal(good.patches.length,1);assert.equal(good.projectionAudit.status,'PROJECTED_TAGS_ONLY');
 const drift=compareProjectedRecords(opened.projection,edited);assert(drift.issues.some(i=>i.code==='PROJECTED_RECORD_DRIFT'&&i.handleHex==='1CA'));
 assert.equal(await sha256(bytes),opened.sourceSha256);
});
test('C4 native rewrite cannot route into explicit geometry-only encoder',opts,async()=>{
 const {bytes,reader,writer}=await source('D01');await assert.rejects(executeGeometryCopy({op:'rewrite',payload:{bytes,version:'AC1032'}},writer,reader),/cannot rewrite/);
});
test('C5 wrong target and mismatched actual geometry are rejected, no silent version fallback',opts,async()=>{
 const {opened,reader,writer}=await source('D01');
 await assert.rejects(executeGeometryCopy({op:'create-simple',payload:{bytes:opened.projection,version:'AC9999'}},writer,reader),/exact supported/);
 const other=await source('D05');
 assert.throws(()=>verifyProjectedGeometry(simpleGeometryInput(opened.projection,{extended:true}),other.opened.projection),/mismatch|differs/);
});
test('G1 receiver ledger on identical actual projection retains all keyed records but discloses unkeyed records',opts,async()=>{
 const {opened}=await source('D01'),r=compareProjectedRecords(opened.projection,opened.projection);
 assert.equal(r.summary.expectedUnique,r.summary.observedUnique);
 assert(r.summary.families.every(f=>f.matched===f.expected&&!f.changed&&!f.missing&&!f.added));
 assert(r.issues.some(i=>i.code==='UNKEYED_PROJECTED_RECORDS'));
});
test('G2 damaged binary cannot enter geometry-copy projection pipeline',opts,async()=>{
 const {bytes,reader,writer}=await source('D01');
 await assert.rejects(executeGeometryCopy({op:'create-simple',payload:{bytes:bytes.subarray(0,100),version:'AC1027'}},writer,reader),/Invalid CAD projection/);
});
test('IR C2 actual D09 malformed LWPOLYLINE declaration or missing Y must not silently normalize',opts,async()=>{
 const {opened,reader,writer}=await source('D09');
 const {DxfDocumentParser}=await import('../../formats/dxf/parser/dxf-document-parser.js');
 const e=DxfDocumentParser.parse(opened.projection).modelSpace.find(e=>e.type==='LWPOLYLINE');
 assert(e);const tags=e.source.rawTags,n=tags.find(t=>t.code===90),y=tags.find(t=>t.code===20);
 const b=Buffer.from(opened.projection);
 const wrong=Buffer.concat([b.subarray(0,n.valueStart),Buffer.from(String(Number(n.value)+1)),b.subarray(n.valueEnd)]);
 const missing=Buffer.concat([b.subarray(0,y.start),b.subarray(y.end)]);
 assert.equal(simpleGeometryInput(opened.projection,{extended:true}).items[0].type,'LWPOLYLINE');
 for(const bytes of [wrong,missing])await assert.rejects(executeGeometryCopy({op:'create-simple',payload:{bytes,version:'AC1027'}},writer,reader),/LWPOLYLINE (declared|missing|incomplete|malformed)/);
});
