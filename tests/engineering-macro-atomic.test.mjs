import test from 'node:test';
import assert from 'node:assert/strict';
import {createRouteEngine} from '../editor/route-engine.js';
import {runAtomicEngineeringScript} from '../macro/macro-atomic-engineering.js';
const p=x=>({x,y:0,z:0});
const fixture=()=>{
 const e=createRouteEngine(),id=e.createPolyline([p(0),p(1000),p(2000)]),r=e.getActiveRoute(),[a,b,c]=r.nodes;
 return {e,id,r,a,b,c,ctx:{getRouteEngine:()=>e},move:(n,dx)=>'MOVE '+n.id+' '+dx+',0,0 ROUTE='+id};
};
test('atomic edit publishes once and exactly undoes/redoes two sequential moves',async()=>{
 const f=fixture(),{e,ctx,move,a,c}=f;let notices=0;const off=e.store.subscribe(()=>notices++);
 try{
  const before=e.getState(),r=await runAtomicEngineeringScript([move(a,10),move(c,20)].join('\n'),ctx);
  assert.equal(r.ok,true);assert.equal(r.published,true);assert.equal(notices,1);
  const after=e.getState();assert.equal(after.history.undoStack.length,before.history.undoStack.length+1);
  assert.equal(after.model.routes[0].nodes[0].x,10);assert.equal(after.model.routes[0].nodes[2].x,2020);
  assert.ok(await e.undoAsync());assert.deepEqual(e.getState().model,before.model);
  assert.ok(await e.redoAsync());assert.deepEqual(e.getState().model,after.model);
 }finally{off();e.dispose();}
});
for(const [name,failure,expected] of [
 ['missing node',f=>f.move({id:'missing'},10),/Node not found/],
 ['protected branch',f=>'MOVE_BRANCH NODE='+f.b.id+' SEGMENT='+f.r.segments[0].id+' DELTA=25,0,0 ROUTE='+f.id,/fixed/i],
 ['mixed CAD command',()=>'DIM_LINEAR 0,0 10,0 5,4',/supports MOVE/]
])test(name+' leaves the exact opening model, history, session and subscriber stream untouched',async()=>{
 const f=fixture(),{e,ctx,move,a}=f;let notices=0;
 const m=structuredClone(e.getState().model);m.routes[0].nodes[2].fixed=name==='protected branch';e.replaceProject({model:m,selection:e.getState().selection});
 e.moveNode(f.id,a.id,{dx:5});e.undo();ctx.lastPoint=p(99);
 const before=e.getState();assert.equal(before.history.redoStack.length,1);
 const off=e.store.subscribe(()=>notices++);
 try{
  const r=await runAtomicEngineeringScript([move(a,15),failure(f),move(a,25)].join('\n'),ctx);
  assert.equal(r.ok,false);assert.equal(r.published,false);assert.equal(r.results.length,1);assert.equal(r.results[0].line,2);assert.match(r.results[0].error.message,expected);
  assert.strictEqual(e.getState(),before);assert.equal(notices,0);assert.deepEqual(ctx.lastPoint,p(99));
 }finally{off();e.dispose();}
});
test('native CAD and owner/model conflicts cannot publish a staged edit',async()=>{
 const f=fixture(),{e,ctx,move,a}=f;
 try{
  const before=e.getState();
  const denied=await runAtomicEngineeringScript(move(a,25),{...ctx,getCadCoordinator:()=>({hasDocument:()=>true})});
  assert.equal(denied.ok,false);assert.strictEqual(e.getState(),before);
  const pending=runAtomicEngineeringScript([move(a,25),move(a,25)].join('\n'),ctx);
  e.moveNode(f.id,a.id,{dx:3});const concurrent=e.getState();
  assert.equal((await pending).ok,false);assert.deepEqual(e.getState().model,concurrent.model);assert.strictEqual(e.getState().history,concurrent.history);
 }finally{e.dispose();}
});

test('engineering dimensions publish as guides; a duplicate ID refuses the entire mixed engineering batch',async()=>{
 const f=fixture(),{e,ctx,move,a}=f;
 try{
  const initial=e.getState();
  const d='ENGINEERING_DIM_LINEAR 0,0,0 1000,0,0 0,-50,0 ID=length HEIGHT=25';
  const bad=await runAtomicEngineeringScript([move(a,25),d,d].join('\n'),ctx);
  assert.equal(bad.ok,false);assert.equal(bad.results[0].line,3);assert.strictEqual(e.getState(),initial);
  const ok=await runAtomicEngineeringScript(d,ctx);
  assert.equal(ok.ok,true);const m=e.getState().model;
  assert.equal(m.guides[0].id,'length');assert.equal(m.guides[0].annotation.value,1000);assert.strictEqual(m.routes,initial.model.routes);
  assert.ok(await e.undoAsync());assert.deepEqual(e.getState().model,initial.model);
 }finally{e.dispose();}
});
