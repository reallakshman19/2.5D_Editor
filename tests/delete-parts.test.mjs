// Deleting several parts in one step, with the finished line L-101 and the frame.
import test from 'node:test';
import assert from 'node:assert/strict';
import {newEngine,sketchL101,finishL101,sketchFrame} from './designer/models.mjs';
import {EXPECTED,totalPipe} from './designer/expected.mjs';
import {partsAgree} from '../core/engineering/parts-agree.js';
import '../core/engineering/delete-parts.js';
const line=async()=>{const e=newEngine();await sketchL101(e);await finishL101(e);return e;},run=(e,parts)=>e.executeNetwork({type:'deleteParts',routeId:parts[0].routeId,parts}),of=(e,id='L-101')=>e.getRoutes().find(r=>r.id===id);
const warnings=e=>e.getState().diagnostics.networkWarnings;

test('a valve set goes as a whole and the pipe closes up',async()=>{
 const e=await line(),start=e.getRoutes(),valve=of(e).engineering.find(x=>x.payload?.assemblyId==='HV-07'&&x.type==='VALVE');
 await run(e,[{routeId:'L-101',id:valve.id}]);
 assert.equal(of(e).engineering.some(x=>x.payload?.assemblyId==='HV-07'),false);assert.deepEqual(warnings(e),['1 gap in the pipe closed']);
 assert.deepEqual(partsAgree(e.getState().model).map(f=>f.kind),[]);await e.undoAsync();assert.deepEqual(e.getRoutes(),start);
});
test('a pipe takes its supports along, the rest stays where it is',async()=>{
 const e=await line(),r=of(e),support=r.engineering.find(x=>x.type==='SUPPORT'),pipe=support.anchor.segmentId,on=r.engineering.filter(x=>x.anchor?.segmentId===pipe&&!x.ports).length,places=new Map(r.nodes.map(n=>[n.id,[n.x,n.y,n.z]]));
 await run(e,[{routeId:'L-101',id:pipe}]);const left=of(e);
 assert.equal(left.segments.length,r.segments.length-1);assert.equal(left.engineering.filter(x=>x.type==='SUPPORT').length,r.engineering.filter(x=>x.type==='SUPPORT').length-on);
 for(const n of left.nodes)assert.deepEqual([n.x,n.y,n.z],places.get(n.id));assert.deepEqual(warnings(e),['2 open ends now']);
});
test('a whole line, a branch and two beams in one step',async()=>{
 const e=await line();await sketchFrame(e);const before=e.getRoutes(),steel=before.filter(r=>r.id.startsWith('steel:B')).slice(0,2),all=r=>[...r.segments,...(r.engineering||[])].map(x=>({routeId:r.id,id:x.id}));
 await run(e,[...all(of(e)),...all(of(e,'L-118')),...steel.map(r=>({routeId:r.id,id:'member'}))]);
 const gone=new Set(['L-101','L-118',...steel.map(r=>r.id)]);assert.deepEqual(e.getRoutes().map(r=>r.id),before.filter(r=>!gone.has(r.id)).map(r=>r.id));
 assert.equal(e.getState().model.connections.some(l=>gone.has(l.a.routeId)||gone.has(l.b.routeId)),false);
 await e.undoAsync();assert.deepEqual(e.getRoutes(),before);await e.redoAsync();assert.equal(e.getRoutes().length,before.length-4);
});
test('a part that is gone already stops the whole step',async()=>{
 const e=await line(),before=e.getRoutes();await assert.rejects(run(e,[{routeId:'L-101',id:of(e).segments[0].id},{routeId:'nowhere',id:'x'}]),/no longer exists/);assert.deepEqual(e.getRoutes(),before);
});
