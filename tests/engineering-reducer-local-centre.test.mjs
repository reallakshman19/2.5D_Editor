import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createRouteEngine} from '../editor/route-engine.js';
import {CommandTypes,createCommand} from '../editor/command-types.js';
import {parseProject,serializeProject,createProject} from '../core/engineering/project-format.js';
import {resolveCatalogueOutlet} from '../core/engineering/catalogue-branch-outlet.js';
import {REDUCER_LOCAL_CENTRE} from '../core/engineering/reducer-fit-mode.js';
import {createCatalogueLibrary} from '../data/catalogue/library.js';
import {catalogueReplacement} from '../data/catalogue/replacement.js';
import {useMatchingPipeEndOds,useMatchingPipeEndWalls} from '../data/catalogue/pipe-end-authority.js';

const root=process.env.PCD_REDUCER_SNAPSHOT_DIR||new URL('../data/catalogue/snapshot/',import.meta.url);
const lib=createCatalogueLibrary({read:async n=>JSON.parse(await readFile(typeof root==='string'?resolve(root,n):new URL(n,root),'utf8'))});
const [reducers,olets,pipes]=await Promise.all(['REDUCER','OLET','PIPE'].map(f=>lib.loadFamily(f)));
const target=reducers.find(r=>r.id==='REDUCER|CONCENTRIC|NPS8|NPS6|SCH40');
const source=useMatchingPipeEndWalls(useMatchingPipeEndOds(target));
const pipe=id=>pipes.find(r=>r.id===id);
const olet=id=>olets.find(r=>r.id===id);
const p=(x,y=0,z=3000)=>({x,y,z});
const snap=e=>structuredClone(e.getState().model);
const flags=(r,id)=>r.engineering.find(v=>v.id===id);
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,`${a} != ${b}`);
async function fixture(){
 const e=createRouteEngine(),routeId=e.createPolyline([p(3650),p(15905)],{size:'200',schedule:'40',odMm:219.1,wallThicknessMm:8.18});
 const run=id=>e.getRoutes().find(r=>r.id===id);
 const insert=(payload)=>e.executePrepared([createCommand(CommandTypes.INSERT_PIPE_ATTACHMENT,{routeId,...payload})]);
 await insert({component:'REDUCER',id:'R1',segmentId:run(routeId).segments[0].id,stationMm:8350,subtype:'CONCENTRIC',length:300,branchSize:'150',smallSchedule:'40',odMm:219.1,wallThicknessMm:8.18,reducerSmallOdMm:168.3,reducerSmallWallThicknessMm:7.11});
 const a=flags(run(routeId),'R1').ports.runIn;
 const seg=run(routeId).segments.find(s=>s.to===a).id;
 await insert({component:'SUPPORT',id:'G01',segmentId:seg,stationMm:850,supportType:'GUIDE'});
 await insert({component:'SUPPORT',id:'RG02',segmentId:seg,stationMm:3150,supportType:'REST+GUIDE'});
 const definition=[
 ['W1',1850,'OLET|WELDOLET|NPS2|SCHSTD',p(0,0,1),75,52.48,38.1,'PIPE|NPS2|SCH40',1102.35],
 ['S1',4350,'OLET|SOCKOLET|NPS1|3000',p(0,-1,0),46.04,19.84,33.33,'PIPE|NPS1|SCH40',1307.12]
 ];
 for(const [id,stationMm,oid,direction,bodyOdMm,boreMm,riseMm,pid,branchLengthMm] of definition){
  await insert({component:'OLET',id,segmentId:seg,stationMm,outlet:{row:olet(oid),direction,bodyOdMm,boreMm,riseMm,branchPipe:pipe(pid),branchLengthMm}});
 }
 const project=createProject({...e.getState(),history:undefined});e.replaceProject(project);
 const selected={type:'REDUCER',attributes:{ROUTE_ID:routeId,ENGINEERING_ATTACHMENT_ID:'R1'}};
 const command=(row=source,changes={})=>createCommand(CommandTypes.REPLACE_PIPE_FITTING,{...catalogueReplacement(row,selected).payload,placementMode:REDUCER_LOCAL_CENTRE,...changes});
 return {e,routeId,run,seg,command,project};
}
const signatures=e=>Object.fromEntries(e.getDerivedComponents().filter(c=>['G01','RG02','W1','S1'].includes(c.id)).map(c=>[c.id,{geometry:c.geometry,restraints:c.metadata.restraints}]));
const compareWorld=(before,after)=>{
 for(const id of Object.keys(before)){
  for(const key of ['origin','ep1','ep2']){
   const a=before[id].geometry[key],b=after[id].geometry[key];
   if(a&&b)for(const axis of ['x','y','z'])near(a[axis],b[axis]);else assert.equal(a,b);
  }
  assert.deepEqual(after[id].restraints,before[id].restraints);
 }
};
test('explicit local mode shares preview and commit, retains anchored supports and both catalogue olets',async()=>{
 const {e,run,routeId,command,seg}=await fixture();const reopened=createRouteEngine();
 try{
  const before=snap(e),s0=signatures(e);
  assert.equal(Object.keys(s0).length,4);
  const legacy=await e.previewFitting(command(source,{placementMode:'centre'}));
  assert.equal(legacy.geometryStatus,'UNRESOLVED');assert.equal(legacy.placement.installedLengthMm,300);assert.deepEqual(e.getState().model,before);
  const preview=await e.previewFitting(command());assert.deepEqual(e.getState().model,before);
  assert.equal(preview.geometryStatus,'SPAN_MATCHED');assert.equal(preview.placement.installedLengthMm,152);
  await e.executePrepared([command()]);
  const r=run(routeId),fit=flags(r,'R1'),baseline=before.routes[0],ids=[fit.ports.runIn,fit.ports.runOut];
  assert.deepEqual(r.nodes.filter(n=>ids.includes(n.id)).map(n=>n.x).sort((a,b)=>a-b),[11924,12076]);
  assert.deepEqual(r.nodes.filter(n=>!ids.includes(n.id)),baseline.nodes.filter(n=>!ids.includes(n.id)));
  assert.deepEqual(r.segments,baseline.segments);
  compareWorld(s0,signatures(e));
  for(const id of ['W1','S1']){
   const item=flags(r,id),prior=flags(baseline,id);
   assert.deepEqual(item.lastPoint,prior.lastPoint);
   assert.deepEqual(item.ports,prior.ports);
   assert.equal(item.anchor.segmentId,seg);assert.notEqual(item.anchor.fraction,prior.anchor.fraction);
   assert.ok(resolveCatalogueOutlet(r,item).equipmentJoint);
  }
  assert.equal(fit.payload.catalogueRecordId,source.id);assert.equal(fit.payload.dryMassKg,undefined);
  const after=snap(e);
  assert.equal(e.getState().history.undoStack.length,1);
  await e.undoAsync();assert.deepEqual(e.getState().model,before);
  await e.redoAsync();assert.deepEqual(e.getState().model,after);
  reopened.replaceProject(parseProject(serializeProject(createProject(e.getState()),{compact:true})).project);
  assert.deepEqual(reopened.getState().model,after);
 }finally{e.dispose();reopened.dispose();}
});

