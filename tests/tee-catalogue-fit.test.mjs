import test from 'node:test';
import assert from 'node:assert/strict';
import {teeCatalogueFit} from '../core/engineering/tee-catalogue-fit.js';
import {editTopologyRecord} from '../editor/local-topology-command.js';
import {CommandTypes} from '../editor/command-types.js';
import {prepareConnectedFittingReplacement} from '../core/engineering/connected-fitting-replacement.js';

const n=(id,x,y)=>({id,x,y,z:0}),pipe=(id,from,to,odMm,wallThicknessMm)=>({id,from,to,kind:'PIPE',properties:{odMm,wallThicknessMm}});
const fixture=()=>({id:'r',spec:{size:'200',odMm:219.1,wallThicknessMm:8.18},nodes:[n('a',-1000,0),n('l',-150,0),n('r',150,0),n('z',1000,0),n('b',0,156),n('w',0,1000)],segments:[pipe('p1','a','l',219.1,8.18),pipe('p2','r','z',219.1,8.18),pipe('p3','b','w',114.3,6.02)],engineering:[{id:'t',type:'TEE',ports:{runIn:'l',runOut:'r',branch:'b'},payload:{size:'200',weight:8},lastPoint:n('t',0,0)}]});
const base={routeId:'r',id:'t',component:'TEE',placementMode:'keep',fields:{size:'200',catalogueRecordId:'tee:ref',catalogueSource:'pinned-source',odMm:219.1,wallThicknessMm:8.18,branchOdMm:114.3,branchWallThicknessMm:6.02,length:300,branchLength:156,weight:28}};
const run=(r,p)=>editTopologyRecord(r,{type:CommandTypes.REPLACE_PIPE_FITTING,payload:p});
test('a true three-face match at existing ports can author the catalogue identity',()=>{
 const r=fixture(),fit=teeCatalogueFit([r],[],base);
 assert.deepEqual(fit.rows.map(x=>x.status),['MATCH','MATCH','MATCH']);assert.equal(fit.placement.installedLengthMm,300);
 const out=run(r,base);assert.equal(out.route.engineering[0].payload.catalogueRecordId,'tee:ref');assert.equal(out.route.engineering[0].geometryStatus,'SPAN_MATCHED');assert.strictEqual(out.route.nodes,r.nodes);
});
test('equal nominal span cannot hide a known run conflict; original data is immutable',()=>{
 const r=fixture(),before=structuredClone(r),p={...base,fields:{...base.fields,odMm:219}};
 assert.deepEqual(teeCatalogueFit([r],[],p).rows.map(x=>x.status),['CONFLICT','CONFLICT','MATCH']);assert.throws(()=>run(r,p),/not verified/);assert.deepEqual(r,before);
});
test('matching run ODs and a requested centre move cannot hide missing branch information in local or network preparation',()=>{
 const r=fixture(),p={...base,placementMode:'centre',fields:{...base.fields,length:356,branchOdMm:undefined,branchWallThicknessMm:undefined}};
 assert.deepEqual(teeCatalogueFit([r],[],p).rows.map(x=>x.status),['MATCH','MATCH','UNKNOWN']);
 assert.throws(()=>run(r,p),/Branch/);assert.throws(()=>prepareConnectedFittingReplacement({command:{routeId:'r',payload:p},originals:[r],connections:[]}),/Branch/);
});
test('known dimensions do not authorize ambiguous incidence or unresolved geometry',()=>{
 const r=fixture();r.segments.push(pipe('duplicate','r','z',219.1,8.18));assert.throws(()=>run(r,base),/no unique resolved/);
 assert.throws(()=>run(fixture(),{...base,fields:{...base.fields,length:356}}),/face-to-face/);
});
test('reference-only is explicit, non-authoritative and idempotent',()=>{
 const r=fixture(),p={...base,catalogueTeeAction:'reference-only',fields:{...base.fields,odMm:219,length:356}};
 const next=run(r,p).route,t=next.engineering[0];assert.equal(t.teeCatalogueReference.status,'REFERENCE_ONLY');
 assert.equal(t.teeCatalogueReference.recordId,'tee:ref');assert.strictEqual(t.payload,r.engineering[0].payload);assert.equal(t.payload.weight,8);assert.equal(t.payload.catalogueRecordId,undefined);
 assert.strictEqual(next.nodes,r.nodes);assert.strictEqual(next.segments,r.segments);assert.strictEqual(run(next,p).route,next);
 assert.throws(()=>run(r,{...p,placementMode:'centre'}),/existing geometry/);
});
test('pipe-source selection does not infer an unlinked coincident cross-route end',()=>{
 const r=fixture(),external={id:'other',spec:r.spec,nodes:[n('k',0,156),n('v',0,300)],segments:[pipe('p','k','v',114.3,6.02)]};r.segments.pop();
 assert.equal(teeCatalogueFit([r,external],[],base).rows[2].status,'UNKNOWN');
 const l={a:{routeId:'r',nodeId:'b'},b:{routeId:'other',nodeId:'k'}};
 assert.equal(teeCatalogueFit([r,external],[l],base).rows[2].status,'MATCH');
});
import {createRouteEngine} from '../editor/route-engine.js';
test('shared engine refuses catalogue mismatch without touching model or history; explicit reference is undoable',async()=>{
 const e=createRouteEngine();try{e.replaceProject({model:{routes:[fixture()],components:[],guides:[],connections:[]}});const before=e.getState(),p={...base,placementMode:'centre',fields:{...base.fields,odMm:219}};const c={id:'guard',type:CommandTypes.REPLACE_PIPE_FITTING,payload:p};const preview=await e.previewFitting(c);assert.equal(preview.geometryStatus,'UNRESOLVED');assert.equal(preview.teeFit.rows[0].status,'CONFLICT');await assert.rejects(e.executePrepared([c]),/not verified/);assert.strictEqual(e.getState().model,before.model);assert.strictEqual(e.getState().history,before.history);await e.executePrepared([{...c,id:'ref',payload:{...p,placementMode:'keep',catalogueTeeAction:'reference-only'}}]);assert.equal(e.getState().model.routes[0].engineering[0].teeCatalogueReference.status,'REFERENCE_ONLY');assert.equal(e.getState().history.undoStack.length,1);assert.equal(e.undo(),true);assert.deepEqual(e.getState().model,before.model);}finally{e.dispose();}
});

