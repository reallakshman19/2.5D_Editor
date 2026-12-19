import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {createCatalogueLibrary,createDesignerCatalogueResolver} from '../data/catalogue/library.js';
import {catalogueOccurrencePayload} from '../core/engineering/catalogue-authoring.js';
import {catalogueReplacement,gateLayoutComparison} from '../data/catalogue/replacement.js';
import {createRouteEngine} from '../editor/route-engine.js';
import {liveWorker} from './engineering-live-worker-adapter.mjs';
import {gateLayoutRows} from '../tools/pcd-gate-layout-source.mjs';
import {enrichCegFromCatalogue} from '../data/catalogue/ceg-enrichment.js';
const literal=async file=>readFile(new URL('../data/catalogue/snapshot/'+file,import.meta.url));
const read=async file=>JSON.parse(await literal(file));
const lib=createCatalogueLibrary({read});
const references=await lib.loadLayoutReferences('VALVE'),base=await lib.loadFamily('VALVE');
const [row]=references;
const q={component:'VALVE',subtype:'GATE',size:'NPS8',endType:'BW',rating:'150'};
const resolver=createDesignerCatalogueResolver({getRows:()=>[],setLastResolution:()=>{}},lib);
test('six exact source-backed layout records have only BW length and separately labelled reference mass',async()=>{
 assert.equal(base.length,974);assert.equal(references.length,6);
 const m=await lib.manifest();assert.equal(createHash('sha256').update(await literal(m.layoutReferences.file)).digest('hex'),m.layoutReferences.sha256);
 assert.deepEqual(references.map(r=>[r.rating,r.length,r.referenceOnly.buttWeldKg.value]),[['150',419,122],['300',419,185],['600',660,351],['900',737,539],['1500',832,1003],['2500',1022,940]]);
 for(const p of references){
  assert.equal(p.fieldSources.length.sourceColumn,'BW-F/F');
  assert.equal(p.weight,null);assert.equal(p.fieldSources.weight,undefined);
  for(const k of ['valveBoreMm','valveBodyOdMm','valveEndOdMm','wallThicknessMm','valveOverallHeightMm','materialGrade'])assert.equal(p[k]??null,null);
  assert.equal(lib.raw(p.id),null);
 }
});
test('layout rows never auto-resolve or enrich an imported mechanical record, even by exact ID',async()=>{
 assert.equal(resolver.resolveComponent(q).ok,false);assert.equal(resolver.resolveComponent({...q,recordId:row.id}).ok,false);
 const original={components:{G1:{id:'G1',type:'VALVE',attributes:{NPS:'8',SUBTYPE:'GATE',RATING:'150',ENDTYPE:'BW','CATALOGUE-RECORD-ID':row.id}}}};
 const re=await enrichCegFromCatalogue(original,resolver);assert.equal(re.enriched,0);assert.equal(re.ceg.components.G1.derived,undefined);
 assert.equal(resolver.resolveComponent({...q,endType:'FLANGED',facing:'RF'}).resolved.length,292);
});
test('reference and installation boundaries reject crafted queries and physical payloads',()=>{
 const a={SIZE:'200',SUBTYPE:'GATE',ENDTYPE:'BW',ENGINEERING_ATTACHMENT_ID:'V',ROUTE_ID:'R'};
 const selected={type:'VALVE',attributes:a};
 assert.equal(gateLayoutComparison(row,selected,'centre').fields.length,419);
 assert.equal(gateLayoutComparison(row,selected,'auto'),null);
 for(const fields of [{SIZE:'100'},{ENDTYPE:'FLANGED'},{SUBTYPE:'BALL'},{RATING:'300'}])assert.equal(gateLayoutComparison(row,{...selected,attributes:{...a,...fields}},'keep'),null);
 assert.throws(()=>catalogueOccurrencePayload(row),/cannot be inserted/);assert.equal(catalogueReplacement(row,selected),null);
});
test('layout-preview command cannot be repurposed as synchronous or worker publication',async()=>{
 const e=createRouteEngine({liveAuthority:{workerFactory:liveWorker}});
 try{
  const pt=x=>({x,y:0,z:3000});const id=e.createPolyline([pt(0),pt(3600)],{size:'200'});
  await e.executePrepared([{type:'INSERT_PIPE_ATTACHMENT',payload:{routeId:id,id:'V',segmentId:e.getActiveRoute().segments[0].id,component:'VALVE',subtype:'GATE',size:'200',endType:'BW',stationMm:1800,length:300}}]);
  const before=e.getState().model,selected=e.getDerivedComponents().find(x=>x.id==='V'),payload=gateLayoutComparison(row,selected,'centre');
  assert.ok(payload);const cmd={type:'REPLACE_PIPE_FITTING',payload};
  const preview=await e.previewFitting(cmd);assert.equal(preview.placement.installedLengthMm,419);
  assert.equal(preview.geometryStatus,'SPAN_MATCHED');assert.equal(e.getState().model,before);
  assert.throws(()=>e.execute(cmd),/cannot be committed/);
  await assert.rejects(()=>e.executePrepared([cmd]),/cannot be committed/);
  await assert.rejects(()=>e.executeAsync(cmd),/cannot be committed/);
  const network={type:'replaceConnectedFitting',routeId:id,payload};
  assert.throws(()=>e.executeNetworkSync(network),/cannot be committed/);
  await assert.rejects(()=>e.executeNetwork(network),/cannot be committed/);
  assert.equal(e.getState().model,before);
 }finally{e.dispose();}
});
test('normalizer rejects RF fallback, duplicate or missing size, and inconsistent alternate evidence',async()=>{
 const src=mode=>async name=>{
  if(name.endsWith('SearchFile.csv'))return 'Vlbw1,ButtWelded Gate Valve\n';
  const imperial=name.includes('_Imperial_');
  const h=mode==='missingBw'?'NPS,DN,RF-F/F,RF-F/F,BW KG':'NPS,DN,RF-F/F,BW-F/F,BW KG';
  const m=mode==='badMass'&&imperial?'121':'122';
  const n=mode==='badUnit'&&imperial?'15':'16.5';
  const text='8,200,292,'+(imperial?n:'419')+','+m;
  return '5,2,3,4,5\n'+h+'\n'+(mode==='duplicate'?text+'\n':'')+(mode==='noSize'?text.replace('8,200','6,150'):text)+'\n';
 };
 for(const [mode,message] of [['missingBw',/exactly one BW-F/],['duplicate',/Ambiguous/],['noSize',/Ambiguous/],['badMass',/disagreement/],['badUnit',/disagreement/]])await assert.rejects(gateLayoutRows(src(mode)),message);
});
test('failed reference sidecar does not change normal catalogue availability',async()=>{
 const l=createCatalogueLibrary({read:async f=>f==='valve-layout.json'?{family:'VALVE',rows:[]}:read(f)});
 await assert.rejects(l.loadLayoutReferences('VALVE'),/snapshot mismatch/);
 assert.equal((await l.loadFamily('VALVE')).length,974);
});
