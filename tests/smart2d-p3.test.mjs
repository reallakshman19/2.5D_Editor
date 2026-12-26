import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import test from 'node:test';
import {loadCatalogue} from './designer/catalogue.mjs';
import {createRouteEngine} from '../editor/route-engine.js';
import {createRecordFinder} from '../core/engineering/part-change-records.js';
import {catalogueOccurrencePayload,pipeCatalogueProperties} from '../core/engineering/catalogue-authoring.js';
import {createProject,parseProject,serializeProject} from '../core/engineering/project-format.js';
import {planPartChange} from '../core/engineering/part-change-plan.js';
import {classQualificationContext,normalizeClassQualification,pipeClassValues,validateClassOccurrence} from '../core/engineering/piping-class-validation.js';
import {missingPipeOdCommand,previewMissingPipeOds} from '../core/engineering/pipe-od-reconciliation.js';
import {EngineeringInventory} from '../core/engineering/inventory.js';
import {exportContentDigest,issueFindings,makeIssueReceipt} from '../core/engineering/export-issue.js';
import {reviewEngineeringExport} from '../core/engineering/export-preflight-review.js';
import {serializeEngineeringExport} from '../formats/engineering/export-snapshot.js';
import {uxmlToCeg} from '../formats/uxml/ceg-uxml-bridge.js';
import {testQualification} from './smart2d-qualification-fixtures.mjs';

const point=(id,x,y,z=0)=>({id,x,y,z});
const pipe=(id,from,to,properties)=>({id,from,to,kind:'PIPE',...(properties?{properties}:{})});
const spec=(size='100',schedule='40',odMm=114.3,wallThicknessMm=6.02)=>({size,schedule,odMm,wallThicknessMm,endType:'BW',material:'Witness material'});
const route=(id,nodes=[point('a',-1500,0),point('b',1500,0)],section=spec())=>({id,spec:{...section,pipeline:id},nodes,segments:[pipe('run','a','b')],engineering:[]});
const model=(...routes)=>({routes,components:[],connections:[],guides:[]});
const resolverPromise=loadCatalogue();
async function records(){
 const {resolver}=await resolverPromise,finder=createRecordFinder(resolver);
 await finder.prepare(['TEE','REDUCER']);
 const want={size:'100',branchSize:'100',schedule:'40',endType:'BW',subtype:'EQUAL'};
 return {finder,resolver,teeRow:finder.mate(finder.find('TEE',want).row,want),branchRow:finder.exactPipeRows('100','40')[0]};
}
async function use(t,source){
 const e=createRouteEngine();t.after(()=>e.dispose());e.replaceProject({model:source});return e;
}
const interior=({teeRow,branchRow},options={})=>({teeRow,branchRow,host:{routeId:'header',segmentId:'run',stationMm:1500},
 newPipe:{direction:{x:0,y:1,z:0},lengthMm:850,lineNumber:'new branch'},...options});

test('P3 interior tee preserves stations, exact source and a single history receipt through reopen and UXML',async t=>{
 const header=route('header'),sourceRow=await records();
 header.engineering.push({id:'shoe',type:'SUPPORT',payload:{subtype:'REST'},anchor:{segmentId:'run',fraction:.25}});
 const e=await use(t,model(header)),base=e.getState(),plan=await e.previewProductionTee(interior(sourceRow));
 assert.deepEqual(plan.change.trims,[105,105,0]);
 assert.deepEqual(plan.change.fit.map(({status,odMm,wallMm})=>[status,odMm,wallMm]),Array.from({length:3},()=>['MATCH',114.3,6.02]));
 assert.deepEqual(plan.change.anchors,['shoe']);
 assert.strictEqual(e.getState().model,base.model);
 const receipt=await e.applyBranchConnection(plan),edited=e.getState().model;
 assert.ok(receipt.undoRecordId);
 assert.equal(e.getState().history.undoStack.length,1);
 assert.deepEqual(edited.routes[0].segments.map(s=>s.sourceSegmentId),['run','run']);
 assert.equal(edited.routes[0].engineering[0].anchor.fraction*1395,750);
 assert.equal(edited.routes[1].nodes[1].y,955);
 assert.equal(edited.connections.length,1);
 const snapshot=parseProject(serializeProject(createProject(e.getState(),'Tee witness'))).project.model;
 assert.equal(snapshot.routes[0].engineering[1].payload.catalogueRecordId,'FITTING|TEE_STRAIGHT|NPS4|SCH40|METRIC');
 const xml=uxmlToCeg(serializeEngineeringExport('uxml',{model:snapshot}).text,{deferGeometry:true}).ceg;
 assert.equal(xml.topologyLinks.find(link=>link.metadata?.connectionId)?.metadata.connectionId,edited.connections[0].id);
 const inventory=new EngineeringInventory();for(const r of snapshot.routes)inventory.updateRoute(r);
 const occurrences=[...inventory.occurrences()],tee=occurrences.find(r=>r.attachmentId===receipt.change.teeId);
 assert.match(tee.sourceGeometry,/"sourceSpans"/);
 assert.equal(tee.catalogueRecordId,sourceRow.teeRow.id);
 assert.equal(occurrences.find(r=>r.attachmentId==='shoe').hostSegmentId,edited.routes[0].segments[0].id);
 assert.equal(inventory.result().pipeLengthMm,3640);
 await e.undoAsync();assert.deepEqual(e.getState().model,base.model);
 await assert.rejects(e.applyBranchConnection(plan),/Model changed/);
 await e.redoAsync();assert.deepEqual(e.getState().model,edited);
});

