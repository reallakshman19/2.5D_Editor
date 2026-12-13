import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createCadDocumentSession} from '../js/ui/cad/cad-document-session.js';
import {DxfBlock} from '../formats/dxf/model/dxf-block.js';
import {DxfEntity} from '../formats/dxf/model/dxf-entity.js';
import {listNamedBlockDefinitions,resolveBlockDefinition} from '../formats/dxf/model/block-registry.js';
import {CadInsertController} from '../js/renderer/cad-insert-controller.js';
import {createRouteEngine} from '../editor/route-engine.js';
import {createCommand,CommandTypes} from '../editor/command-types.js';
import {createPlanarConicGuide,conicGuidePoint,conicGuideLength} from '../geometry/engineering-conic-guide.js';
const p=(x,y,z=0)=>({x,y,z}),near=(a,b)=>assert.ok(Math.abs(a-b)<1e-6, a+' != '+b);
test('B02 actual rack, native definitions, distinct INSERT identities and undo',()=>{
 const bytes=readFileSync(new URL('../test/benchmark-piping-rack.dxf',import.meta.url),'utf8'),session=createCadDocumentSession();
 const {document}=session.loadDxf(bytes,'benchmark-piping-rack.dxf');
 const line=new DxfEntity({type:'LINE',layerId:'0',geometry:{start:p(0,0),end:p(1000,0)}});
 document.addBlock(new DxfBlock({name:'R02_NAMED_A',entities:[line]}));
 document.addBlock(new DxfBlock({name:'R02_NAMED_B',entities:[line]}));
 document.addBlock(new DxfBlock({name:'*R02_INTERNAL',isAnonymous:true,entities:[line]}));
 const names=listNamedBlockDefinitions(document).map(b=>b.name);
 assert.ok(names.includes('R02_NAMED_A')&&names.includes('R02_NAMED_B'));assert.ok(!names.includes('*R02_INTERNAL'));
 assert.equal(resolveBlockDefinition(document,'r02_named_a').name,'R02_NAMED_A');assert.equal(resolveBlockDefinition(document,'absent'),null);
 const count=document.blocks.size,original=document.entities.length,controller=new CadInsertController({cadSession:session});
 const a=controller.insertBlock('R02_NAMED_A',p(10000,30000),0,1),b=controller.insertBlock('R02_NAMED_A',p(20000,30000),90,2);
 assert.notEqual(a.id,b.id);assert.equal(a.attributes.blockName,b.attributes.blockName);assert.equal(document.blocks.size,count);
 assert.deepEqual(b.geometry.insertionPoint,p(20000,30000));assert.equal(b.geometry.rotation,90);
 assert.equal(document.entities.length,original+2);assert.equal(controller.insertBlock('missing',p(0,0)),null);
 session.undo();assert.equal(document.entities.filter(e=>!e.state?.deleted).length,original+1);
 session.redo();assert.equal(document.entities.filter(e=>!e.state?.deleted).length,original+2);
 assert.equal(document.blocks.size,count);
});
test('B05 exact conic, source offset, 90 degree arc and adverse inputs',()=>{
 for(const offset of [0,731000]){
  const c=p(offset+10000,30000),a=p(c.x+1000,c.y),b=p(c.x,c.y+2000);
  const g=createPlanarConicGuide('ARC',[c,a,b]);near(g.radius,1000);near(g.sweep,Math.PI/2);near(conicGuideLength(g),500*Math.PI);
  near(conicGuidePoint(g,1).x,c.x);near(conicGuidePoint(g,1).y,c.y+1000);
  const circle=createPlanarConicGuide('CIRCLE',[c,a]);near(conicGuideLength(circle),2000*Math.PI);
  assert.throws(()=>createPlanarConicGuide('CIRCLE',[c,c]));
  assert.throws(()=>createPlanarConicGuide('ARC',[c,a,p(c.x+2000,c.y)]));
  assert.throws(()=>createPlanarConicGuide('ARC',[c,a,p(c.x,c.y,1)]));
 }
});
test('real RouteEngine exact guide identity, geometry projection and history',async()=>{
 const e=createRouteEngine();try{
 const before=e.getState().model;
 const cmd=createCommand(CommandTypes.GUIDE_CREATE,{id:'R02-CIRCLE',guideType:'CIRCLE',points:[p(731000,30000),p(732000,30000)]},{source:'analytic-witness'});
 await e.executeAsync(cmd);const after=e.getState().model;
 assert.equal(after.guides.length,before.guides.length+1);assert.deepEqual(after.routes,before.routes);assert.deepEqual(after.components,before.components);
 const g=after.guides.at(-1),visible=e.getDerivedComponents().find(c=>c.id===g.id);assert.equal(visible.type,'GUIDE');assert.equal(g.conic.radius,1000);
 assert.deepEqual(visible.geometry.conic,g.conic);assert.deepEqual(visible.geometry.points[0],visible.geometry.points.at(-1));
 e.moveGuide(g.id,{dx:250,dy:-125,dz:50});const moved=e.getState().model.guides.at(-1);
 assert.deepEqual(moved.conic.center,p(731250,29875,50));assert.equal(moved.conic.radius,1000);
 assert.equal(await e.undoAsync(),true);assert.deepEqual(e.getState().model,after);
 assert.equal(await e.undoAsync(),true);assert.deepEqual(e.getState().model,before);
 assert.equal(await e.redoAsync(),true);assert.deepEqual(e.getState().model,after);
 }finally{e.dispose();}
});

