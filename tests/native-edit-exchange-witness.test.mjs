import assert from 'node:assert/strict';
import {makeNativeLineFixture,nativeEditCases,expectedNativeLines,readNativeLines,verifyNativeLines,sourceLines,sourceForCase,targetIndices} from './native-edit-exchange-witness.mjs';
const cases=nativeEditCases(),raw=readNativeLines(makeNativeLineFixture());
assert.equal(cases.length,12);assert.equal(new Set(cases.map(c=>c.label)).size,12);assert.equal(raw.insunits,4);verifyNativeLines(raw.rows,sourceLines,{handles:true});
assert.deepEqual(expectedNativeLines(cases.find(c=>c.label==='rotate-x'))[0].start,{x:100,y:-300,z:200});
assert.deepEqual(expectedNativeLines(cases.find(c=>c.label==='rotate-y'))[0].end,{x:-700,y:500,z:400});
assert.deepEqual(expectedNativeLines(cases.find(c=>c.label==='rotate-z'))[0].end,{x:-500,y:400,z:700});
assert.deepEqual(expectedNativeLines(cases.find(c=>c.label==='move-y'))[0].start,{x:100,y:175,z:300});
const copy=expectedNativeLines(cases.find(c=>c.label==='copy-z'));assert.equal(copy.length,3);assert.equal(copy[2].end.z,725);
const deletions=cases.filter(c=>c.op==='delete');for(const c of deletions){const fixture=readNativeLines(makeNativeLineFixture(c));verifyNativeLines(fixture.rows,sourceForCase(c),{handles:true});assert.equal(fixture.insunits,4);}
assert.deepEqual(targetIndices(deletions[0]),[0]);assert.deepEqual(targetIndices(deletions[1]),[1]);assert.deepEqual(targetIndices(deletions[2]),[0,1]);
assert.deepEqual(deletions.map(c=>expectedNativeLines(c).map(r=>r.handle)),[['B','D'],['A','D'],['D']]);
assert.equal(new Set(cases.map(c=>JSON.stringify(expectedNativeLines(c)))).size,12);
assert.throws(()=>verifyNativeLines(expectedNativeLines(deletions[0]),expectedNativeLines(deletions[1]),{handles:true}));
assert.throws(()=>verifyNativeLines(expectedNativeLines(deletions[0]),expectedNativeLines(deletions[2]),{handles:true}));
assert.throws(()=>verifyNativeLines(raw.rows,[{...sourceLines[0],start:{x:101,y:200,z:300}},sourceLines[1]],{handles:true}));
assert.throws(()=>verifyNativeLines([{...raw.rows[0],handle:'B'},raw.rows[1]],sourceLines,{handles:true}));
assert.throws(()=>verifyNativeLines(raw.rows.slice(0,1),sourceLines,{handles:true}));
console.log('Native edit exchange witness arithmetic and negative cases passed');

const original=makeNativeLineFixture();assert.throws(()=>verifyNativeLines(readNativeLines(original.replace('8\n0\n','8\nWRONG\n')).rows,sourceLines,{handles:true}));assert.throws(()=>readNativeLines(original.replace('0\nENDSEC\n0\nEOF','0\nCIRCLE\n5\nF\n0\nENDSEC\n0\nEOF')));assert.throws(()=>readNativeLines(original.replace('0\nENDSEC\n0\nEOF\n','')));assert.throws(()=>readNativeLines(original.replace('5\nA\n','5\nG\n')));assert.deepEqual(readNativeLines(original.replaceAll('\n','\r\n')),raw);