import {registerPipeSectionRows} from '../core/engineering/pipe-section.js';
test('warming the pipe table preserves unknown weld authority and discloses the reference row',()=>{
 const r=fixture();r.segments[2].properties={size:'100',schedule:'40',odMm:null,wallThicknessMm:null};
 registerPipeSectionRows([]);
 assert.equal(teeCatalogueFit([r],[],base).rows[2].status,'UNKNOWN');
 try{
  registerPipeSectionRows([{id:'test-pipe-row',nominalNps:'4',schedule:'40',odMm:114.3,wallThicknessMm:6.02}]);
  const f=teeCatalogueFit([r],[],base);assert.equal(f.ok,false);assert.equal(f.rows[2].status,'UNKNOWN');
  assert.equal(f.rows[2].pipe.advisoryRecordId,'test-pipe-row');assert.equal(f.rows[2].pipe.odMm,114.3);
  assert.throws(()=>run(r,base),/test-pipe-row/);
 }finally{registerPipeSectionRows([]);}
});
test('two tee face roles cannot share an endpoint even when all measured numbers match',()=>{
 const r=fixture(),p={...base,fields:{...base.fields,branchOdMm:219.1,branchWallThicknessMm:8.18}};
 r.engineering[0].ports.branch='r';
 assert.deepEqual(teeCatalogueFit([r],[],p).rows.map(x=>x.status),['MATCH','UNKNOWN','UNKNOWN']);
 assert.throws(()=>run(r,p),/shared physical endpoint/);
});
test('catalogue tee insertion cannot cut pipe, book weight or create history; manual open geometry remains available',async()=>{
 const e=createRouteEngine();try{
  const r=fixture();e.replaceProject({model:{routes:[r],components:[],guides:[],connections:[]}});
  const b=e.getState(),payload={routeId:'r',segmentId:'p1',id:'new-tee',component:'TEE',facing:'Y+',length:300,branchLength:156,odMm:219,weight:28,dryMassKg:28,catalogueRecordId:'candidate-tee'};
  const command={id:'test-insert',type:CommandTypes.INSERT_PIPE_ATTACHMENT,payload};
  await assert.rejects(e.previewFitting(command),/not inserted.*219.00 mm.*219.10 mm.*CONFLICT.*Branch/);
  await assert.rejects(e.executePrepared([command]),/not inserted/);
  assert.strictEqual(e.getState().model,b.model);assert.strictEqual(e.getState().history,b.history);
  const {catalogueRecordId,dryMassKg,weight,...manual}=payload;
  await e.executePrepared([{...command,payload:manual}]);
  const inserted=e.getState().model.routes[0].engineering.find(t=>t.id===manual.id);
  assert.equal(Object.keys(inserted.ports).length,3);assert.equal(inserted.payload.catalogueRecordId,undefined);assert.equal(inserted.payload.dryMassKg,undefined);
 }finally{e.dispose();}
});
test('changing a mating pipe dimension invalidates a previously matching fit without moving the tee',()=>{
 const r=fixture(),placed=run(r,base).route;
 const changed={...placed,segments:placed.segments.map(s=>s.id==='p1'?{...s,properties:{...s.properties,wallThicknessMm:7}}:s)};
 const f=teeCatalogueFit([changed],[],base);
 assert.equal(f.rows[0].status,'CONFLICT');assert.equal(f.ok,false);
 assert.strictEqual(changed.nodes,placed.nodes);assert.throws(()=>run(changed,base),/Run 1/);
});

