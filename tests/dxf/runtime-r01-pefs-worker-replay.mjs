// Actual source replay; no fixture substitution. Usage: node ... /path/to/PEFS_improved(1).dxf
import fs from 'node:fs';import {Worker} from 'node:worker_threads';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {CadDocumentSession} from '../../js/ui/cad/cad-document-session.js';
import {DxfDocumentWriter} from '../../formats/dxf/writer/dxf-document-writer.js';
const path=process.argv[2];if(!path)throw Error('Provide the original PEFS DXF');
const bytes=fs.readFileSync(path),hash=b=>createHash('sha256').update(b).digest('hex'),s=new CadDocumentSession();
const phases={},start=performance.now();let last,at=start,beats=0,maxGap=0,prev=start;
const pulse=setInterval(()=>{const now=performance.now();maxGap=Math.max(maxGap,now-prev);prev=now;beats++;},10);
try{await s.loadDxfAsync(bytes,path,{sourceWorkerFactory:()=>new Worker(new URL('../cad/A04/real-worker-entry.mjs',import.meta.url),{workerData:'source'}),onProgress:({phase})=>{if(phase!==last){const now=performance.now();if(last)phases[last]=(phases[last]||0)+now-at;last=phase;at=now;}}});}finally{clearInterval(pulse);}
if(last)phases[last]=(phases[last]||0)+performance.now()-at;
const types={};for(const e of s.document.entities)types[e.type]=(types[e.type]||0)+1;
assert.equal(s.document.entities.length,33037);assert.deepEqual(types,{LINE:15294,SPLINE:14158,HATCH:2196,TEXT:1389});
assert.equal(hash(DxfDocumentWriter.writeBytes(s.document)),hash(bytes));
console.log(JSON.stringify({sourceHash:hash(bytes),types,primitives:s.renderModel.primitives.length,indexSize:s.spatialIndex.size,elapsedMs:performance.now()-start,phases,beats,maxGapMs:maxGap,heap:process.memoryUsage().heapUsed},null,2));
