import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {mixedWorkload} from './native-mixed-workload.mjs';
const [nText,pairsText,baseline,mode]=process.argv.slice(2),n=Number(nText),pairs=Number(pairsText);
assert.ok(Number.isSafeInteger(n)&&n>=4&&Number.isSafeInteger(pairs)&&pairs>=1&&baseline);
const candidate=new URL('../../formats/dxf/parser/dxf-token-stream.js',import.meta.url).href;
if(mode){
 const {DxfTokenStream}=await import(mode==='baseline'?pathToFileURL(resolve(baseline)).href:candidate),raw=mixedWorkload(n);
 global.gc?.();const rssBefore=process.memoryUsage.rss(),t=performance.now(),stream=new DxfTokenStream(raw),parseMs=performance.now()-t,rssAfter=process.memoryUsage.rss(),heapAfter=process.memoryUsage().heapUsed;
 const packet=stream.preparedPacket(),hash=b=>createHash('sha256').update(b).digest('hex');
 assert.deepEqual(packet.bytes,raw);assert.equal(stream.diagnostics.length,0);
 console.log(JSON.stringify({n,mode,parseMs,rssBefore,rssAfter,heapAfter,peakRssBytes:process.resourceUsage().maxRSS*1024,tokens:stream.tokens.length,spanHash:hash(Buffer.from(packet.spans.buffer,packet.spans.byteOffset,packet.spans.byteLength)),sourceHash:hash(raw),metadata:packet.metadata}));
}else{
 for(let i=0;i<pairs;i++){
  const order=i%2?['candidate','baseline']:['baseline','candidate'],rows=order.map(m=>{const p=spawnSync(process.execPath,['--expose-gc',new URL(import.meta.url).pathname,nText,pairsText,baseline,m],{encoding:'utf8',timeout:120000});if(p.status!==0)throw Error(p.stderr||String(p.error||p.status));return JSON.parse(p.stdout);});
  const [a,b]=rows;for(const k of ['tokens','spanHash','sourceHash','metadata'])assert.deepEqual(a[k],b[k]);for(const row of rows)console.log(JSON.stringify({...row,pair:i,exact:true}));
 }
}
