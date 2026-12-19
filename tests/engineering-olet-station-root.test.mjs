import test from 'node:test';
import assert from 'node:assert/strict';
import {createRouteEngine} from '../editor/route-engine.js';
import {CommandTypes,createCommand} from '../editor/command-types.js';
import {parseProject,serializeProject,createProject} from '../core/engineering/project-format.js';
import {preserveStation} from '../core/engineering/attachment-station-remap.js';
import {resolveCatalogueOutlet} from '../core/engineering/catalogue-branch-outlet.js';
import {PCD_REVISION} from '../data/catalogue/source-pin.js';

const pt=(x,y=0,z=0)=>({x,y,z}),find=(r,id)=>r.engineering.find(x=>x.id===id);
test('shared remap keeps an outlet shell root even when its axis anchor is lost; ordinary support offsets are unchanged',()=>{
 const record={id:'O',type:'OLET',payload:{outletProfile:'AUTHORED_STRAIGHT_BORE'},lastPoint:pt(400,0,109.55),anchor:{segmentId:'prev',fraction:.4}};
 const first=preserveStation(record,pt(400),[pt(100),pt(1100)],[{id:'next'}],'outside');
 assert.equal(first.anchor.fraction,.3);assert.equal(first.anchor.segmentId,'next');
 assert.deepEqual(first.lastPoint,pt(400,0,109.55));
 const detached=preserveStation(record,pt(400),[pt(450),pt(1100)],[{id:'next'}],'outside');
 assert.equal(detached.anchor,null);assert.equal(detached.warning,'outside');assert.deepEqual(detached.lastPoint,record.lastPoint);
 assert.deepEqual(resolveCatalogueOutlet({id:'no-host',segments:[],nodes:[],engineering:[detached]},detached).origin,record.lastPoint);
 const support={type:'SUPPORT',anchor:{segmentId:'prev',fraction:.4,offsetMm:pt(0,0,-22)}};
 assert.deepEqual(preserveStation(support,pt(400),[pt(100),pt(1100)],[{id:'next'}],'outside').lastPoint,pt(400,0,-22));
});

async function engineFixture(nearTrim=false){
 const e=createRouteEngine();
 const routeId=e.createPolyline([pt(0),pt(1000)],{size:'200',schedule:'40',odMm:219.1,wallThicknessMm:8.18});
 const insert=payload=>e.executePrepared([createCommand(CommandTypes.INSERT_PIPE_ATTACHMENT,{routeId,...payload})]);
 const live=()=>e.getRoutes()[0],tee='T',outlet='O';
 await insert({component:'TEE',id:tee,subtype:'REDUCING',segmentId:live().segments[0].id,stationMm:400,length:100,branchLength:75,branchSize:'100',branchDirection:'Y+'});
 const initial=live(),b=find(initial,tee).ports.runOut,host=initial.segments.find(s=>s.from===b);
 const row={id:'OLET|WELDOLET|NPS2|SCHSTD',component:'OLET',subtype:'WELDOLET',size:'50',nominalNps:'2',source:'test fixture uses pinned catalogue identity shape',revision:PCD_REVISION};
 // At station 64 the old saddle fits; the new inlet of this pipe moves
 // 28 mm, leaving a valid axis anchor but insufficient saddle footprint.
 await insert({component:'OLET',id:outlet,segmentId:host.id,stationMm:nearTrim?64:230,outlet:{row,bodyOdMm:75,boreMm:52.48,riseMm:38.1,direction:pt(0,0,1)}});
 assert.ok(resolveCatalogueOutlet(live(),find(live(),outlet)).equipmentJoint);
 const command=mode=>createCommand(CommandTypes.REPLACE_PIPE_FITTING,{routeId,id:tee,component:'TEE',placementMode:mode,fields:{size:'200',branchSize:'100',odMm:219.1,length:156,branchLength:81}});
 return {e,live,tee,outlet,command};
}
test('physical tee replacement preserves the saddle root, branch face and unresolved fallback through native save, undo and redo',async()=>{
 const {e,live,outlet,command}=await engineFixture(),reopened=createRouteEngine();
 try{
  const before=structuredClone(e.getState().model),original=find(live(),outlet),root=original.lastPoint,oldJoint=resolveCatalogueOutlet(live(),original);
  const check=r=>{
   const o=find(r,outlet),g=resolveCatalogueOutlet(r,o);
   assert.notEqual(o.anchor.fraction,original.anchor.fraction);
   assert.deepEqual(o.lastPoint,root);assert.deepEqual(o.ports,original.ports);
   assert.ok(g.equipmentJoint);assert.deepEqual(g.ep1,oldJoint.ep1);assert.deepEqual(g.ep2,oldJoint.ep2);
   const invalid={...r,segments:r.segments.filter(s=>s.id!==o.anchor.segmentId)};
   assert.deepEqual(resolveCatalogueOutlet(invalid,o).origin,root);
  };
  const preview=await e.previewFitting(command('centre'));assert.equal(preview.geometryStatus,'SPAN_MATCHED');check(preview.preparedRoutes[0]);
  assert.deepEqual(e.getState().model,before);
  await e.executePrepared([command('centre')]);check(live());
  const edited=structuredClone(e.getState().model);
  reopened.replaceProject(parseProject(serializeProject(createProject(e.getState()),{compact:true})).project);
  check(reopened.getRoutes()[0]);
  await reopened.undoAsync();assert.deepEqual(reopened.getState().model,before);
  await reopened.redoAsync();assert.deepEqual(reopened.getState().model,edited);
 }finally{e.dispose();reopened.dispose();}
});
test('an on-axis station is insufficient if the resized pipe would clip the hosted saddle; refuse preview and apply atomically',async()=>{
 const {e,live,outlet,command}=await engineFixture(true);
 try{
  const before=e.getState(),o=find(live(),outlet);
  assert.ok(o.anchor.fraction>0);
  await assert.rejects(e.previewFitting(command('centre')),/Cannot preserve the hosted saddle of O/);
  await assert.rejects(e.executePrepared([command('centre')]),/Cannot preserve the hosted saddle of O/);
  assert.equal(e.getState().model,before.model);assert.deepEqual(e.getState().history,before.history);
 }finally{e.dispose();}
});
