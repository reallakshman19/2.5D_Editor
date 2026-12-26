import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRouteEngine} from '../editor/route-engine.js';
import {createCommand,CommandTypes} from '../editor/command-types.js';
import {parseProject,portableProject} from '../core/engineering/project-format.js';
import {EngineeringInventory} from '../core/engineering/inventory.js';
import {createRecordFinder} from '../core/engineering/part-change-records.js';
import {inventoryCsv,OCCURRENCE_COLUMNS} from '../formats/engineering/export-mto-csv.js';
import {isIndexedProject,openIndexedPackage,readIndexedPage,verifyIndexedPayload} from '../formats/engineering/indexed-project-package.js';
import {validateIndexedLayout,writeIndexedProject} from '../formats/engineering/indexed-project-layout.js';
import {writeIndexedModelJson,writeIndexedOccurrenceCsv,writeIndexedSnapshot} from '../formats/engineering/indexed-project-exports.js';
import {IndexedProjectSession} from '../runtime/engineering/indexed-project-session.js';
import {stageIndexedOutput} from '../runtime/engineering/indexed-output-stage.js';
import {indexedFixture,indexedTeeFixture} from './smart2d-indexed-fixture.mjs';
import {loadCatalogue} from './designer/catalogue.mjs';

const MiB=1024*1024;
const portableJson=project=>JSON.parse(JSON.stringify(portableProject(project)));
const build=async write=>{const parts=[];await write({write(chunk){parts.push(chunk);}});return new File(parts,'P5 model.solidplan');};
const asJson=async view=>parseProject(await (await build(sink=>writeIndexedModelJson(view,sink))).text()).project;

class TestRecovery{
 constructor(){this.projects=new Map();this.sources=new Map();this.pages=new Map();this.fail=false;}
 async create(file,manifest){
  const id=String(this.projects.size+1),state={id,sourceId:id,name:manifest.name,revision:manifest.revision,savedRevision:manifest.revision,
   overrides:{},summaries:[],undo:manifest.history.undo,redo:manifest.history.redo};
  this.projects.set(id,state);this.sources.set(id,file);return state;
 }
 async source(id){return this.sources.get(id);}
 async describe(id){return this.projects.get(id);}
 async markSaved(state){return state.revision;}
 async page(ref){return this.pages.get(JSON.stringify(ref));}
 async commit(before,next,parts){
  if(this.fail)throw Error('Simulated interruption before recovery publication');
  if(this.projects.get(before.id).revision!==before.revision)throw Error('Revision conflict');
  for(const {key,part} of parts)this.pages.set(JSON.stringify([next.id,next.revision,key]),part);
  this.projects.set(next.id,next);return next;
 }
}
const translate={kind:'translate',routeId:'feed-A',xyz:{x:125,y:-40,z:25}};

test('P5 opens the directory with file slices and verifies only requested geometry pages on demand',async()=>{
 const {project}=indexedFixture({routes:20,spans:100,detail:96}),file=await build(sink=>writeIndexedProject(project,sink));
 const slices=[],source={size:file.size,slice(a,b){slices.push([a,b]);return file.slice(a,b);}};
 assert.equal(await isIndexedProject(source),true);slices.length=0;
 const opened=await openIndexedPackage(source),routes=validateIndexedLayout(opened.manifest);
 assert.equal(slices.length,3);assert.equal(routes.size,20);
 assert.ok(slices.reduce((n,[a,b])=>n+b-a,0)<file.size/2);
 const key=routes.get('feed-B').fields.find(f=>f.key==='segments').blocks[0].pages[0];
 const descriptor=opened.manifest.pages[key],offset=descriptor.offset;
 const data=new Uint8Array(await file.slice(offset,offset+1).arrayBuffer());data[0]^=1;
 const corrupt=new Blob([file.slice(0,offset),data,file.slice(offset+1)]),stillIndexed=await openIndexedPackage(corrupt);
 await assert.rejects(readIndexedPage(stillIndexed.part(key)),/checksum failed/);
 await assert.rejects(openIndexedPackage(file.slice(0,-1)),/footer/);
 assert.ok((await verifyIndexedPayload(opened)).verifiedPages>20);
});

