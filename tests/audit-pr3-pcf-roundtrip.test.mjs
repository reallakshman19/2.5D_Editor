import test from 'node:test';
import assert from 'node:assert/strict';
import {createRouteEngine} from '../editor/route-engine.js';
import {parsePcf} from '../domains/piping/parser.js';
import {pcfComponentsToCeg} from '../formats/pcf/pcf-to-ceg.js';
import {writeEngineeringPcf} from '../formats/pcf/engineering-pcf-writer.js';
import {serializeEngineeringPcf,serializeEngineeringPcfFile} from '../formats/engineering/export-pcf.js';
import {readEditablePcfProject} from '../formats/pcf/editable-pcf-project.js';
import {PCF_EDITABLE_PROJECT,isPcfSemanticAttribute} from '../formats/pcf/pcf-attribute-contract.js';
import {commitPreparedLine} from '../hud/prepared-route-actions.js';

const log={info(){},warn(){},error(...args){throw Error(JSON.stringify(args));},count(){return 0;}};
const p=(x,y=0,z=0)=>({x,y,z}),spec={size:'NPS4',odMm:114.3,wallThicknessMm:6.02};
function parse(text){const components=parsePcf(text,log);return {components,graph:pcfComponentsToCeg(components).graph};}
function restore(text){const {graph}=parse(text);return readEditablePcfProject(text,graph,'roundtrip.pcf');}
function exportModel(model){const ref=model.reference;return serializeEngineeringPcf({model,sourceGraph:ref?.graph,sourceComponents:ref?.components||[]});}
const occurrences=(text,type)=>text.split('\n').filter(line=>line===type).length;
const native='ISOGEN-FILES\nUNITS-BORE MM\nUNITS-CO-ORDS MM\nUNITS-WEIGHT KGS\nPIPELINE-REFERENCE P-1\nMESSAGE-SQUARE\n    NOTE BEFORE PIPE1\nPIPE\n    END-POINT 10 20 30 100\n    END-POINT 1010 20 30 100\n    ITEM-CODE EXT-PIPE\nMESSAGE-CIRCLE\n    CO-ORDS 1010 20 30\n    TEXT NODE 1\n';

test('external PCF ten cycles: exact canonical bytes, no header leaks, text and position retained',()=>{
 let {components,graph}=parse(native);
 const square=components[0];assert.equal(square.metadata.squareText,'NOTE BEFORE PIPE1');assert.deepEqual(square.metadata.squarePos,p(10,20,30));assert.equal(square.geometry.origin,null);assert.ok(!Object.hasOwn(square.attributes,'NOTE'));
 const first=writeEngineeringPcf(graph).text;assert.ok(!first.split('MESSAGE-SQUARE\n')[1].split('\nPIPE\n')[0].includes('CO-ORDS'));
 for(let i=0;i<10;i++){
  ({components,graph}=parse(first));
  for(const c of components){assert.ok(Object.keys(c.attributes).every(isPcfSemanticAttribute));assert.equal(c.attributes['PIPELINE-REFERENCE'],'P-1');}
  assert.deepEqual(components[0].metadata.squarePos,p(10,20,30));assert.equal(components[0].metadata.squareText,'NOTE BEFORE PIPE1');
  assert.equal(components[2].metadata.circleText,'NODE 1');assert.equal(writeEngineeringPcf(graph).text,first);
 }
 assert.equal(restore(first).project,null);
});

test('native scalar edits win over typed extension, transport fields never recursively nest',()=>{
 const stale={'ISOGEN-FILES':'','UNITS-BORE':'MM','ENGINEERING-ATTRIBUTES':JSON.stringify({ITEM:'old'}),'ENGINEERING-ID':'x',ITEM:'old',COUNT:5,FLAG:false,custom:{z:[1,2],a:'value'}};
 const source='PIPE\n    END-POINT 0 0 0 100\n    END-POINT 1000 0 0 100\n    ENGINEERING-ID x\n    ITEM new\n    COUNT 5\n    FLAG false\n    ENGINEERING-ATTRIBUTES '+JSON.stringify(stale)+'\n';
 const {components,graph}=parse(source),attrs=components[0].attributes;assert.deepEqual(attrs,{ITEM:'new',COUNT:5,FLAG:false,custom:{a:'value',z:[1,2]}});
 const result=writeEngineeringPcf(graph).text;assert.equal((result.match(/ENGINEERING-ATTRIBUTES/g)||[]).length,1);assert.equal(writeEngineeringPcf(parse(result).graph).text,result);
});

