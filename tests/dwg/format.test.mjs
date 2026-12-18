import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {requireDwg,signature} from '../../formats/dwg/probe.js';
import {canonicalHandle,inventoryIndex} from '../../formats/dwg/identity.js';
import {observeNativePayload} from '../../formats/dwg/native-graph-audit.js';
const source=await readFile(new URL('../../test/piping_3D_MODEL_example_1_Export.dwg',import.meta.url));
test('C1 genuine repository binary prefix and truncation',()=>{assert.equal(requireDwg(source),'AC1024');assert.throws(()=>requireDwg(source.subarray(0,6)),/Truncated/);});
test('C1 reject genuine DXF used with renamed extension',async()=>{const b=await readFile(new URL('../fixtures/dxf/fid07-visual-fixture.dxf',import.meta.url));assert.throws(()=>requireDwg(b),/Not a supported/);});
test('C3 exact 64-bit hexadecimal identity stays distinct',()=>{assert.equal(canonicalHandle('000abcdef123456789'),'ABCDEF123456789');assert.notEqual(canonicalHandle('20000000000001'),canonicalHandle('20000000000000'));assert.equal(canonicalHandle('1G'),null);});
test('C3 repeated handle is ambiguous not mapped',()=>{const r=inventoryIndex({objects:[{handleHex:'F'},{handleHex:'0f'}]});assert.equal(r.out.size,0);assert(r.ambiguous.has('F'));});
test('C5 prefix does not accept arbitrary version',()=>{assert.throws(()=>requireDwg(new TextEncoder().encode('AC9999'.padEnd(200,'0'))));assert.equal(signature(source),'AC1024');});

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

test('C2 authentic legacy MTEXT repairs add only measured group-code markers',async t=>{
 const root=process.env.DWG_LEGACY_PROJECTIONS;
 if(!root)return t.skip('Set DWG_LEGACY_PROJECTIONS to authentic pre-repair projection directory');
 const {repairLegacyMtextProjection}=await import('../../formats/dwg/projection-repair.js');
 const {DxfDocumentParser}=await import('../../formats/dxf/parser/dxf-document-parser.js');
 for(const [id,count] of [['D20',2],['D22',1]]){
   const input=await readFile(root+'/'+id+'.dxf');
   assert(DxfDocumentParser.parse(input).readOnly);
   const r=repairLegacyMtextProjection(input);
   assert.equal(r.repairs,count);assert.equal(r.bytes.length,input.length+5*count);
   assert(!DxfDocumentParser.parse(r.bytes).readOnly);
   assert.equal(repairLegacyMtextProjection(r.bytes).repairs,0);
   // Subsequence check: no original byte removed or rewritten.
   let j=0;for(const byte of r.bytes)if(byte===input[j])j++;assert.equal(j,input.length);
 }
});