test('P5 paged geometry and line edits match resident network transactions and retain exact bystanders',async t=>{
 const {project,terminal}=indexedFixture({routes:9,spans:160,detail:46});
 const source=await build(sink=>writeIndexedProject(project,sink)),recovery=new TestRecovery();
 const paged=await IndexedProjectSession.open(source,8*MiB,recovery);
 const resident=createRouteEngine();t.after(()=>resident.dispose());resident.replaceProject(project);
 const baseline=portableJson(project).model;
 for(const [intent,network] of [
  [translate,{type:'translate',routeId:'feed-A',dx:125,dy:-40,dz:25}],
  [{kind:'node',routeId:'feed-A',nodeId:terminal,xyz:{x:16150,y:-40,z:525}},
   {type:'nodeEdit',routeId:'feed-A',commands:[createCommand(CommandTypes.ROUTE_NODE_MOVE,{routeId:'feed-A',nodeId:terminal,absolute:{x:16150,y:-40,z:525}})]}],
  [{kind:'line',routeId:'feed-A',routeIds:['feed-B'],values:[{key:'material',value:'CHANGED DEFAULT'}]},
   {type:'editLineProperties',routeId:'feed-A',routeIds:['feed-A','feed-B'],values:[{key:'material',value:'CHANGED DEFAULT'}]}]
 ]){
  const preview=await paged.preview(intent);
  assert.deepEqual(new Set(preview.scope),new Set(['feed-A','feed-B']));assert.ok(preview.pages>=2);
  const before=resident.getState().model;
  assert.deepEqual((await asJson(paged.view)).model,portableJson({...project,model:before}).model);
  assert.equal(resident.executeNetworkSync(network).applied,true);
  await paged.apply(preview.token);
  assert.deepEqual((await asJson(paged.view)).model,portableJson({...project,model:resident.getState().model}).model);
 }
 const final=await asJson(paged.view);
 assert.deepEqual(final.model.routes[1],baseline.routes[1]);
 assert.equal(final.model.routes[0].segments[0].properties.material,'OCCURRENCE GRADE');
 assert.equal(final.model.routes.at(-1).nodes[0].x,16150);
 assert.equal(final.model.userSource.literal,baseline.userSource.literal);
});

test('P5 aborted commits preserve the last recoverable revision and verified files carry indexed undo and redo',async()=>{
 const {project}=indexedFixture(),source=await build(sink=>writeIndexedProject(project,sink)),recovery=new TestRecovery();
 const initial=await IndexedProjectSession.open(source,4*MiB,recovery);
 const prepared=await initial.preview(translate);assert.equal(initial.stats().revision,0);
 recovery.fail=true;await assert.rejects(initial.apply(prepared.token),/Simulated interruption/);recovery.fail=false;
 const recovered=await IndexedProjectSession.resume(initial.state.id,4*MiB,recovery);
 assert.equal(recovered.stats().revision,0);assert.equal((await recovered.detail('feed-A')).nodes[0].x,0);
 const other=await IndexedProjectSession.resume(initial.state.id,4*MiB,recovery),stale=await other.preview(translate);
 const edit=await recovered.preview(translate);await recovered.apply(edit.token);
 await assert.rejects(other.apply(stale.token),/Revision conflict/);
 const native=await build(sink=>writeIndexedSnapshot(recovered.view,sink)),reopened=await IndexedProjectSession.open(native,4*MiB,new TestRecovery());
 assert.equal(reopened.stats().revision,1);assert.equal((await reopened.detail('feed-A')).nodes[0].x,125);
 await reopened.replay('undo');assert.equal((await reopened.detail('feed-A')).nodes[0].x,0);
 await reopened.replay('redo');assert.equal((await reopened.detail('feed-B')).nodes[0].x,1325);
});

