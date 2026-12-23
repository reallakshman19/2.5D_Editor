import test from 'node:test';
import assert from 'node:assert/strict';
import {createRouteEngine} from '../editor/route-engine.js';
import {liveWorker} from './engineering-live-worker-adapter.mjs';
import {executeMacro,executeMacroAsync,executeMacroScriptReport,executeMacroScriptReportAsync} from '../macro/macro-engine.js';
const PIPES='PIPE 0,0,0 1000,0,0 OD=114.3\nPIPE 1000,0,0 2000,0,0 OD=114.3\nPIPE 2000,0,0 3000,0,0 OD=114.3';
const engineFor=mode=>createRouteEngine(mode==='worker'?{liveAuthority:{workerFactory:liveWorker}}:{});

test('DEF-004 macro input that can only give degenerate geometry is refused',()=>{
 const refused=[
  'PIPE 0,0,0 0,0,0 OD=114.3','PIPE 0,0,0 0.4,0,0 OD=114.3','PIPE 0,0,0 1000,0,0 OD=0','PIPE 0,0,0 1000,0,0 OD=-100',
  'PIPE 0,0,0 1000,0,0 OD=abc','PIPE 0,0,0 1000,0,0 OD=','PIPE 0,0,0 1000,0,0 OD=NaN','PIPE 0,0,0 1000,0,0 OD=Infinity','PIPE 0,0,0 1000,0,0 OD=100 WALL=-5',
  'REDUCER 0,0,0 0,0,0 OD1=100 OD2=80','REDUCER 0,0,0 200,0,0 OD1=100 OD2=0','ELBOW 0,0,0 0,0,0 0,500,0 OD=100','TEE 0,0,0 0,0,0 0,500,0 OD=100',
  'LINE 0,0,0 0,0,0','ROUTE OD=-1','PIPE 0,0,0 abc,0,0',
 ];
 for(const line of refused){
  const ctx={};assert.throws(()=>executeMacro(line,ctx),Error,line);
 }
 assert.match((()=>{try{executeMacro('PIPE 0,0,0 1000,0,0 OD=-100',{});}catch(e){return e.message;}})(),/OD must be a positive number/);
 for(const line of ['PIPE 0,0,0 1000,0,0 OD=114.3 WALL=6','PIPE 0,0,0 0.6,0,0 OD=114.3','REDUCER 0,0,0 200,0,0 OD1=168.3 OD2=114.3'])assert.ok(executeMacro(line,{}).comp,line);
});
test('DEF-004 a refused RUN leaves the live route as it was',async()=>{
 const e=createRouteEngine(),ctx={getRouteEngine:()=>e};
 try{
  for(const line of ['ROUTE OD=114.3 WALL=6','START 0,0,0','RUN 1000,0,0'])await executeMacroAsync(line,ctx);
  const before=e.getState().model;
  await assert.rejects(executeMacroAsync('RUN 0,0,0',ctx),/greater than/);
  assert.strictEqual(e.getState().model,before);
 }finally{e.dispose();}
});

for(const mode of ['local','worker']){
 test('DEF-006 a failing script leaves no components, no Undo step and no session change: '+mode,async()=>{
  const e=engineFor(mode),ctx={getRouteEngine:()=>e};
  try{
   await executeMacroAsync('PIPE 0,500,0 1000,500,0 OD=114.3',ctx);
   const before=e.getState(),point={...ctx.lastPoint};
   const report=await executeMacroScriptReportAsync(PIPES+'\nINVALID_CMD 1,2,3\nPIPE 3000,0,0 4000,0,0 OD=114.3',ctx);
   assert.equal(report.ok,false);assert.equal(report.rolledBack,true);assert.equal(report.summary.rolledBack,true);assert.equal(report.results.length,4);
   assert.equal(e.getInlineComponents().length,1);assert.deepEqual(e.getState().model,before.model);
   assert.equal(e.getState().history.undoStack.length,1);assert.deepEqual(ctx.lastPoint,point);
   // The engine must still accept edits after the rollback.
   await executeMacroAsync('PIPE 0,900,0 1000,900,0 OD=114.3',ctx);assert.equal(e.getInlineComponents().length,2);
   assert.equal(await e.undoAsync(),true);assert.equal(e.getInlineComponents().length,1);
  }finally{e.dispose();}
 });
 test('DEF-006 a successful script is one Undo and one Redo: '+mode,async()=>{
  const e=engineFor(mode),ctx={getRouteEngine:()=>e};
  try{
   const report=await executeMacroScriptReportAsync(PIPES+'\nPOLYLINE 0,0,500 1000,0,500 1000,1000,500 OD=114.3 WALL=6',ctx);
   assert.equal(report.ok,true,JSON.stringify(report.results.filter(r=>!r.ok)));assert.equal(e.getState().history.undoStack.length,1);
   const applied=structuredClone(e.getState().model);
   assert.equal(await e.undoAsync(),true);assert.equal(e.getInlineComponents().length,0);assert.equal(e.getRoutes().length,0);
   assert.equal(await e.undoAsync(),false);
   assert.equal(await e.redoAsync(),true);assert.deepEqual(e.getState().model.components,applied.components);assert.deepEqual(e.getState().model.routes,applied.routes);
  }finally{e.dispose();}
 });
}
test('DEF-006 the synchronous script API follows the same rule',()=>{
 const e=createRouteEngine(),ctx={getRouteEngine:()=>e};
 try{
  const lines='POLYLINE 0,0,0 1000,0,0 OD=114.3 WALL=6\nPOLYLINE 0,500,0 1000,500,0 OD=114.3 WALL=6';
  const failed=executeMacroScriptReport(lines+'\nINVALID_CMD',ctx);
  assert.equal(failed.rolledBack,true);assert.equal(e.getRoutes().length,0);assert.equal(e.getState().history.undoStack.length,0);
  assert.equal(executeMacroScriptReport(lines,ctx).ok,true);assert.equal(e.getRoutes().length,2);
  assert.equal(e.undo(),true);assert.equal(e.getRoutes().length,0);
 }finally{e.dispose();}
});
test('DEF-006 rollback never removes an edit made by the user while the script ran',async()=>{
 const e=createRouteEngine(),ctx={getRouteEngine:()=>e};let edited=false;
 try{
  const report=await executeMacroScriptReportAsync(PIPES+'\nINVALID_CMD',ctx,{onResult(){if(!edited){edited=true;e.createPolyline([{x:0,y:9000,z:0},{x:500,y:9000,z:0}],{},{source:'ui'});}}});
  assert.equal(report.rolledBack,false);assert.match(report.transactionWarning,/another edit/);assert.equal(e.getRoutes().length,1);
 }finally{e.dispose();}
});