test('a stale pipe catalogue identity never labels an edited weld dimension as source-adopted',()=>{
 const r=fixture(),p=r.segments[0].properties;p.size='200';p.schedule='40';
 p.custom={'CATALOGUE-RECORD-ID':'run-pipe','CATALOGUE-REVISION':'pinned-test','CATALOGUE-IDENTITY':JSON.stringify({size:'200',schedule:'40',odMm:219.1,wallThicknessMm:8.18})};
 assert.equal(teeCatalogueFit([r],[],base).rows[0].pipe.odSource,'ADOPTED_CATALOGUE');
 p.wallThicknessMm=7;
 const a=teeCatalogueFit([r],[],base).rows[0];assert.equal(a.pipe.odSource,'MODEL');assert.equal(a.pipe.adoptedRevision,null);assert.equal(a.status,'CONFLICT');
});

import {changedPipeTeeWarnings,createTeeWeldFitReview} from '../core/engineering/tee-catalogue-fit.js';
import {reviewEngineeringExport} from '../core/engineering/export-preflight-review.js';
test('current tee weld fit is distinct from stored placement and historical quantities',async()=>{
 const r=run(fixture(),base).route, original={routes:[r],components:[],connections:[]};
 const changed={...original,routes:[{...r,segments:r.segments.map(s=>s.id==='p1'?{...s,properties:{...s.properties,wallThicknessMm:6.35}}:s)}]};
 const before=structuredClone(changed);
 const part=r.engineering[0];
 assert.equal(createTeeWeldFitReview(original)(r.id,part).status,'MATCH');
 assert.equal(createTeeWeldFitReview(changed)(r.id,part).status,'CONFLICT');
 assert.strictEqual(changed.routes[0].engineering,r.engineering);
 assert.equal(part.geometryStatus,'SPAN_MATCHED');assert.equal(part.payload.catalogueRecordId,'tee:ref');assert.equal(part.payload.weight,28);
 assert.equal(changedPipeTeeWarnings(changed,r.id,new Set(['p2'])).length,0);
 assert.match(changedPipeTeeWarnings(changed,r.id,new Set(['p1']))[0],/Tee weld fit needs review.*6\.35 mm/);
 for(const format of ['PROJECT','UXML']){
  const control=await reviewEngineeringExport({model:original,format}), reviewed=await reviewEngineeringExport({model:changed,format});
  assert.equal(control.counts['Tee weld fit needs review'],undefined);
  assert.equal(reviewed.counts['Tee weld fit needs review'],1);
  assert.match(reviewed.findings.find(f=>f.id===r.id+' / '+part.id)?.text,/current pipe dimensions conflict/);
 }
 assert.deepEqual(changed,before);
});
test('current tee review follows explicit cross-route pipe ends and keeps reference-only separate',()=>{
 const r=run(fixture(),base).route;const b={id:'linked',nodes:[n('k',0,156),n('v',0,1000)],segments:[pipe('q','k','v',114.3,7)],engineering:[]};
 const routes=[{...r,segments:r.segments.filter(s=>s.id!=='p3')},b];
 const m={routes,connections:[{a:{routeId:'r',nodeId:'b'},b:{routeId:'linked',nodeId:'k'}}]};
 assert.match(changedPipeTeeWarnings(m,'linked',new Set(['q']))[0],/Branch.*7\.00 mm.*CONFLICT/);
 assert.equal(createTeeWeldFitReview({...m,connections:[]})('r',r.engineering[0]).status,'UNKNOWN');
 assert.equal(createTeeWeldFitReview(m)('r',{...r.engineering[0],payload:{},teeCatalogueReference:{recordId:'ref',status:'REFERENCE_ONLY'}}),null);
});
