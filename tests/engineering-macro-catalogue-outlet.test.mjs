import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createCatalogueLibrary} from '../data/catalogue/library.js';
import {createRouteEngine} from '../editor/route-engine.js';
import {executeMacro,executeMacroAsync,lintMacroScript} from '../macro/macro-engine.js';
import {inventoryOccurrenceRows} from '../core/engineering/inventory-occurrences.js';
import {createProject,parseProject,serializeProject} from '../core/engineering/project-format.js';

const dir=process.env.PCD_MACRO_SNAPSHOT_DIR||new URL('../data/catalogue/snapshot/',import.meta.url);
const library=()=>createCatalogueLibrary({read:async f=>JSON.parse(await readFile(typeof dir==='string'?resolve(dir,f):new URL(f,dir),'utf8'))});
const p=(x,y=0,z=3000)=>({x,y,z});
const fixture={w:'RECORD=OLET|WELDOLET|NPS2|SCHSTD BODY_OD=75 BORE=52.48 RISE=38.10 DIR=Z+ BRANCH_RECORD=PIPE|NPS2|SCH40 BRANCH_LENGTH=1102.35',s:'RECORD=OLET|SOCKOLET|NPS1|3000 BODY_OD=46.04 BORE=19.84 RISE=33.33 DIR=Y- BRANCH_RECORD=PIPE|NPS1|SCH40 BRANCH_LENGTH=1307.12'};
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,`${a} vs ${b}`);

test('exact pinned source rows create two native hosted olets with branch continuations and correct MTO', async()=>{
 const e=createRouteEngine(),reopen=createRouteEngine(),l=library(),ctx={getRouteEngine:()=>e,getCatalogueLibrary:()=>l};
 try{
  const route=e.createPolyline([p(3650),p(11850)],{size:'NPS8',schedule:'40',odMm:219.1,wallThicknessMm:8.18});
  const seg=e.getRoutes()[0].segments[0].id;
  const base='PIPE_OLET ROUTE='+route+' SEGMENT='+seg+' HOST_DN=200 ';
  const w=base+'ID=W1 STATION=1850 '+fixture.w,s=base+'ID=S1 STATION=4350 '+fixture.s;
  assert.equal(lintMacroScript(w+'\n'+s).ok,true);
  const before=e.getState().model;
  for(const [command,reason] of [
   [w.replace('HOST_DN=200','HOST_DN=150'),/match the selected pipe/],
   [w.replace('PIPE|NPS2|SCH40','PIPE|NPS1|SCH40'),/match outlet size/],
   [w.replace('OLET|WELDOLET|NPS2|SCHSTD','OLET|WELDOLET|NPS2|MISSING'),/No unique ready pinned OLET/],
   [w.replace('DIR=Z+','DIR=X+'),/incompatible/],
   [w.replace('STATION=1850','STATION=1'),/incompatible/],
   [w.replace('BRANCH_LENGTH=1102.35',''),/together/],
   [w+' WEIGHT=999',/Unknown PIPE_OLET option/],
   [w+' ID=W2',/Duplicate PIPE_OLET option/]
  ]){
   const history=e.getState().history;
   await assert.rejects(executeMacroAsync(command,ctx),reason);
   assert.equal(e.getState().model,before);assert.deepEqual(e.getState().history,history);
  }
  assert.throws(()=>executeMacro(w,ctx),/asynchronous/);
  await executeMacroAsync(w,ctx);
  const first=e.getState().model,history=e.getState().history;
  await assert.rejects(executeMacroAsync(w.replace('ID=W1','ID=OVERLAP'),ctx),/incompatible/);
  assert.equal(e.getState().model,first);assert.deepEqual(e.getState().history,history);
  await assert.rejects(executeMacroAsync(w,ctx),/Duplicate outlet occurrence/);
  await executeMacroAsync(s,ctx);
  const edited=e.getState().model,placed=e.getRoutes()[0];
  assert.deepEqual(placed.segments.find(v=>v.id===seg),before.routes[0].segments[0]);
  const rows=[...inventoryOccurrenceRows(e.getDerivedComponents(),'route')];
  assert.equal(rows.filter(v=>v.type==='OLET').length,2);
  assert.equal(rows.filter(v=>v.type==='PIPE').length,3);
  for(const [id,record,face,end,mass] of [
   ['W1','OLET|WELDOLET|NPS2|SCHSTD',p(5500,0,3147.65),p(5500,0,4250),0.79],
   ['S1','OLET|SOCKOLET|NPS1|3000',p(8000,-142.88),p(8000,-1450),0.27]
  ]){
   const native=placed.engineering.find(v=>v.id===id);
   assert.equal(native.anchor.segmentId,seg);assert.equal(native.payload.catalogueRecordId,record);
   assert.equal(native.payload.outletSource.weight,mass);
   assert.equal(native.payload.dryMassKg,undefined);
   const port=placed.nodes.find(v=>v.id===native.ports.runOut);
   const branch=placed.segments.find(v=>v.from===port.id);
   const tip=placed.nodes.find(v=>v.id===branch.to);
   for(const axis of ['x','y','z']){close(port[axis],face[axis]);close(tip[axis],end[axis]);}
   const projected=e.getDerivedComponents().find(v=>v.id===id);
   assert.ok(projected.geometry.equipmentJoint);
   assert.equal(projected.attributes['CATALOGUE-RECORD-ID'],record);
   assert.equal(rows.find(v=>v.attachmentId===id).dryMassKg,null);
  }
  reopen.replaceProject(parseProject(serializeProject(createProject(e.getState()),{compact:true})).project);
  assert.deepEqual(reopen.getState().model,edited);
  assert.equal(await reopen.undoAsync(),true);assert.equal(await reopen.undoAsync(),true);
  assert.deepEqual(reopen.getState().model,before);
  assert.equal(await reopen.redoAsync(),true);assert.equal(await reopen.redoAsync(),true);
  assert.deepEqual(reopen.getState().model,edited);
 }finally{e.dispose();reopen.dispose();}
});

test('missing catalogue and stale source resolution do not place an outlet',async()=>{
 const e=createRouteEngine(),l=library();
 try{
  const route=e.createPolyline([p(3650),p(11850)],{size:'NPS8',schedule:'40',odMm:219.1,wallThicknessMm:8.18});
  const seg=e.getRoutes()[0].segments[0].id,command='PIPE_OLET ROUTE='+route+' SEGMENT='+seg+' HOST_DN=200 ID=W1 STATION=1850 '+fixture.w;
  const before=e.getState().model;
  await assert.rejects(executeMacroAsync(command,{getRouteEngine:()=>e}),/Pinned catalogue unavailable/);
  assert.equal(e.getState().model,before);
  let release;
  const gate=new Promise(resolve=>{release=resolve;});
  const delayed={loadFamily:async name=>{await gate;return l.loadFamily(name);},hasConflict:id=>l.hasConflict(id)};
  const pending=executeMacroAsync(command,{getRouteEngine:()=>e,getCatalogueLibrary:()=>delayed});
  const rejection=assert.rejects(pending,/project or catalogue changed/);
  e.createPolyline([p(0,300),p(1000,300)],{size:'NPS4'});
  const edited=e.getState();
  release();
  await rejection;
  assert.equal(e.getState().model,edited.model);
  assert.deepEqual(e.getState().history,edited.history);
 }finally{e.dispose();}
});
