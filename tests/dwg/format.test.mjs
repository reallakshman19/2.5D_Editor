import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {requireDwg,signature} from '../../formats/dwg/probe.js';
import {canonicalHandle,inventoryIndex} from '../../formats/dwg/identity.js';
import {observeNativePayload} from '../../formats/dwg/native-graph-audit.js';
import {createOpenProjectionSink} from '../../runtime/dwg/open-projection-sink.js';
import {executeCodec} from '../../runtime/dwg/codec-engine.js';
import {repairLegacyTextProjection} from '../../formats/dwg/projection-repair.js';
import {DxfDocumentParser} from '../../formats/dxf/parser/dxf-document-parser.js';
const source=await readFile(new URL('../../test/piping_3D_MODEL_example_1_Export.dwg',import.meta.url));
test('C1 genuine repository binary prefix and truncation',()=>{assert.equal(requireDwg(source),'AC1024');assert.throws(()=>requireDwg(source.subarray(0,6)),/Truncated/);});
test('C1 reject genuine DXF used with renamed extension',async()=>{const b=await readFile(new URL('../fixtures/dxf/fid07-visual-fixture.dxf',import.meta.url));assert.throws(()=>requireDwg(b),/Not a supported/);});
test('C3 exact 64-bit hexadecimal identity stays distinct',()=>{assert.equal(canonicalHandle('000abcdef123456789'),'ABCDEF123456789');assert.notEqual(canonicalHandle('20000000000001'),canonicalHandle('20000000000000'));assert.equal(canonicalHandle('1G'),null);});
test('C3 repeated handle is ambiguous not mapped',()=>{const r=inventoryIndex({objects:[{handleHex:'F'},{handleHex:'0f'}]});assert.equal(r.out.size,0);assert(r.ambiguous.has('F'));});
test('C5 prefix does not accept arbitrary version',()=>{assert.throws(()=>requireDwg(new TextEncoder().encode('AC9999'.padEnd(200,'0'))));assert.equal(signature(source),'AC1024');});

test('DWG open projection sink preserves writes at nonzero offsets and exact output length',t=>{
 if(typeof ArrayBuffer.prototype.resize!=='function')return t.skip('Resizable ArrayBuffer unavailable');
 let device;
 const sink=createOpenProjectionSink({makedev:()=>64,registerDevice:(_,ops)=>{device=ops;},mkdev:()=>{}});
 const raw=Uint8Array.of(255,0,13,10,9,0,254);
 assert.equal(device.write(null,raw,1,3),3);
 assert.equal(device.write(null,raw,4,2),2);
 const projection=sink.bytes();
 assert.deepEqual(projection,Uint8Array.of(0,13,10,9,0));
 assert.equal(projection.buffer.byteLength,5);
});

test('DWG open retries through a regular file when the codec rejects the projection device',async t=>{
 if(typeof ArrayBuffer.prototype.resize!=='function')return t.skip('Resizable ArrayBuffer unavailable');
 const paths=[],encoder=new TextEncoder(),projection=encoder.encode('  0\r\nEOF\r\n');
 const fs={makedev:()=>64,registerDevice:()=>{},mkdev:()=>{},writeFile:()=>{},unlink:()=>{},
  readFile:file=>file==='/inventory'?encoder.encode('{"objects":[]}'):projection};
 const module={FS:fs,_bridge_close(){},ccall(name,_returns,_types,[file]){
  if(name!=='bridge_project')return 0;
  paths.push(file);
  return file==='/projection-stream.dxf'?4096:0;
 }};
 const result=await executeCodec({op:'open',payload:{bytes:source}},async()=>module);
 assert.deepEqual(paths,['/projection-stream.dxf','/projection.dxf']);
 assert.deepEqual(result.projection,projection);
});

test('Native payload observations distinguish missing, changed, matched and unverified',()=>{
 const opaque={opaqueBits:8,opaque:'ab'};
 assert.equal(observeNativePayload(opaque,null,'opaque'),'missing');
 assert.equal(observeNativePayload(opaque,{...opaque,opaque:'ac'},'opaque'),'changed');
 assert.equal(observeNativePayload(opaque,opaque,'opaque'),'matched');
 assert.equal(observeNativePayload(opaque,{...opaque,opaque:null},'opaque'),'unverified');
 const modeler={modelerPayload:['abcd'],modelerPayloadComplete:true};
 assert.equal(observeNativePayload(modeler,modeler,'modelerPayload'),'matched');
 assert.equal(observeNativePayload(modeler,{...modeler,modelerPayloadComplete:false},'modelerPayload'),'unverified');
});

test('DWG projection rejoins legacy split TEXT without changing its bytes or adjacent records',()=>{
 const prefix='0\r\nSECTION\r\n2\r\nENTITIES\r\n0\r\nTEXT\r\n5\r\nE\r\n8\r\n0\r\n10\r\n2\r\n20\r\n3\r\n40\r\n4\r\n1\r\n';
 const suffix='\r\n7\r\nSTANDARD\r\n0\r\nENDSEC\r\n0\r\nEOF\r\n';
 // The codec counts bytes and can split a multibyte character between chunks.
 const label='A'.repeat(254)+'é'+'B'.repeat(254)+' continuation';
 const bytes=Buffer.from(label);
 const input=Buffer.concat([Buffer.from(prefix),bytes.subarray(0,255),Buffer.from('\r\n  3\r\n'),
  bytes.subarray(255,510),Buffer.from('\r\n'),bytes.subarray(510),Buffer.from(suffix)]);
 assert(DxfDocumentParser.parse(input).readOnly);
 const repaired=repairLegacyTextProjection(input);
 assert.equal(repaired.textContinuations,1);
 assert.deepEqual(Buffer.from(repaired.bytes),Buffer.from(prefix+label+suffix));
 const doc=DxfDocumentParser.parse(repaired.bytes);
 assert(!doc.readOnly);
 assert.equal(doc.entities[0].attributes.text,label);
 assert.equal(doc.entities[0].geometry.insertionPoint.x,2);
 assert.equal(repairLegacyTextProjection(repaired.bytes).textContinuations,0);
 const valid=Buffer.from(prefix+'A'.repeat(255)+suffix);
 assert.deepEqual(repairLegacyTextProjection(valid).bytes,valid);
 const unrecognized=Buffer.from(prefix+'A'.repeat(254)+'\r\nunrecognized'+suffix);
 assert.deepEqual(repairLegacyTextProjection(unrecognized).bytes,unrecognized);
});

test('C2 authentic legacy MTEXT repairs add only measured group-code markers',async t=>{
 const root=process.env.DWG_LEGACY_PROJECTIONS;
 if(!root)return t.skip('Set DWG_LEGACY_PROJECTIONS to authentic pre-repair projection directory');
 for(const [id,count] of [['D20',2],['D22',1]]){
   const input=await readFile(root+'/'+id+'.dxf');
   assert(DxfDocumentParser.parse(input).readOnly);
   const r=repairLegacyTextProjection(input);
   assert.equal(r.mtextContinuations,count);assert.equal(r.bytes.length,input.length+5*count);
   assert(!DxfDocumentParser.parse(r.bytes).readOnly);
   assert.equal(repairLegacyTextProjection(r.bytes).mtextContinuations,0);
   // Subsequence check: no original byte removed or rewritten.
   let j=0;for(const byte of r.bytes)if(byte===input[j])j++;assert.equal(j,input.length);
 }
});