test('P5 stages verified native output, preserves an old destination on failure and streams the whole model and CSV',async()=>{
 const {project,spans}=indexedFixture({routes:12,spans:80,detail:73}),source=await build(sink=>writeIndexedProject(project,sink));
 const session=await IndexedProjectSession.open(source,4*MiB,new TestRecovery());
 let destinationOpens=0;
 const handle={async createWritable(){destinationOpens++;throw Error('Test destination must stay unopened');}};
 await assert.rejects(stageIndexedOutput({name:'witness.solidplan',limit:4*MiB,verifyProject:true,handle},async sink=>{
  await sink.write(new Uint8Array(await source.slice(0,-1).arrayBuffer()));
 }),/footer/);
 assert.equal(destinationOpens,0);
 const out=await stageIndexedOutput({name:'witness.solidplan',limit:4*MiB,verifyProject:true},sink=>writeIndexedSnapshot(session.view,sink));
 assert.ok(out.verification.verifiedPages>12);assert.equal(out.delivery,'download');
 const json=await asJson(session.view);assert.deepEqual(json.model,portableJson(project).model);
 let receipt;const csv=await build(async sink=>{receipt=await writeIndexedOccurrenceCsv(session.view,await session.index(),sink);});
 const inventory=new EngineeringInventory();for(const route of project.model.routes)inventory.updateRoute(route);inventory.updateInline(project.model.components);
 assert.equal(await csv.text(),inventoryCsv({occurrenceRows:[...inventory.occurrences()]},OCCURRENCE_COLUMNS));
 assert.equal(receipt.occurrences,spans+1);
});

test('P5 withholds edits over the working set while indexed model export still covers every record',async()=>{
 const {project}=indexedFixture({routes:4,spans:250,detail:650}),source=await build(sink=>writeIndexedProject(project,sink));
 const session=await IndexedProjectSession.open(source,MiB/2,new TestRecovery());
 assert.ok(session.stats().decodedBytes>session.stats().limit);
 await assert.rejects(session.preview(translate),/exceeds the indexed working set/);
 assert.equal(session.stats().revision,0);
 assert.deepEqual((await asJson(session.view)).model,portableJson(project).model);
});

async function indexedTeeRows(){
 const {resolver}=await loadCatalogue(),finder=createRecordFinder(resolver);
 await finder.prepare(['TEE']);
 const section={size:'100',branchSize:'100',schedule:'40',branchSchedule:'40',endType:'BW',subtype:'EQUAL'};
 return {teeRow:finder.mate(finder.find('TEE',section).row,section),branchRow:finder.exactPipeRows('100','40')[0]};
}

test('P5 tee topology publishes pages and layouts together and replays across saved revisions',async()=>{
 const {project,runId,stackId,segmentId,stationMm,point,spans}=indexedTeeFixture({detail:800});
 const recovery=new TestRecovery(),source=await build(sink=>writeIndexedProject(project,sink));
 const session=await IndexedProjectSession.open(source,4*MiB,recovery);
 const found=await session.pickTee({point,tolerance:800,mode:'INTERIOR'});
 assert.deepEqual(found.items.map(row=>row.routeId),[runId,stackId]);
 assert.deepEqual(found.items.map(row=>row.segmentId),[segmentId,segmentId]);
 await assert.rejects(session.preview({kind:'tee',command:{}}),/Select the intended run owner/);
 const command={...(await indexedTeeRows()),host:{routeId:runId,segmentId,stationMm},
  newPipe:{direction:{x:0,y:-1,z:0},lengthMm:850,lineNumber:'Indexed branch'}};
 await assert.rejects(session.preview({kind:'tee',command}),/Pipe envelope conflict.*line-2/);
 command.newPipe.direction.y=1;
 const plan=await session.preview({kind:'tee',command});
 assert.ok(plan.pages>6);assert.equal(plan.revision,0);
 assert.deepEqual(plan.change.anchors,['tee-shoe-upstream','tee-shoe-downstream']);
 assert.deepEqual((await asJson(session.view)).model,portableJson(project).model);
 recovery.fail=true;await assert.rejects(session.apply(plan.token),/Simulated interruption/);recovery.fail=false;
 const reopened=await IndexedProjectSession.resume(session.state.id,4*MiB,recovery);
 assert.equal(reopened.stats().pipes,spans);
 const fresh=await reopened.preview({kind:'tee',command});
 await reopened.apply(fresh.token);
 assert.equal(reopened.stats().pipes,spans+2);
 assert.ok(reopened.stats().peak<=4*MiB);
 const edit=await asJson(reopened.view),run=edit.model.routes.find(r=>r.id===runId);
 const legs=run.segments.filter(s=>s.sourceSegmentId===segmentId);
 assert.equal(legs.length,2);
 assert.deepEqual(run.engineering.filter(row=>row.id.startsWith('tee-shoe')).map(row=>row.anchor.segmentId),legs.map(s=>s.id));
 assert.deepEqual(edit.model.routes.find(r=>r.id===stackId),project.model.routes.find(r=>r.id===stackId));
 assert.deepEqual(edit.model.connections,[...project.model.connections,...fresh.change.links]);
 assert.ok((await reopened.index()).neighbors.get(runId).has(fresh.change.newRouteId));

 const saved=await build(sink=>writeIndexedSnapshot(reopened.view,sink));
 const active=await IndexedProjectSession.open(saved,4*MiB,new TestRecovery());
 await active.replay('undo');assert.deepEqual((await asJson(active.view)).model,portableJson(project).model);
 const undone=await build(sink=>writeIndexedSnapshot(active.view,sink));
 const redo=await IndexedProjectSession.open(undone,4*MiB,new TestRecovery());
 await redo.replay('redo');assert.deepEqual((await asJson(redo.view)).model,edit.model);
 const properties=await redo.preview({kind:'line',routeId:fresh.change.newRouteId,values:[{key:'material',value:'NEW GRADE'}]});
 await redo.apply(properties.token);
 const later=await build(sink=>writeIndexedSnapshot(redo.view,sink));
 const restored=await IndexedProjectSession.open(later,4*MiB,new TestRecovery());
 await restored.replay('undo');assert.deepEqual((await asJson(restored.view)).model,edit.model);
 await restored.replay('undo');assert.deepEqual((await asJson(restored.view)).model,portableJson(project).model);
});

