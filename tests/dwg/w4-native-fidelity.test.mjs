// Genuine pinned drawing falsifiers, with deliberately mutated observations
// only for negative controls. No generated drawing counts as authentic.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,access} from 'node:fs/promises';
import {resolve} from 'node:path';
import {executeTypedDrawing} from '../../runtime/dwg/typed-drawing-engine.js';
import {executeCodec} from '../../runtime/dwg/codec-engine.js';
import {compareNativeGraph} from '../../formats/dwg/native-graph-audit.js';
const root=process.env.DWG_CORPUS;
const rows=JSON.parse(await readFile(new URL('./corpus.json',import.meta.url))).sources;
const ready=!!root&&(await Promise.all(['codec.mjs','codec.wasm','typed-drawing.mjs','typed-drawing.wasm'].map(
 name=>access(new URL('../../runtime/dwg/generated/'+name,import.meta.url)).then(()=>true,()=>false),
))).every(Boolean);
const opts={skip:!ready?'Set pinned corpus root and build both codecs':false};
let writer,reader;
const cache=new Map();
async function actual(id,fixture=rows.find(row=>row.id===id)){
 if(cache.has(id))return cache.get(id);
 writer??=(await import('../../runtime/dwg/generated/typed-drawing.mjs')).default;
 reader??=(await import('../../runtime/dwg/generated/codec.mjs')).default;
 const bytes=await readFile(resolve(root,fixture.path));
 const source=await executeCodec({op:'probe',payload:{bytes,includeNativeGraph:true}},reader);
 if(fixture.sha256)assert.equal(source.sourceSha256,fixture.sha256);
 const copy=await executeTypedDrawing({op:'typed-rewrite',payload:{bytes,version:fixture.version}},writer,reader);
 assert(copy.bytes);assert.notEqual(copy.outputSha256,source.sourceSha256);
 const receiver=await executeCodec({op:'probe',payload:{bytes:copy.bytes,includeNativeGraph:true}},reader);
 const result={source,copy,receiver};cache.set(id,result);return result;
}
const find=(i,h)=>i.objects.find(o=>o.handleHex===h);
test('C1 genuine multi-page R2004 surface file is newly encoded and separate native receiver reopens',opts,async()=>{
 const {copy,receiver}=await actual('H02');assert.equal(copy.verification,'separate-codec-typed-copy-readback');assert.equal(receiver.version,'AC1018');assert(copy.bytes.length>0x7400);assert(copy.writerReceipt.emittedEntities>0);
});
test('C2 modern 3D POLYLINE compound vertices survive by source identity',opts,async()=>{
 const {source,copy,receiver}=await actual('D21');const mapping=new Map(copy.writerReceipt.mapping);
 const a=source.inventory.objects.find(o=>o.type==='POLYLINE_3D'),b=find(receiver.inventory,mapping.get(a.handleHex));assert(b);
 assert(a.graph.compoundChildren.length>1);assert.deepEqual(b.graph.compoundChildren,a.graph.compoundChildren.map(h=>mapping.get(h)));
 for(const h of a.graph.compoundChildren){const s=find(source.inventory,h),r=find(receiver.inventory,mapping.get(h));assert(r);assert.equal(r.ownerHex,b.handleHex);assert.deepEqual(r.graph.fields,s.graph.fields);}
});
test('C3 authentic PDF underlays retain definition, transforms and hard-owned clipping XRECORD',opts,async()=>{
 const {source,copy,receiver}=await actual('D08');const m=new Map(copy.writerReceipt.mapping);
 const u=source.inventory.objects.filter(o=>o.type==='PDFUNDERLAY');assert.equal(u.length,3);
 const definition=source.inventory.objects.find(o=>o.type==='PDFDEFINITION'),d=find(receiver.inventory,m.get(definition.handleHex));assert(d);
 assert.deepEqual(d.graph.reactors,definition.graph.reactors.map(h=>m.get(h)));
 for(const s of u){const r=find(receiver.inventory,m.get(s.handleHex));assert(r);assert.equal(r.graph.underlayDefinition,d.handleHex);assert.deepEqual(r.graph.underlayTransform,s.graph.underlayTransform);}
 // Code 102 names in this fixture are ASCII across the source and receiver
 // code pages. Validate the decoded value and leave framing to the graph audit.
 const clippingPayload=graph=>graph.xrecordPayload.map(({code,value})=>{
  if(code===102&&value?.wide===0&&/^(?:[0-7][\da-f])*$/i.test(value.bytes)){
   return {code,value:value.bytes};
  }
  return {code,value};
 });
 for(const [handle,extension,xrecord] of [['405','7B6','7B7'],['406','7B8','7B9']]){
  const s=find(source.inventory,handle),r=find(receiver.inventory,m.get(handle));
  const sd=find(source.inventory,extension),rd=find(receiver.inventory,m.get(extension));
  const sx=find(source.inventory,xrecord),rx=find(receiver.inventory,m.get(xrecord));
  assert.equal(s.graph.extensionDictionary,extension);
  assert.equal(r.graph.extensionDictionary,m.get(extension));
  assert.equal(rd.graph.owner,r.handleHex);
  assert.deepEqual(rd.graph.dictionaryKeys,sd.graph.dictionaryKeys);
  const index=sd.graph.dictionaryKeys.findIndex(units=>units&&String.fromCharCode(...units)==='ACAD_XREC_ROUNDTRIP');
  assert(index>=0);assert.equal(sd.graph.dictionaryChildren[index],xrecord);
  assert.equal(rd.graph.dictionaryChildren[index],rx.handleHex);
  assert.equal(rx.graph.owner,rd.handleHex);
  assert(sx.graph.xrecordPayloadComplete);assert(rx.graph.xrecordPayloadComplete);
  assert(sx.graph.xrecordPayload.length>0);
  assert.deepEqual(clippingPayload(rx.graph),clippingPayload(sx.graph));
 }
});
test('C4 ACIS solid carrier cannot be certified from an empty drawing; actual bounded payload survives native recovery',opts,async()=>{
 const {source,copy,receiver}=await actual('D04');assert.equal(copy.codec,'libredwg-native-recovery');assert.equal(copy.verification,'codec-self-read-only');
 const solid=source.inventory.objects.find(o=>o.type==='3DSOLID'),dest=find(receiver.inventory,solid.handleHex);assert(solid.graph.modelerPayloadComplete);assert(solid.graph.modelerPayload[0].length>0);assert.deepEqual(dest.graph.modelerPayload,solid.graph.modelerPayload);
 assert.equal(copy.nativeGraphAudit.modelerPayloads.matched,1);
});
test('Native LEADER 72E retains the exact annotation target on W4 independent H02',opts,async()=>{
 const {source,receiver,copy}=await actual('W4H02',{
  path:'deps/libredwg/test/test-data/2004/Leader.dwg',version:'AC1018',
  sha256:'ff0a14256eb22c0547495691903976387eaedbdf80c5c4a3ba62ce5ee5a23cc0',
 });
 const mapping=new Map(copy.writerReceipt.mapping);
 const leader=find(source.inventory,'72E'),annotation=find(source.inventory,'731');
 const outLeader=find(receiver.inventory,mapping.get(leader.handleHex));
 const outAnnotation=find(receiver.inventory,mapping.get(annotation.handleHex));
 assert.equal(leader.graph.typedRefs.associated_annotation,annotation.handleHex);
 assert.equal(outLeader.graph.typedRefs.associated_annotation,outAnnotation.handleHex);
 assert.equal(outAnnotation.type,'MTEXT');
 assert.equal(outLeader.ownerHex,outAnnotation.ownerHex);
});
test('Authentic HELIX reports decoded geometry separately from opaque bytes',opts,async()=>{
 const {source,receiver,copy}=await actual('W4H05',{
  path:'deps/libredwg/test/test-data/2013/Helix.dwg',version:'AC1027',
  sha256:'7f570d3f84cb537c7bff9900edca7d13c606da26764c49843e08dbcae50b7033',
 });
 const mapping=new Map(copy.writerReceipt.mapping);
 const helix=source.inventory.objects.find(object=>object.type==='HELIX');
 assert(helix);
 const received=find(receiver.inventory,mapping.get(helix.handleHex));
 assert.equal(received?.type,'HELIX');
 const scalarKeys=['radius','turns','turn_height'];
 const coordKeys=['axis_base_pt','start_pt','axis_vector'];
 const complete=graph=>scalarKeys.every(key=>Number.isFinite(graph.fields[key]))
  &&coordKeys.every(key=>graph.fields[key]?.length===3&&graph.fields[key].every(Number.isFinite));
 if(complete(helix.graph)&&complete(received.graph)){
  for(const key of [...scalarKeys,...coordKeys])assert.deepEqual(received.graph.fields[key],helix.graph.fields[key],key);
 }else{
  assert(copy.issues.some(x=>x.code==='NATIVE_HELIX_GEOMETRY_UNVERIFIED'&&x.handleHex===helix.handleHex));
 }
 if(helix.graph.opaqueBits!==received.graph.opaqueBits||helix.graph.opaque!==received.graph.opaque){
  assert(copy.issues.some(x=>x.code==='NATIVE_GRAPH_FIELD_DRIFT'&&x.handleHex===helix.handleHex&&x.message.includes('opaque')));
 }
});
test('C5 corruption of actual ACIS payload observation is not certified as equal',opts,async()=>{
 const {source,receiver}=await actual('D04'),modified=structuredClone(receiver.inventory),solid=modified.objects.find(o=>o.type==='3DSOLID');solid.graph.modelerPayload[0]='00'+solid.graph.modelerPayload[0].slice(2);
 const result=compareNativeGraph(source.inventory,modified);assert.equal(result.summary.modelerPayloads.changed,1);
});
test('G1 missing payload bytes are not equality evidence on real source/receiver observations',opts,async()=>{
 const {source,receiver}=await actual('D04'),a=structuredClone(source.inventory),b=structuredClone(receiver.inventory);
 for(const inv of [a,b]){const solid=inv.objects.find(o=>o.type==='3DSOLID');solid.graph.modelerPayload=null;solid.graph.modelerPayloadComplete=false;}
 const result=compareNativeGraph(a,b);assert.equal(result.summary.modelerPayloads.unverified,1);assert.equal(result.summary.modelerPayloads.matched,0);
});
test('G2 nonempty native recovery and typed reconstruction keep exact source hash and requested version',opts,async()=>{
 for(const id of ['D04','D08']){const {source,copy,receiver}=await actual(id);assert.equal(copy.sourceSha256,source.sourceSha256);assert.equal(receiver.version,source.version);assert.notEqual(copy.outputSha256,copy.sourceSha256);}
});
