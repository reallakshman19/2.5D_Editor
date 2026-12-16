import test from 'node:test';
import assert from 'node:assert/strict';
import {DxfTokenStream as T} from '../../formats/dxf/parser/dxf-token-stream.js';
import {DxfDocumentParser as P} from '../../formats/dxf/parser/dxf-document-parser.js';
import {DxfDocumentWriter as W} from '../../formats/dxf/writer/dxf-document-writer.js';
import {runCadSteps,drainCadSteps} from '../../core/cad-work-slices.js';
import {mixedWorkload} from '../performance/native-mixed-workload.mjs';
const enc=s=>new TextEncoder().encode(s);
// Independent byte-range oracle using a line table, not the streaming reader.
function oracle(bytes){
 const bom=bytes[0]===239&&bytes[1]===187&&bytes[2]===191?3:0,lines=[],decoder=new TextDecoder(),newlines=new Set();let start=bom;
 for(let p=bom;p<bytes.length;p++){
  if(bytes[p]!==10&&bytes[p]!==13)continue;
  const end=p;if(bytes[p]===13&&bytes[p+1]===10)p++;
  newlines.add(decoder.decode(bytes.subarray(end,p+1)));lines.push([start,end,p+1]);start=p+1;
 }
 if(start<bytes.length)lines.push([start,bytes.length,bytes.length]);
 const lex=l=>decoder.decode(bytes.subarray(l[0],l[1])),tokens=[],diagnostics=[];let eof=false;
 for(let i=0;i<lines.length;i+=2){const a=lines[i],b=lines[i+1];if(eof&&lines.slice(i).every(l=>!lex(l).trim()))break;if(!b){diagnostics.push({code:'MISSING_GROUP_VALUE',severity:'error',line:i+1,offset:a[0]});break;}const v=lex(a).trim(),n=/^-?[0-9]+$/.test(v)?Number(v):NaN,code=Number.isInteger(n)&&n>=-5&&n<=1071?n:null;if(code===null)diagnostics.push({code:'INVALID_GROUP_CODE',severity:'error',line:i+1,offset:a[0]});tokens.push([code,i+1,a[0],a[1],b[0],b[1],b[2]]);if(code===0&&lex(b).trim().toUpperCase()==='EOF')eof=true;}
 return {bom, newline:newlines.size>1?'mixed':[...newlines][0]??null,tokens,diagnostics};
}
const spans=s=>s.tokens.map(t=>[t.code,t.line,t.start,t.codeEnd,t.valueStart,t.valueEnd,t.end]);
function compare(bytes){const o=oracle(bytes),s=new T(bytes);assert.equal(s.bomLength,o.bom);assert.equal(s.newline,o.newline);assert.deepEqual(spans(s),o.tokens);assert.deepEqual(s.diagnostics,o.diagnostics);return s;}
test('CF1 mixed newline/BOM offsets including multibyte source and preserved whitespace',()=>{for(const sep of ['\r','\n','\r\n']){const s=compare(enc('\ufeff0'+sep+'SECTION\r\n2\nENTITIES\r0\nTEXT\r\n1\n中é  \r0\nEOF\r\n  \n'));assert.equal(s.tokens.find(t=>t.code===1).value,'中é  ');}});
test('CF2 malformed and missing group codes preserve exact original diagnostic locations',()=>{for(const value of ['', '  ','-6','1072','1e2','+1','x','-5','1071'])for(const suffix of ['', '\n', '\n\r','\n0\nEOF\n'])compare(enc(value+'\r\nvalue\n2'+suffix));});
test('CF3 EOF suffix preserves invalid trailing tags and ignores only all-whitespace suffix',()=>{for(const tail of ['', '\n\n','\r\n  \t\r','\r\n\n0\nENDSEC\n   \n','\n1\n \r\n\n2','\n0\nEOF\n1\nvalue\n','\n\u00a0\r\n','\n1\n\r\n'])compare(enc('0\nEOF'+tail));});
test('CF4 packet spans, prepared restore and source bytes agree on 1000 mixed native entities',()=>{const bytes=mixedWorkload(1000),s=compare(bytes),packet=s.preparedPacket(),r=drainCadSteps(T.restorePreparedSteps(bytes,packet));assert.deepEqual(packet.bytes,bytes);assert.deepEqual(spans(r),spans(s));assert.ok(r.tokens.every(t=>t.stream===r));assert.deepEqual(W.writeBytes(P.parse(bytes,{preparedSource:packet})),bytes);});
test('CF5 long trailing whitespace scan remains cooperative and cancellable',async()=>{const s=new T(enc('0\nEOF\n'+' \n'.repeat(20000)),{defer:true});let stop=false,seen=false;await assert.rejects(runCadSteps(s.prepareSteps(),{clock:(()=>{let i=0;return()=>++i*10;})(),isCurrent:()=>!stop,onProgress:p=>{if(p.phase==='Reading trailing records'){seen=true;stop=true;}},yieldControl:()=>Promise.resolve()}),{code:'CAD_LOAD_SUPERSEDED'});assert.ok(seen);});
test('GF1 exact legacy codepage and Unicode behavior through parse/save',()=>{const prefix=enc('0\r\nSECTION\r\n2\r\nHEADER\r\n9\r\n$ACADVER\r\n1\r\nAC1015\r\n9\r\n$DWGCODEPAGE\r\n3\r\nANSI_1252\r\n0\r\nENDSEC\r\n0\r\nSECTION\r\n2\r\nENTITIES\r\n0\r\nTEXT\r\n5\r\nA\r\n10\r\n1\r\n20\r\n2\r\n40\r\n3\r\n1\r\n'),tail=enc('\r\n0\r\nENDSEC\r\n0\r\nEOF\r\n'),b=Uint8Array.from([...prefix,0xe9,...tail]),s=new T(b);assert.equal(s.encoding,'windows-1252');assert.equal(s.tokens.filter(t=>t.code===1).at(-1).value,'é');assert.deepEqual(W.writeBytes(P.parse(b)),b);});
test('GF2 byte-range oracle across deterministic malformed line-ending and EOF combinations',()=>{let seed=491;const rnd=n=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)%n),lines=['0','EOF','1','2','\t','  ','TEXT','é','-5','1072','invalid'];for(let i=0;i<300;i++){let s=i%7===0?'\ufeff':'';for(let j=0,n=rnd(40);j<n;j++)s+=lines[rnd(lines.length)]+['\n','\r','\r\n'][rnd(3)];if(i%2)s+='0\nEOF\n';compare(enc(s));}});