test('P5 corner tee trims three explicitly chosen routes and retains both links through recovery',async()=>{
 const {project}=indexedFixture(),physical=project.model.routes[0].spec;
 const leg=(id,x,y,dx,dy)=>({id,spec:{...physical,pipeline:id},nodes:[{id:'a',x,y,z:0},{id:'b',x:dx,y:dy,z:0}],
  segments:[{id:'pipe',from:'a',to:'b',kind:'PIPE'}],engineering:[]});
 project.model.routes=[leg('west',-1000,0,0,0),leg('east',0,0,1000,0),leg('north',0,0,0,1200)];
 project.model.connections=[];
 const recovery=new TestRecovery(),source=await build(sink=>writeIndexedProject(project,sink));
 const session=await IndexedProjectSession.open(source,4*MiB,recovery);
 const {teeRow}=await indexedTeeRows(),ref=(routeId,end)=>({routeId,segmentId:'pipe',end});
 const plan=await session.preview({kind:'tee',command:{teeRow,corner:[ref('west','to'),ref('east','from'),ref('north','from')]}});
 assert.equal(plan.change.routeId,'west');assert.equal(plan.change.links.length,2);
 await session.apply(plan.token);
 const resumed=await IndexedProjectSession.resume(session.state.id,4*MiB,recovery);
 const after=await asJson(resumed.view);
 assert.equal(after.model.routes[0].engineering[0].id,plan.change.teeId);
 assert.deepEqual(after.model.connections,plan.change.links);
 await resumed.replay('undo');assert.deepEqual((await asJson(resumed.view)).model,portableJson(project).model);
});

for(const [name,env] of [['WT01','SMART2D_WT01_FILE'],['Sketch','SMART2D_SKETCH_FILE']]){
 test('P5 preserves the resident '+name+' audit model through indexed conversion and streamed JSON',{skip:!process.env[env]},async()=>{
  const before=await readFile(process.env[env]),project=parseProject(before.toString('utf8')).project;
  const archive=await build(sink=>writeIndexedProject(project,sink));
  const session=await IndexedProjectSession.open(archive,16*MiB,new TestRecovery());
  assert.deepEqual((await asJson(session.view)).model,portableJson(project).model);
  assert.deepEqual(await readFile(process.env[env]),before);
 });
}