test('P3 production corner requires explicit opposed legs and flips the checked branch with its link',async t=>{
 const routes=[route('west',[point('a',-1000,0),point('b',0,0)]),route('east',[point('a',0,0),point('b',1000,0)]),
  route('north',[point('a',0,0),point('b',0,1200)])],e=await use(t,model(...routes));
 const {teeRow}=await records(),ref=(routeId,end)=>({routeId,segmentId:'run',end});
 const input={teeRow,corner:[ref('west','to'),ref('east','from'),ref('north','from')]};
 await assert.rejects(e.previewProductionTee({...input,corner:[input.corner[0],input.corner[2],input.corner[1]]}),/opposed/);
 const plan=await e.previewProductionTee(input);
 assert.deepEqual(plan.change.lines.map(r=>r.line),['west','east','north']);
 const receipt=await e.applyBranchConnection(plan);
 assert.equal(e.getState().model.connections.length,2);
 const command={type:'flipWeldedFitting',routeId:'west',fittingId:receipt.change.teeId};
 const flip=await e.previewNetwork(command);
 assert.equal(flip.flip.ports.runIn,receipt.change.links[0].a.nodeId);
 assert.ok(flip.routes.find(r=>r.id==='north').nodes.some(n=>Math.abs(n.y+1200)<1e-6));
 assert.equal((await e.executeNetwork(command)).applied,true);
 assert.equal(e.getState().model.connections.length,2);
});

test('P3 clearance, short takeout and swallowed supports prevent any tee write',async t=>{
 const pinned=await records(),r=route('header'),obstacle=route('obstacle',[point('a',-900,700),point('b',900,700)]),engine=await use(t,model(r,obstacle));
 const basis=engine.getState();
 await assert.rejects(engine.previewProductionTee(interior(pinned)),/Pipe envelope conflict/);
 await assert.rejects(engine.previewProductionTee(interior(pinned,{host:{routeId:'header',segmentId:'run',stationMm:100}})),/straight pipe on each side/);
 assert.strictEqual(engine.getState().model,basis.model);
 const withShoe=route('header');withShoe.engineering.push({id:'fixed station',type:'SUPPORT',payload:{},anchor:{segmentId:'run',fraction:.5}});
 engine.replaceProject({model:model(withShoe)});
 await assert.rejects(engine.previewProductionTee(interior(pinned)),/takeout contains attachment fixed station/);
});

test('P3 concentric reducer flip swaps the two sourced pipe sections and owns one undo',async t=>{
 const {finder}=await records(),row=finder.mate(finder.find('REDUCER',{size:'100',branchSize:'80',schedule:'40',smallSchedule:'40',subtype:'CONCENTRIC'}).row);
 const r={...route('reducer'),nodes:[point('a',-1000,0),point('large',-51,0),point('small',51,0),point('b',1000,0)],
  segments:[pipe('large-leg','a','large',pipeCatalogueProperties({},finder.exactPipeRows('100','40')[0])),
   pipe('small-leg','small','b',pipeCatalogueProperties({},finder.exactPipeRows('80','40')[0]))],
  engineering:[{id:'rd',type:'REDUCER',ports:{runIn:'large',runOut:'small'},payload:catalogueOccurrencePayload(row)}]};
 const e=await use(t,model(r)),base=e.getState().model,command={type:'flipWeldedFitting',routeId:r.id,fittingId:'rd'};
 const preview=await e.previewNetwork(command);
 assert.deepEqual(preview.flip.affected.map(v=>[v.fromSize,v.toSize]),[['100','80'],['80','100']]);
 assert.equal((await e.executeNetwork(command)).applied,true);
 assert.equal(e.getState().model.routes[0].segments[0].properties.custom['CATALOGUE-RECORD-ID'],'PIPE|NPS3|SCH40');
 assert.deepEqual(e.getState().model.routes[0].engineering[0].ports,{runIn:'small',runOut:'large'});
 await e.undoAsync();assert.deepEqual(e.getState().model,base);
});

