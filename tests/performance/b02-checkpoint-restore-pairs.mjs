import {CadDocumentSession} from '../../js/ui/cad/cad-document-session.js';
import {captureNativeCheckpoint,restoreNativeCheckpoint as candidate} from '../../runtime/cad/native-authority-checkpoint.js';
import {mixedWorkload} from './native-mixed-workload.mjs';
import {DxfDocumentWriter as W} from '../../formats/dxf/writer/dxf-document-writer.js';
import {createHash} from 'node:crypto';import assert from 'node:assert/strict';
// Supply an independently preserved baseline module path, entity count and
// number of pairs. Run each scale in a separate process for memory custody.
const [path,count,pairs]=process.argv.slice(2),n=Number(count),samples=Number(pairs);
if(!path||!Number.isSafeInteger(n)||n<1||!Number.isSafeInteger(samples)||samples<1)throw Error('Usage: node --expose-gc tests/performance/b02-checkpoint-restore-pairs.mjs <baseline module URL> <entities> <pairs>');
const {restoreNativeCheckpoint:baseline}=await import(path),hash=b=>createHash('sha256').update(b).digest('hex'),s=new CadDocumentSession(),raw=mixedWorkload(n),rows=[];
try{s.loadDxf(raw);const cp=captureNativeCheckpoint(s.authority),options={stream:s.document.tokenStream},expected=hash(raw);for(let i=0;i<samples;i++){const sample={};for(const [label,restore] of i%2?[['after',candidate],['before',baseline]]:[['before',baseline],['after',candidate]]){globalThis.gc?.();const start=performance.now(),r=restore(cp,options);sample[label]=performance.now()-start;assert.equal(hash(W.writeBytes(r.document)),expected);assert.equal(r.document.entityIndex,r.document.entitiesById);sample[label+'RssBytes']=process.memoryUsage.rss();}rows.push(sample);}console.log(JSON.stringify({n,samples,rows,sourceSha256:expected,exact:true}));}finally{s.clear();}
