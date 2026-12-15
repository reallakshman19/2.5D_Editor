// Original-owner-source replay; never substitute generated geometry.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {Worker} from 'node:worker_threads';
import {DocumentSessionClient,WorkerSessionTransport} from '../../runtime/cad/index.js';
import {MoveEntitiesCommand} from '../../core/commands/cad/index.js';
const path=process.argv[2];if(!path)throw Error('Provide original PEFS DXF');
const source=new Uint8Array(fs.readFileSync(path)),hash=b=>createHash('sha256').update(b).digest('hex');
const sourceHash=hash(source);assert.equal(sourceHash,'2cd6224c7c988f40d05975847f02a8560e9d6c3ecbcca89088b20c3bfa0916b7');
const c=new DocumentSessionClient({transport:new WorkerSessionTransport(new Worker(new URL('../cad/A04/real-worker-entry.mjs',import.meta.url),{workerData:'document'}))});
const timings=[],started=performance.now();let maxGap=0,prev=started,beats=0;
const pulse=setInterval(()=>{const now=performance.now();maxGap=Math.max(maxGap,now-prev);prev=now;beats++;},10);
try{
 const opened=await c.openDocument({source});const openMs=performance.now()-started;assert.equal(opened.entityCount,33037);
 let at=performance.now(),v=await c.refreshRenderView(512);const projectionMs=performance.now()-at;assert.equal(v.primitives.length,33037);assert.equal(new Set(v.primitives.map(p=>p.sourceEntityId)).size,33037);
 const original=v,slot=v.primitives.findIndex(p=>p.type==='line'&&!p.unbounded&&!p.blockContext&&!p.strokeTriangles?.length&&!p.bounds?.corners?.length&&p.points?.length===2),p=original.primitives[slot],id=p.sourceEntityId;
 assert.ok(slot>=0);const unaffected=original.primitives[(slot+1)%v.primitives.length];
 const pick=async row=>{const x=(row.start.x+row.end.x)/2,y=(row.start.y+row.end.y)/2;const hit=await c.query('HIT_TEST',{x,y,tolerance:.001,revision:c.currentRevision});assert.ok(hit.ids.includes(id),'Native midpoint must resolve to source owner');};
 at=performance.now();await pick(p);const indexAndPickMs=performance.now()-at;
 for(let i=1;i<=5;i++){at=performance.now();await c.submitCommand(new MoveEntitiesCommand([id],1,2,3));const commitMs=performance.now()-at;at=performance.now();const next=await c.refreshRenderView(512),projectionMs=performance.now()-at;assert.equal(next.publication,'patch');assert.equal(next.changedCount,1);assert.equal(next.primitives[(slot+1)%v.primitives.length],unaffected);for(const k of ['x','y','z'])assert.ok(Math.abs(next.primitives[slot].start[k]-p.start[k]-i*({x:1,y:2,z:3}[k]))<1e-8);await pick(next.primitives[slot]);timings.push({op:'move',revision:next.sourceRevision,commitMs,projectionMs,changed:next.changedCount});v=next;}
 for(let i=4;i>=0;i--){at=performance.now();await c.submitUndo();const commitMs=performance.now()-at;at=performance.now();v=await c.refreshRenderView(512);const projectionMs=performance.now()-at;assert.equal(v.publication,'patch');for(const k of ['x','y','z'])assert.ok(Math.abs(v.primitives[slot].start[k]-p.start[k]-i*({x:1,y:2,z:3}[k]))<1e-8);await pick(v.primitives[slot]);timings.push({op:'undo',revision:v.sourceRevision,commitMs,projectionMs,changed:v.changedCount});}
 assert.deepEqual(v.primitives[slot],original.primitives[slot]);assert.deepEqual(v.bounds,original.bounds);const saved=await c.submitSave();assert.equal(hash(saved.bytes),sourceHash);
 console.log(JSON.stringify({sourceHash,entities:opened.entityCount,primitives:v.primitives.length,pages:Math.ceil(v.primitives.length/512),openMs,projectionMs,indexAndPickMs,pickChecks:11,elapsedMs:performance.now()-started,maxGapMs:maxGap,beats,selectedSourceId:id,timings,byteIdentical:true,mainThreadHeap:process.memoryUsage().heapUsed},null,2));
}finally{clearInterval(pulse);c.dispose();}