test('explicit square annotation retains custom attributes and coordinate; unresolved note does not invent coordinate',()=>{
 const text='MESSAGE-SQUARE\n    ITEM-CODE A\n    CO-ORDS 15 20 30\n    TEXT NOTE WITH SPACES\nMESSAGE-SQUARE\n    LAST NOTE\n';
 const {components,graph}=parse(text);assert.equal(components[0].attributes['ITEM-CODE'],'A');assert.equal(components[0].metadata.squareText,'NOTE WITH SPACES');assert.deepEqual(components[0].geometry.origin,p(15,20,30));assert.equal(components[1].geometry.origin,null);
 const out=writeEngineeringPcf(graph).text;assert.equal(occurrences(out,'MESSAGE-SQUARE'),2);assert.equal((out.match(/    CO-ORDS /g)||[]).length,1);assert.equal(writeEngineeringPcf(parse(out).graph).text,out);
});

test('authored route exact ownership, identities, connection, editability, and byte/chunk parity',async()=>{
 const engine=createRouteEngine(),fresh=createRouteEngine();
 try{
  engine.createPolyline([p(100,200,300),p(3100,200,300),p(3100,2200,300)],spec);
  engine.createPolyline([p(3100,2200,300),p(5100,2200,300)],spec);
  const routes=engine.getRoutes(),model={...engine.getState().model,connections:[{id:'join',a:{routeId:routes[0].id,nodeId:routes[0].nodes.at(-1).id},b:{routeId:routes[1].id,nodeId:routes[1].nodes[0].id},gapAtLink:0}]};
  const first=exportModel(model);assert.ok(first.text.includes(PCF_EDITABLE_PROJECT+' '));assert.equal(occurrences(first.text,'PIPE'),3);assert.equal(occurrences(first.text,'ELBOW'),0);
  let text=first.text;
  for(let i=0;i<10;i++){const {project,warnings}=restore(text);assert.deepEqual(warnings,[]);assert.deepEqual(project.model.routes,model.routes);assert.deepEqual(project.model.connections,model.connections);text=exportModel(project.model).text;assert.equal(text,first.text);}
  const restored=restore(text).project;fresh.replaceProject(restored);
  const r=fresh.getRoutes()[0],n=r.nodes[0];fresh.moveNode(r.id,n.id,p(n.x-100,n.y,n.z));assert.notEqual(exportModel(fresh.getState().model).text,text);
  assert.equal(fresh.undo(),true);assert.equal(exportModel(fresh.getState().model).text,text);
  for(const chunk of [1,2,512]){
   const bytes=serializeEngineeringPcfFile({model},chunk);assert.equal(new TextDecoder().decode(bytes.bytes),text);
   const parts=serializeEngineeringPcfFile({model},chunk,{parts:true});assert.equal(await new Blob(parts.fileParts).text(),text);assert.equal(parts.byteLength,Buffer.byteLength(text));
  }
 }finally{engine.dispose();fresh.dispose();}
});

