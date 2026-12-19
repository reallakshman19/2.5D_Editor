import test from 'node:test';
import assert from 'node:assert/strict';
import {createRouteEngine} from '../editor/route-engine.js';
import {createCadDocumentSession} from "../js/ui/cad/cad-document-session.js";
import {executeMacro,executeMacroAsync,executeMacroScriptReportAsync} from '../macro/macro-engine.js';
import {inventoryOccurrenceRows} from '../core/engineering/inventory-occurrences.js';
import {createProject,parseProject,serializeProject} from '../core/engineering/project-format.js';

const p=x=>({x,y:0,z:0});
const snapshot=e=>structuredClone(e.getState().model);
const mass=(e,id)=>[...inventoryOccurrenceRows(e.getDerivedComponents(),'route')].find(r=>r.attachmentId===id)?.dryMassKg;

test('dry mass at insertion and subsequent edits survives project export and shares engineering history', async()=>{
 const e=createRouteEngine(),ctx={getRouteEngine:()=>e};
 try{
  const route=e.createPolyline([p(0),p(4000)],{size:'NPS8'}),seg=e.getRoutes()[0].segments[0].id;
  const insert='PIPE_ATTACHMENT VALVE ROUTE='+route+' SEGMENT='+seg+' STATION=1800 LENGTH=300 ID=V';
  const edit='PIPE_MASS ROUTE='+route+' ID=V DRY_MASS_KG=';
  const baseline=snapshot(e);
  for(const suffix of ['WEIGHT=123','DRY_MAS_KG=123','DRY_MASS_KG=-1','DRY_MASS_KG=','DRY_MASS_KG=1e400','DRY_MASS_KG=0x10','DRY_MASS_KG=1 DRY_MASS_KG=2']){
   await assert.rejects(executeMacroAsync(insert+' '+suffix,ctx),/Unknown|nonnegative|Duplicate/);
   assert.deepEqual(e.getState().model,baseline);
  }
  await executeMacroAsync(insert+' DRY_MASS_KG=123.45',ctx);
  assert.equal(mass(e,'V'),123.45);
  const afterInsert=snapshot(e);
  await assert.rejects(executeMacroAsync(edit.replace('ID=V','ID=absent')+'9',ctx),/No engineering attachment/);
  assert.deepEqual(e.getState().model,afterInsert);
  const report=await executeMacroScriptReportAsync(edit+'56.78\nENG_UNDO\nENG_REDO',ctx);
  assert.equal(report.ok,true);
  assert.equal(mass(e,'V'),56.78);
  const reopened=createRouteEngine();
  try{
   reopened.replaceProject(parseProject(serializeProject(createProject(e.getState()))).project);
   assert.equal(mass(reopened,'V'),56.78);
  }finally{reopened.dispose();}
  await executeMacroAsync(edit+'CLEAR',ctx);
  assert.equal(mass(e,'V'),null);
  assert.equal(executeMacro('ENG_UNDO',ctx).changed,true);
  assert.equal(mass(e,'V'),56.78);
  await executeMacroAsync('ENG_UNDO',ctx);
  assert.deepEqual(e.getState().model,afterInsert);
  await executeMacroAsync('ENG_UNDO',ctx);
  assert.deepEqual(e.getState().model,baseline);
  await executeMacroAsync('ENG_REDO',ctx);
  assert.deepEqual(e.getState().model,afterInsert);
  assert.throws(()=>executeMacro('ENG_REDO 3',ctx),/Usage/);
 }finally{e.dispose();}
});

test('empty engineering history is a no-op and unqualified UNDO/REDO remain native CAD',async()=>{
 const e=createRouteEngine(),ctx={getRouteEngine:()=>e};
 try{
  assert.equal((await executeMacroAsync('ENG_UNDO',ctx)).changed,false);
  assert.equal((await executeMacroAsync('ENG_REDO',ctx)).changed,false);
  ctx.cadSession=createCadDocumentSession();
  ctx.cadSession.createBlankDocument('macro-history-isolation.dxf');
  await executeMacroAsync('LINE 0,0 10,0',ctx);
  assert.equal(ctx.cadSession.document.entities.length,1);
  assert.equal((await executeMacroAsync('ENG_UNDO',ctx)).changed,false);
  assert.equal(ctx.cadSession.document.entities.length,1);
  await executeMacroAsync('UNDO',ctx);
  assert.equal(ctx.cadSession.document.entities.length,0);
  await executeMacroAsync('REDO',ctx);
  assert.equal(ctx.cadSession.document.entities.length,1);
 }finally{e.dispose();}
});
