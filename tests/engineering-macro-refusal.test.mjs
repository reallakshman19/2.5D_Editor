import test from 'node:test';
import assert from 'node:assert/strict';
import {createRouteEngine} from '../editor/route-engine.js';
import {liveWorker} from './engineering-live-worker-adapter.mjs';
import {executeMacro,executeMacroScriptReportAsync} from '../macro/macro-engine.js';
const point=x=>({x,y:0,z:0});
for(const mode of ['sync','local','worker'])test('protected branch is a typed refusal and never creates history: '+mode,async()=>{
 const e=createRouteEngine(mode==='worker'?{liveAuthority:{workerFactory:liveWorker}}:{});
 try{
  const id=e.createPolyline([point(0),point(1000)]),seed=e.getState();
  const model=structuredClone(seed.model),r=model.routes[0],s=r.segments[0];r.nodes.find(n=>n.id===s.to).fixed=true;
  e.replaceProject({model,selection:seed.selection});
  const baseline=e.getState(),ctx={getRouteEngine:()=>e};
  const line='MOVE_BRANCH ROUTE='+id+' SEGMENT='+s.id+' NODE='+s.to+' DELTA=25,0,0';
  if(mode==='sync')assert.throws(()=>executeMacro(line,ctx),{code:'ENGINEERING_EDIT_REFUSED'});
  else{
   const report=await executeMacroScriptReportAsync(line+'\nROUTES',ctx);
   assert.equal(report.ok,false);assert.equal(report.results.length,1);
   assert.equal(report.results[0].error.code,'ENGINEERING_EDIT_REFUSED');
   assert.match(report.results[0].error.message,/fixed.*geometry retained/i);
  }
  assert.strictEqual(e.getState().model,baseline.model);
  assert.strictEqual(e.getState().history,baseline.history);
 }finally{e.dispose();}
});
test('a query and changed branch with an advisory remain successful',async()=>{
 const e=createRouteEngine();
 try{
  const id=e.createPolyline([point(0),point(1000),point(2000)]),state=e.getState(),m=structuredClone(state.model),r=m.routes[0],s=r.segments[0];
  r.segments.push({...s,id:'return',from:r.nodes.at(-1).id,to:r.nodes[0].id});
  e.replaceProject({model:m,selection:state.selection});
  const out=await executeMacroScriptReportAsync('MOVE_BRANCH ROUTE='+id+' SEGMENT='+s.id+' NODE='+s.to+' DELTA=25,0,0\nROUTES',{getRouteEngine:()=>e});
  assert.equal(out.ok,true);assert.equal(out.results.length,2);
  assert.match(out.results[0].result.warnings.join('; '),/alternate connected path/i);
  assert.equal(e.getState().history.undoStack.length,1);
 }finally{e.dispose();}
});