test('qualified catalogue elbow restored without losing its original centre or tangent geometry',async()=>{
 const engine=createRouteEngine();
 try{
  engine.createPolyline([p(0),p(3000)],spec);
  const route=engine.getRoutes()[0],record={id:'qualified-fixture',source:'fixture/ELBOW.csv',angle:90,centerToEnd:152.4,odMm:114.3,wallThicknessMm:6.02,size:'NPS4'};
  await commitPreparedLine({draft:{routeId:route.id,anchorPoint:p(3000),commandText:'Y2000',cornerMode:'catalogue'}},{getRouteEngine:()=>engine,prepareCatalogue:async()=>{},resolveComponent:()=>({ok:true,source:'pipe-component-data',resolved:record})},()=>true);
  const model=engine.getState().model,first=exportModel(model),restored=restore(first.text);assert.ok(restored.project,restored.warnings.join(';'));assert.equal(occurrences(first.text,'ELBOW'),1);assert.deepEqual(restored.project.model.routes,model.routes);assert.equal(exportModel(restored.project.model).text,first.text);
  const {components}=parse(first.text),elbow=components.find(c=>c.type==='ELBOW'),pipes=components.filter(c=>c.type==='PIPE');
  assert.deepEqual(elbow.geometry.ep1,pipes[0].geometry.ep2);assert.deepEqual(elbow.geometry.ep2,pipes[1].geometry.ep1);
 }finally{engine.dispose();}
});

test('mixed native reference plus authored route: no duplicate source and byte-identical re-export',()=>{
 const engine=createRouteEngine();try{
  engine.createPolyline([p(2000),p(4000)],spec);const {components,graph}=parse(native);
  const model={...engine.getState().model,reference:{kind:'pcf',name:'e.pcf',components,graph}};
  const first=exportModel(model),{project,warnings}=restore(first.text);assert.ok(project,warnings.join(';'));assert.equal(project.model.reference.components.length,3);assert.equal(project.model.routes.length,1);assert.deepEqual(project.model.routes,model.routes);assert.equal(exportModel(project.model).text,first.text);
 }finally{engine.dispose();}
});

test('stale, malformed, unknown, duplicate and misplaced extensions never override native coordinates',()=>{
 const engine=createRouteEngine();try{
  engine.createPolyline([p(20),p(1020)],spec);const first=exportModel(engine.getState().model).text,line=first.split('\n').find(l=>l.startsWith(PCF_EDITABLE_PROJECT+' '));
  const changed=first.replace('END-POINT 1020 0 0','END-POINT 2020 0 0');
  assert.equal(parse(changed).components.find(c=>c.type==='PIPE').geometry.ep2.x,2020);
  const bad=[changed,first.replace(line,PCF_EDITABLE_PROJECT+' invalid'),first.replace(line,line.replace('"version":1','"version":99')),first.replace(line,line+'\n'+line),first.replace(line+'\n','')+line+'\n'];
  for(const text of bad){const result=restore(text);assert.equal(result.project,null);assert.ok(result.warnings.some(w=>w.includes('read-only reference')));}
  const crlf=first.replace(/\n/g,'\r\n');assert.ok(restore(crlf).project);
 }finally{engine.dispose();}
});

import {industrialNativeModels} from './engineering-ir13-industrial-fixtures.mjs';
test('six industrial native configurations preserve complete authored project and physical PCF',()=>{
 for(const {name,model} of industrialNativeModels()){
  const first=exportModel(model),result=restore(first.text);assert.ok(result.project,name+': '+result.warnings.join('; '));
  for(const key of ['routes','components','connections','guides'])assert.deepEqual(result.project.model[key],model[key],name+' '+key);
  assert.equal(exportModel(result.project.model).text,first.text,name+' byte identity');
 }
});

test('large split-route model remains split and exact across chunked export and reopen',()=>{
 const count=1000,route={id:'split-route',spec,nodes:Array.from({length:count+1},(_,i)=>({id:'n'+i,...p(i*1000)})),segments:Array.from({length:count},(_,i)=>({id:'s'+i,from:'n'+i,to:'n'+(i+1),kind:'PIPE'})),engineering:[]},model={routes:[route],components:[],guides:[],connections:[]};
 const first=exportModel(model),{project,warnings}=restore(first.text);assert.ok(project,warnings.join(';'));assert.equal(project.model.routes[0].segments.length,count);assert.equal(occurrences(first.text,'PIPE'),count);assert.equal(exportModel(project.model).text,first.text);
 const parts=serializeEngineeringPcfFile({model},64,{parts:true});assert.equal(Buffer.concat(parts.fileParts.map(x=>Buffer.from(x))).toString('utf8'),first.text);
});
