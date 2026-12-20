import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createCatalogueLibrary,createDesignerCatalogueResolver} from '../data/catalogue/library.js';
import {createMasterDbStore} from '../data/masterdb-store.js';
import {catalogueOccurrencePayload} from '../core/engineering/catalogue-authoring.js';
import {catalogueReplacement} from '../data/catalogue/replacement.js';
import {authorMissingFlangeDimensions} from '../core/engineering/catalogue-flange-dimensions.js';
import {planCatalogueJoint,planFlangedValveAssembly} from '../core/engineering/catalogue-assembly-plan.js';
import {recoverFlangeColumns} from '../tools/pcd-flange-source-columns.mjs';

const library=createCatalogueLibrary({read:async name=>JSON.parse(await readFile(new URL('../data/catalogue/snapshot/'+name,import.meta.url),'utf8'))});
const rows=await library.loadFamily('FLANGE');
const resolver=createDesignerCatalogueResolver(createMasterDbStore(),library);
const q=r=>({component:r.component,subtype:r.subtype,size:r.size,rating:r.rating,endType:r.endType,facing:r.facing});
const cases=[[2,110,73,10],[4,145,102,14],[6,170,117,16],[8,190,133,17],[10,215,152,18]];
test('exactly five generated catalogue references carry an unresolved placement hold',()=>{
 assert.deepEqual(rows.filter(r=>r.placementHold).map(r=>r.id).sort(),cases.map(([n])=>'FLANGE|WN|NPS'+n+'|CL600|RTJ').sort());
});
for(const [n,bad,wn,line] of cases)test('NPS '+n+' holds RTJ authority and preserves valid RF control',()=>{
 const rtj=rows.find(r=>r.id==='FLANGE|WN|NPS'+n+'|CL600|RTJ'),rf=rows.find(r=>r.id==='FLANGE|WN|NPS'+n+'|CL600|METRIC');
 const h=rtj.placementHold,raw=library.raw(rtj.id);
 assert.equal(raw.wnLengthMm,bad);
 assert.deepEqual([h.suppliedMm,h.weldNeckColumnMm,h.sourceRow],[bad,wn,line]);
 assert.deepEqual(h.matchingStudColumns,n===8?['rf sb length']:['rf sb length','rtj sb len']);
 assert.equal(rtj.length,null);assert.equal(rtj.flangeHubLengthMm,null);
 assert.equal(rtj.fieldSources.length,undefined);assert.equal(rtj.flangeOdMm,raw.flangeOdMm);
 for(const recordId of [undefined,rtj.id]){
  const outcome=resolver.resolveComponent({...q(rtj),recordId});
  assert.equal(outcome.ok,false);assert.equal(outcome.resolved,null);assert.ok(outcome.warnings.includes('CATALOGUE_PLACEMENT_HELD'));
 }
 const custom=createMasterDbStore();custom.replaceRows([{...rtj,placementHold:null,length:bad}],{persist:false});
 assert.equal(createDesignerCatalogueResolver(custom,library).resolveComponent({...q(rtj),recordId:rtj.id}).ok,false);
 assert.throws(()=>catalogueOccurrencePayload(rtj),/placement held/i);
 assert.equal(catalogueReplacement(rtj,{type:'FLANGE',attributes:{ENGINEERING_ATTACHMENT_ID:'F1',ROUTE_ID:'P1'}}),null);
 assert.equal(authorMissingFlangeDimensions(rtj,{flangeHubLengthMm:100}).row,rtj);
 const gasket={...rtj,component:'GASKET',length:3,placementHold:null,id:'gasket'},valve={...rtj,component:'VALVE',faceToFaceMm:100,placementHold:null,id:'valve'};
 for(const plan of [planCatalogueJoint({kind:'FLANGE_PAIR',flange:rtj,gasket,installedGasketMm:3}),planFlangedValveAssembly(valve,rtj,gasket,3),planFlangedValveAssembly(valve,{...rtj,length:100},gasket,3)]){
  assert.equal(plan.compatibleSelection,false);assert.equal(plan.totalLengthMm,null);assert.deepEqual(plan.parts,[]);assert.match(plan.warnings.join(' '),/placement held/i);
 }
 assert.equal(rf.length,wn);assert.equal(rf.placementHold,undefined);
 assert.ok(resolver.resolveComponent({...q(rf),recordId:rf.id}).ok);
 assert.equal(catalogueOccurrencePayload(rf).length,wn);
});
test('cold project aliases cannot supply a pinned flange before source verification',async()=>{
 const rtj=rows.find(r=>r.id==='FLANGE|WN|NPS8|CL600|RTJ'),rf=rows.find(r=>r.id==='FLANGE|WN|NPS8|CL600|METRIC');
 const independentlyNamed={...q(rf),id:'PROJECT-WN-1',length:121};
 const store=createMasterDbStore();store.replaceRows([{...q(rtj),id:rtj.id,length:190},{...q(rf),id:rf.id,length:190},independentlyNamed],{persist:false});
 let failFlange=true;
 const cold=createCatalogueLibrary({read:async name=>{
  if(name==='flange.json'&&failFlange)throw Error('Pinned source unavailable');
  return JSON.parse(await readFile(new URL('../data/catalogue/snapshot/'+name,import.meta.url),'utf8'));
 }});
 const r=createDesignerCatalogueResolver(store,cold);
 const ask=row=>r.resolveComponent({...q(row),recordId:row.id});
 for(const alias of [rtj,rf]){
  assert.equal(ask(alias).ok,false);assert.deepEqual(ask(alias).warnings,['CATALOGUE_NOT_LOADED','FLANGE_SOURCE_VERIFICATION_REQUIRED']);
 }
 assert.equal(ask(independentlyNamed).resolved?.length,121);
 await assert.rejects(r.prepare('FLANGE'),/Pinned source unavailable/);
 assert.equal(ask(rtj).ok,false);assert.ok(ask(rtj).warnings.includes('FLANGE_SOURCE_VERIFICATION_REQUIRED'));
 failFlange=false;await r.prepare('FLANGE');
 assert.equal(ask(rtj).ok,false);assert.ok(ask(rtj).warnings.includes('CATALOGUE_PLACEMENT_HELD'));
 assert.equal(ask(rf).source,'pipe-component-data');assert.equal(ask(rf).resolved?.length,133);
 assert.equal(ask(independentlyNamed).resolved?.length,121);
});
test('source conflict requires matching row identity and an unambiguous named stud column',()=>{
 const wrap=(header,row)=>'0\n'+header+'\n'+row;
 const header='nb,nb,od,thickness,wn thk,rf sb length,rf sb length,rtj sb len';
 const base=library.raw('FLANGE|WN|NPS8|CL600|RTJ');
 const {placementHold,...r}={...base,sourceRow:3};
 assert.equal(recoverFlangeColumns(r,wrap(header,'8,200,420,55.6,133,190,190,195')),r);
 assert.equal(recoverFlangeColumns(r,wrap(header.replace(',rf sb length,rf sb length',',rf sb length,unused'),'8,200,421,55.6,133,190,190,195')),r);
 assert.equal(recoverFlangeColumns(r,wrap(header.replace(',rf sb length,rf sb length',',rf sb length,unused'),'6,200,420,55.6,133,190,190,195')),r);
});
