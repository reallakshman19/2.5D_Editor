import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {DxfTokenStream} from '../../formats/dxf/parser/dxf-token-stream.js';
import {captureNativeCheckpoint,restoreNativeCheckpoint} from '../../runtime/cad/native-authority-checkpoint.js';
import {drainCadSteps} from '../../core/cad-work-slices.js';
import {DxfDocumentWriter as W} from '../../formats/dxf/writer/dxf-document-writer.js';
import {CadDocumentSession} from '../../js/ui/cad/cad-document-session.js';
import {mixedWorkload} from './native-mixed-workload.mjs';
const [kind,ns,ps,mode]=process.argv.slice(2),n=Number(ns),pairs=Number(ps);
assert.ok(['tokens','graph'].includes(kind)&&Number.isSafeInteger(n)&&n>=4&&Number.isSafeInteger(pairs)&&pairs>=1);
const hash=b=>createHash('sha256').update(b).digest('hex');
if(mode){
 const raw=mixedWorkload(n),source=hash(raw);let packet,s;
 if(kind==='tokens')packet=new DxfTokenStream(raw).preparedPacket();else{s=new CadDocumentSession();s.loadDxf(raw);packet=captureNativeCheckpoint(s.authority);}
 const baseline=mode==='baseline',T=baseline?(await import('../../formats/dxf/parser/.m01-prior-adoption.js')).DxfTokenStream:DxfTokenStream,restore=baseline?(await import('../../runtime/cad/.m01-prior-checkpoint.js')).restoreNativeCheckpoint:restoreNativeCheckpoint;
 global.gc?.();const start=performance.now(),r=kind==='tokens'?drainCadSteps(T.restorePreparedSteps(packet.bytes,packet)):restore(packet),ms=performance.now()-start,peak=process.resourceUsage().maxRSS*1024;
 const bytes=kind==='tokens'?r.originalBytes:W.writeBytes(r.document),t=kind==='tokens'?r:r.document.tokenStream,spans=t.preparedPacket().spans;
 assert.equal(hash(bytes),source);if(kind==='graph'){assert.equal(r.document.entityIndex,r.document.entitiesById);assert.equal(r.document.entities.length,n);}
 console.log(JSON.stringify({kind,n,mode,ms,peakRssBytes:peak,source,spanHash:hash(Buffer.from(spans.buffer,spans.byteOffset,spans.byteLength)),tokens:t.tokens.length,exact:true}));s?.clear();
}else for(let pair=0;pair<pairs;pair++){
 const order=pair%2?['candidate','baseline']:['baseline','candidate'],rows=order.map(m=>{const p=spawnSync(process.execPath,['--expose-gc',new URL(import.meta.url).pathname,kind,ns,ps,m],{encoding:'utf8',timeout:120000});if(p.status!==0)throw Error(p.stderr||String(p.error||p.status));return JSON.parse(p.stdout);});
 for(const k of ['source','spanHash','tokens'])assert.equal(rows[0][k],rows[1][k]);for(const row of rows)console.log(JSON.stringify({...row,pair}));
}
