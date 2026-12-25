import test from 'node:test';
import assert from 'node:assert/strict';
import {newEngine,sketchL101,finishL101,routeOf,at} from './designer/models.mjs';
import {loadCatalogue} from './designer/catalogue.mjs';
import {partsAgree,newFindings} from '../core/engineering/parts-agree.js';
import {partName,routeName,readableMessage} from '../core/engineering/part-names.js';
import {createCommand,CommandTypes as T} from '../editor/command-types.js';
import {resolveClassCataloguePlan} from '../core/engineering/catalogue-class-application.js';
const model=e=>e.getState().model,run=(e,type,p)=>e.executeAsync(createCommand(type,p,{source:'test'}));
const line=async()=>{const e=newEngine();await sketchL101(e);await finishL101(e);return e;};
const kinds=list=>list.reduce((o,f)=>({...o,[f.kind]:(o[f.kind]||0)+1}),{});

test('A line drawn with the tools has no findings; open ends are only a note',async()=>{
 const e=await line();assert.deepEqual(partsAgree(model(e)),[]);const notes=partsAgree(model(e),{openEnds:true});assert.deepEqual(notes.map(n=>[n.level,n.text]),[['note','L-100 pipe 1 ends open'],['note','L-101 pipe 10 ends open'],['note','L-118 pipe 2 ends open']]);
});
test('The change of a class that leaves fittings behind is found, with names and without internal IDs',async()=>{
 const e=await line(),values={size:'200',schedule:'40',rating:'150',catalogueRules:[{component:'PIPE',size:'200',fields:{schedule:'40'}}]};
 await e.executeNetwork({type:'saveSpecification',specId:'BIG',values});const before=model(e),plan=await resolveClassCataloguePlan([routeOf(e,'L-101')],values,(await loadCatalogue()).resolver);
 const command={type:'assignSpecification',routeId:'L-101',specId:'BIG',retain:false,catalogueEdits:plan.edits,catalogueWarnings:plan.warnings},preview=await e.previewNetwork(command),swap=new Map(preview.routes.map(r=>[r.id,r]));
 const left=newFindings(before,{...before,routes:before.routes.map(r=>swap.get(r.id)||r)});assert.deepEqual(kinds(left),{SIZE:19});
 assert.ok(left.some(f=>f.text==='L-101 pipe 2 is DN 200, L-101 elbow 1 is DN 150'));assert.ok(left.some(f=>f.text==='L-101 pipe 3 is DN 200, HV-07 is DN 150'));for(const f of left)assert.doesNotMatch(f.text,/[0-9a-f]{8}-/);
});
test('A corner without elbow, a gap, a wrong schedule, a wrong length and a mixed flange set are found',async()=>{
 const e=newEngine();await run(e,T.ROUTE_POLYLINE_CREATE,{routeId:'A',points:[at(0,0,0),at(3000,0,0),at(3000,3000,0)],spec:{size:'150',schedule:'40',pipelineRef:'L-1'}});
 assert.deepEqual(partsAgree(model(e)).map(f=>f.text),['No elbow between L-1 pipe 1 and L-1 pipe 2 (90° turn)']);
 const l=await line(),m=structuredClone(model(l)),r=m.routes.find(r=>r.id==='L-101'),elbow=r.engineering.find(x=>x.type==='ELBOW');
 Object.assign(elbow.payload,{schedule:'80',wallThicknessMm:null});assert.match(partsAgree(m)[0].text,/schedule 40.*schedule 80|schedule 80.*schedule 40/);elbow.payload.schedule='40';
 r.engineering.find(x=>x.id==='HV-07:VALVE').payload.length=400;assert.ok(partsAgree(m).some(f=>f.kind==='LENGTH'&&f.text==='HV-07 is drawn 267 mm, its gate valve length is 400 mm'));r.engineering.find(x=>x.id==='HV-07:VALVE').payload.length=267;
 r.engineering.find(x=>x.id==='HV-07:INLET_FLANGE').payload.rating='300';assert.ok(partsAgree(m).some(f=>f.kind==='RATING'&&f.parts[0].assemblyId==='HV-07'));r.engineering.find(x=>x.id==='HV-07:INLET_FLANGE').payload.rating='150';
 const tp=m.routes.find(r=>r.id==='TP-1');tp.nodes.at(-1).z-=3;assert.deepEqual(partsAgree(m).map(f=>[f.kind,f.text]),[['GAP','3 mm gap between L-101 pipe 1 and L-100 pipe 1']].map(([k])=>[k,partsAgree(m)[0].text]));
});
test('Names: tags first, then line, kind and number; messages lose their internal IDs',async()=>{
 const e=await line(),r=routeOf(e,'L-101');assert.equal(routeName(r),'L-101');assert.equal(partName(r,r.segments[2].id),'L-101 pipe 3');assert.equal(partName(r,'HV-07:VALVE'),'HV-07');assert.equal(partName(r,'S-2'),'S-2');assert.equal(partName(r,r.engineering.find(x=>x.type==='ELBOW').id),'L-101 elbow 1');
 const id=r.segments[0].id;assert.equal(readableMessage('Explicit pipe specification retained at L-101/'+id+'; stopped',[r]),'Explicit pipe specification retained at L-101 pipe 1; stopped');assert.equal(readableMessage('Plain words',[r]),'Plain words');
});