test('refused preview and apply are atomic, including lost stations and invalid saddle footprint',async()=>{
 const {e,routeId,command,project,seg}=await fixture();
 const cases=[
  ['locked inlet',q=>{const r=q.model.routes[0];r.nodes.find(n=>n.id===flags(r,'R1').ports.runIn).locked=true;},source,/unlocked run faces/],
  ['on a linked face',q=>{const r=q.model.routes[0],id=flags(r,'R1').ports.runIn;const second=structuredClone(r);second.id='other-route';q.model.routes.push(second);q.model.connections=[{id:'held',a:{routeId,nodeId:id},b:{routeId:second.id,nodeId:id}}];},source,/linked or protected/],
  ['unresolved anchor',q=>{flags(q.model.routes[0],'G01').anchor.fraction=null;},source,/unresolved attachment/],
  ['mating OD conflict',()=>{},target,/both pipe sizes/],
  ['collapsed span',()=>{},{...source,length:9000},/collapse or reverse/],
  ['support leaves retained pipe',q=>{flags(q.model.routes[0],'G01').anchor.fraction=0.999;},{...source,length:500},/cannot stay at its world station/],
  ['olet saddle crosses new span end',q=>{const r=q.model.routes[0],s=r.segments.find(v=>v.id===seg),a=r.nodes.find(n=>n.id===s.from),b=r.nodes.find(n=>n.id===s.to),w=flags(r,'W1'),x=b.x-100;w.anchor.fraction=(x-a.x)/(b.x-a.x);w.lastPoint.x=x;const branch=r.segments.find(k=>k.from===w.ports.runOut);for(const id of [branch.from,branch.to])r.nodes.find(n=>n.id===id).x=x;assert.ok(resolveCatalogueOutlet(r,w).equipmentJoint);},{...source,length:450},/would lose its saddle or move/],
  ['wrong orientation',()=>{},{...source,subtype:'ECCENTRIC'},/standalone concentric reducer/]
 ];
 try{for(const [name,edit,row,message] of cases){
  const copy=structuredClone(project);edit(copy);e.replaceProject(copy);
  const before=e.getState();
  await assert.rejects(e.previewFitting(command(row)),message,name);
  await assert.rejects(e.executePrepared([command(row)]),message,name);
  assert.equal(e.getState().model,before.model,name);
  assert.deepEqual(e.getState().history,before.history,name);
 }}finally{e.dispose();}
});
