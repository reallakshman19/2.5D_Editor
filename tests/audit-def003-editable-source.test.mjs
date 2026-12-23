// An imported PCF with its own units, header and materials, plus parts authored in the editor,
// must reopen as the same editable project (PCF envelope) without changing the source document.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRouteEngine} from '../editor/route-engine.js';
import {createCatalogueLibrary} from '../data/catalogue/library.js';
import {matingCatalogueRows} from '../core/engineering/catalogue-assembly-plan.js';
import {parsePcf} from '../domains/piping/parser.js';
import {pcfToUxmlCeg} from '../formats/uxml/ceg-uxml-bridge.js';
import {serializeEngineeringPcf} from '../formats/engineering/export-pcf.js';
import {readEditablePcfProject} from '../formats/pcf/editable-pcf-project.js';
import {PCF_EDITABLE_PROJECT} from '../formats/pcf/pcf-attribute-contract.js';
const log={info(){},warn(){},error(){},count(){return 0;}};
const SOURCE=`ISOGEN-FILES ISOGEN.FLS
UNITS-BORE INCH
UNITS-CO-ORDS INCH
UNITS-WEIGHT LBS
PIPELINE-REFERENCE P-101
    PIPING-SPEC CS150
PIPE
    END-POINT 0 0 0 4
    END-POINT 0 0 0 4
MESSAGE-SQUARE
    TIE-IN BY OTHERS
PIPE
    END-POINT 0 0 0 4
    END-POINT 100 0 0 4
    ITEM-CODE PI-4
CONTINUATION
    CO-ORDS 100 0 0 4
MATERIALS
ITEM-CODE PI-4
    DESCRIPTION PIPE SMLS
`;
const read=text=>{const components=parsePcf(text,log);return {components,graph:pcfToUxmlCeg(components,'x.pcf')};};
const save=model=>serializeEngineeringPcf({model,sourceGraph:model.reference?.graph,sourceComponents:model.reference?.components||[]}).text;
const restore=text=>readEditablePcfProject(text,read(text).graph,'x.pcf');
const count=(text,line)=>text.split('\n').filter(l=>l.trim()===line).length;
async function authoredModel(){
 const lib=createCatalogueLibrary({read:async name=>JSON.parse(await readFile(new URL('../data/catalogue/snapshot/'+name,import.meta.url)))}),flange=(await lib.loadFamily('FLANGE')).find(f=>f.subtype==='WN'&&f.size==='100'&&f.rating==='150'&&f.facing==='RF'),gasket=matingCatalogueRows(flange,await lib.loadFamily('GASKET'),'GASKET')[0];
 const engine=createRouteEngine();
 try{
  const id=engine.createPolyline([{x:2540,y:0,z:0},{x:6540,y:0,z:0}],{size:'100',rating:'150',odMm:114.3,wallThicknessMm:6.02},{routeId:'R'}),route=engine.getRoutes().find(r=>r.id===id);
  await engine.executePrepared([{type:'INSERT_PIPE_ATTACHMENT',payload:{id:'PAIR',component:'VALVE',routeId:id,segmentId:route.segments[0].id,stationMm:2000,assembly:{kind:'FLANGE_PAIR',flange,gasket,installedGasketMm:3}},meta:{}}]);
  return structuredClone(engine.getState().model);
 }finally{engine.dispose();}
}

test('imported inch source with authored flanges reopens as the same editable project',async()=>{
 const model=await authoredModel(),source=read(SOURCE);model.reference={kind:'pcf',name:'x.pcf',...source};
 const first=save(model);
 assert.equal(count(first,'BOLT'),1);assert.equal(count(first,'UNITS-CO-ORDS INCH'),1);assert.equal(count(first,'UNITS-BOLT-DIA MM'),1);
 assert.ok(first.indexOf(PCF_EDITABLE_PROJECT)<first.indexOf('\nMESSAGE-SQUARE\n'));
 let text=first;
 for(let i=0;i<3;i++){
  const {project,warnings}=restore(text);assert.ok(project,warnings.join('; '));
  assert.deepEqual(project.model.routes,model.routes);
  // The zero-length source pipe was not written; the note and the real pipe keep their identity.
  assert.deepEqual(project.model.reference.components.map(c=>c.id),source.components.slice(1).map(c=>c.id));
  text=save(project.model);assert.equal(text,first);
 }
});

test('deleting the authored parts after reopening restores the imported header and materials',async()=>{
 const model=await authoredModel(),source=read(SOURCE);model.reference={kind:'pcf',name:'x.pcf',...source};
 const {project}=restore(save(model)),text=save({...project.model,routes:[]});
 assert.equal(/UNITS-BOLT|\nBOLT\n|FLANGE/.test(text),false);
 const tail=text.slice(text.indexOf('MATERIALS\n'));assert.equal(tail,SOURCE.slice(SOURCE.indexOf('MATERIALS\n')));
 assert.equal(count(text,'CONTINUATION'),1);
});

test('the saved project line is never kept as source content, and a changed file stays a reference',async()=>{
 const text=save(await authoredModel()),changed=text.replace(/END-POINT 6540 0 0/,'END-POINT 7540 0 0');assert.notEqual(changed,text);
 const {project,warnings}=restore(changed);assert.equal(project,null);assert.match(warnings[0],/read-only reference/);
 const reference=read(changed),again=serializeEngineeringPcf({model:{},sourceGraph:reference.graph,sourceComponents:reference.components}).text;
 assert.equal(again.includes(PCF_EDITABLE_PROJECT),false);assert.match(again,/END-POINT 7540 0 0/);
});

test('an invalid saved source document is refused',async()=>{
 const model=await authoredModel();model.reference={kind:'pcf',name:'x.pcf',...read(SOURCE)};
 const text=save(model).replace('"sourceDocument":{"headerLines":[','"sourceDocument":{"headerLines":[5,');
 const {project,warnings}=restore(text);assert.equal(project,null);assert.match(warnings[0],/source document/);
});
