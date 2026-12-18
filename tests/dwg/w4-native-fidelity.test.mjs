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
const ready=!!root&&await access(new URL('../../runtime/dwg/generated/typed-drawing.wasm',import.meta.url)).then(()=>true,()=>false);
const opts={skip:!ready?'Set pinned corpus root and build both codecs':false};
let writer,reader;
const cache=new Map();
async function actual(id){
 if(cache.has(id))return cache.get(id);
 writer??=(await import('../../runtime/dwg/generated/typed-drawing.mjs')).default;
 reader??=(await import('../../runtime/dwg/generated/codec.mjs')).default;
 const row=rows.find(x=>x.id===id),bytes=await readFile(resolve(root,row.path));
 const source=await executeCodec({op:'probe',payload:{bytes,includeNativeGraph:true}},reader);
 const copy=await executeTypedDrawing({op:'typed-rewrite',payload:{bytes,version:row.version}},writer,reader);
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
test('C3 PDF definitions, exact three references and bounded transforms survive; extension data differences remain warned',opts,async()=>{
 const {source,copy,receiver}=await actual('D08');const m=new Map(copy.writerReceipt.mapping);
 const u=source.inventory.objects.filter(o=>o.type==='PDFUNDERLAY');assert.equal(u.length,3);
 const definition=source.inventory.objects.find(o=>o.type==='PDFDEFINITION'),d=find(receiver.inventory,m.get(definition.handleHex));assert(d);
 assert.deepEqual(d.graph.reactors,definition.graph.reactors.map(h=>m.get(h)));
 for(const s of u){const r=find(receiver.inventory,m.get(s.handleHex));assert(r);assert.equal(r.graph.underlayDefinition,d.handleHex);assert.deepEqual(r.graph.underlayTransform,s.graph.underlayTransform);}
 assert(copy.issues.some(x=>x.code==='TYPED_OMISSION'&&x.message.includes('extension_or_reactors')));
});
test('C4 ACIS solid carrier cannot be certified from an empty drawing; actual bounded payload survives native recovery',opts,async()=>{
 const {source,copy,receiver}=await actual('D04');assert.equal(copy.codec,'libredwg-native-recovery');assert.equal(copy.verification,'codec-self-read-only');
 const solid=source.inventory.objects.find(o=>o.type==='3DSOLID'),dest=find(receiver.inventory,solid.handleHex);assert(solid.graph.modelerPayloadComplete);assert(solid.graph.modelerPayload[0].length>0);assert.deepEqual(dest.graph.modelerPayload,solid.graph.modelerPayload);
 assert.equal(copy.nativeGraphAudit.modelerPayloads.matched,1);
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