test('P3 class rules retain sourced limits and block a mixed batch without touching any route',async t=>{
 const e=await use(t,model(route('a'),route('b',[point('a',-1500,1000),point('b',1500,1000)]))),{resolver}=await records();
 const qualification=testQualification();
 assert.throws(()=>normalizeClassQualification({...qualification,source:{document:'Class 150'}}),/edition/);
 const values={qualification,temperature1C:40,pressure1KPa:250,pressure1Basis:'GAUGE'};
 await e.executeNetwork({type:'saveSpecification',specId:'QA',values});
 await e.executeNetwork({type:'assignSpecification',specId:'QA',routeId:'a'});
 const a=e.getState().model.routes[0],ctx=classQualificationContext(a);
 const validate=v=>validateClassOccurrence(ctx,'PIPE',{...pipeClassValues(a,a.segments[0]),...v});
 assert.equal(validate({}).status,'PASS');
 assert.equal(validate({pressure1KPa:501}).status,'FAIL');
 assert.equal(validate({pressure1Basis:'ABSOLUTE'}).status,'UNKNOWN');
 const before=e.getState(),parts=['a','b','a'].map(routeId=>({routeId,id:'run'}));
 const blocked=await planPartChange(before.model,{parts,to:{schedule:'80'}},resolver);
 assert.equal(blocked.impact.matched,2);
 assert.equal(blocked.blocked,true);
 assert.equal((await e.executeNetwork(blocked.command)).applied,false);
 assert.strictEqual(e.getState().model,before.model);
 assert.strictEqual(e.getState().history,before.history);
 const good=await planPartChange(before.model,{parts,to:{rating:'300'}},resolver);
 assert.equal(good.blocked,false);
 assert.equal((await e.executeNetwork(good.command)).applied,true);
 assert.deepEqual(e.getState().model.routes.map(r=>r.spec.rating),['300','300']);
});

test('P3 OD preview is exact, leaves unknown qualifiers untouched, and issues require current coverage and dispositions',async t=>{
 const a=route('a',undefined,spec('100','40',null,6.02)),b=route('b',[point('a',-1500,1000),point('b',1500,1000)],spec('100','',null,null));
 const e=await use(t,model(a,b)),{finder}=await records(),review=await previewMissingPipeOds(e.getState().model,finder);
 assert.equal(review.missing,2);
 assert.deepEqual(review.groups.map(g=>g.candidates.map(r=>r.id)),[['PIPE|NPS4|SCH40'],[]]);
 const command=missingPipeOdCommand(review,new Map([[review.groups[0].key,'PIPE|NPS4|SCH40']]));
 assert.equal((await e.executeNetwork(command)).applied,true);
 assert.equal(e.getState().model.routes[0].segments[0].properties.odMm,114.3);
 assert.equal(e.getState().model.routes[1].spec.odMm,null);
 const exported=await reviewEngineeringExport({model:e.getState().model,format:'UXML'});
 const artifacts=[{name:'file.uxml'}],stamp={id:'fixture',revision:5};
 const clearance={complete:true,revision:5,coveredPipes:2,overlapCount:1};
 assert.throws(()=>makeIssueReceipt({id:'a',stamp,review:exported,reviewed:true,artifacts}),/Complete pipe clearance/);
 assert.throws(()=>makeIssueReceipt({id:'a',stamp,review:exported,reviewed:true,artifacts,clearance}),/disposition/);
 const exceptionNotes=Object.fromEntries(issueFindings(exported,clearance).map(row=>[row.id,'Fixture exception']));
 assert.equal(makeIssueReceipt({id:'a',stamp,review:exported,reviewed:true,artifacts,clearance,exceptionNotes}).state,'REVIEWED_ISSUE');
 const content=Buffer.alloc(4*1024*1024+11,15),digest=await exportContentDigest(new Blob([content]));
 const expected=createHash('sha256').update(createHash('sha256').update(content.subarray(0,digest.blockBytes)).digest())
  .update(createHash('sha256').update(content.subarray(digest.blockBytes)).digest()).digest('hex');
 assert.equal(digest.hex,expected);
});