import {createClosedPlanarGuide} from '../geometry/engineering-planar-guide.js';
import {buildEngineeringExportGraph} from '../formats/engineering/export-graph.js';
import {cegToDxf} from '../formats/dxf/ceg-to-dxf.js';
test('B05 exact five authored guide families and native DXF export',async()=>{
 const e=createRouteEngine();try{
 const a=p(741000,30000),b=p(751000,40000),c=p(741000,35000),d=p(744000,35000),f=p(741000,36000);
 const cases=[['RECTANGLE',[a,b],{}],['POLYGON',[c,d],{sides:4}],['ELLIPSE',[c,d,f],{}],['CIRCLE',[c,d],{}],['ARC',[c,d,f],{}]];
 const before=e.getState().model;
 for(const [type,points,options] of cases)assert.ok(await e.executeAsync(createCommand(CommandTypes.GUIDE_CREATE,{id:'B05-'+type,guideType:type,points,options})));
 const m=e.getState().model;assert.equal(m.guides.length,5);assert.deepEqual(m.routes,before.routes);assert.deepEqual(m.components,before.components);
 const rect=m.guides[0].planar,poly=m.guides[1].planar,ellipse=m.guides[2].conic;
 assert.deepEqual(rect.vertices,[a,p(751000,30000),b,p(741000,40000)]);assert.equal(poly.sides,4);near(Math.hypot(poly.vertices[0].x-c.x,poly.vertices[0].y-c.y),3000);
 near(ellipse.ratio,1/3);near(conicGuidePoint(ellipse,.25).y,36000);
 assert.throws(()=>createClosedPlanarGuide('POLYGON',[c,d],{}));assert.throws(()=>createClosedPlanarGuide('RECTANGLE',[a,p(a.x,40000)]));assert.throws(()=>createPlanarConicGuide('ELLIPSE',[c,d,p(742000,35000)]));
 const graph=buildEngineeringExportGraph({model:m});assert.equal(graph.components['B05-ELLIPSE'].derived.guideConic.kind,'ELLIPSE');
 const session=createCadDocumentSession(),native=session.loadDxf(cegToDxf(graph),'guide-b05.dxf').document;
 const actual=native.entities.map(x=>x.type);for(const type of ['POLYLINE','ELLIPSE','CIRCLE','ARC'])assert.ok(actual.includes(type),type+' native output');
 const nativeEllipse=native.entities.find(x=>x.type==='ELLIPSE');near(nativeEllipse.geometry.ratio,1/3);
 for(let i=0;i<5;i++)assert.equal(await e.undoAsync(),true);assert.deepEqual(e.getState().model,before);
 for(let i=0;i<5;i++)assert.equal(await e.redoAsync(),true);assert.deepEqual(e.getState().model,m);
 }finally{e.dispose();}
});
