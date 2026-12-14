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

import {createPathGuide,samplePathGuide} from '../geometry/engineering-path-guide.js';
import {MatchPropertiesCommand} from '../core/commands/cad/edit-commands/match-properties-command.js';
import {AddEntityCommand} from '../core/commands/cad/index.js';
import {DxfDocumentWriter} from '../formats/dxf/writer/dxf-document-writer.js';
import {DxfDocumentParser} from '../formats/dxf/parser/dxf-document-parser.js';
test('B05 exact construction LINE POLYLINE SPLINE, analytic midpoint and native output',async()=>{
 const e=createRouteEngine();try{
 const a=p(731000,30000),b=p(732000,32000),c=p(733000,30000),before=e.getState().model;
 for(const [kind,points] of [['LINE',[a,c]],['POLYLINE',[a,b,c,a]],['SPLINE',[a,b,c]]])await e.executeAsync(createCommand(CommandTypes.GUIDE_CREATE,{id:'path-'+kind,guideType:kind,points}));
 const m=e.getState().model;assert.equal(m.guides.length,3);assert.deepEqual(m.routes,before.routes);assert.deepEqual(m.components,before.components);
 const spline=m.guides[2].path;assert.equal(spline.spline.degree,2);assert.deepEqual(spline.spline.knots,[0,0,0,1,1,1]);
 const samples=samplePathGuide(spline);assert.deepEqual(samples[0],a);assert.deepEqual(samples.at(-1),c);near(samples[32].x,732000);near(samples[32].y,31000);
 assert.equal(m.guides[1].path.closed,true);assert.throws(()=>createPathGuide('LINE',[a,a]));assert.throws(()=>createPathGuide('SPLINE',[a]));assert.throws(()=>createPathGuide('POLYLINE',[a,{x:NaN,y:0,z:0}]));
 const doc=createCadDocumentSession().loadDxf(cegToDxf(buildEngineeringExportGraph({model:m})),'path-guides.dxf').document;
 assert.ok(doc.entities.some(x=>x.type==='LINE'));assert.ok(doc.entities.some(x=>x.type==='POLYLINE'));const s=doc.entities.find(x=>x.type==='SPLINE');assert.equal(s.geometry.degree,2);assert.deepEqual(s.geometry.knots,[0,0,0,1,1,1]);
 e.moveGuide('path-SPLINE',{dx:100,dy:200,dz:300});assert.deepEqual(e.getState().model.guides[2].path.spline.controlPoints[0],p(731100,30200,300));assert.ok(await e.undoAsync());assert.deepEqual(e.getState().model,m);
 for(let i=0;i<3;i++)assert.ok(await e.undoAsync());assert.deepEqual(e.getState().model,before);for(let i=0;i<3;i++)assert.ok(await e.redoAsync());assert.deepEqual(e.getState().model,m);
 }finally{e.dispose();}
});
test('Native Match Properties: absent/explicit scale, transparency, untouched geometry, history and reopen',()=>{
 const session=createCadDocumentSession(),{document:doc}=session.createBlankDocument('match-exact.dxf',{acadVersion:'AC1024'});
 const add=(y,style)=>{const entity=new DxfEntity({type:'LINE',layerId:'0',style,geometry:{start:p(0,y),end:p(1000,y),extrusion:p(0,0,1)},state:{generated:true}});session.executeCommand(new AddEntityCommand(entity));return entity;};
 const src=add(0,{}),target=add(500,{lineTypeScale:3,transparency:33554560}),explicit=add(1000,{lineTypeScale:2.5,transparency:33554560}),other=add(1500,{});
 const prior=structuredClone(target.style),geometry=structuredClone(target.geometry),unrelated=structuredClone(other.style);
 session.executeCommand(new MatchPropertiesCommand(src.id,[target.id]));assert.deepEqual(target.style,src.style);assert.ok(!Object.hasOwn(target.style,'lineTypeScale'));assert.deepEqual(target.geometry,geometry);assert.deepEqual(other.style,unrelated);
 session.undo();assert.deepEqual(target.style,prior);session.redo();assert.deepEqual(target.style,src.style);
 session.executeCommand(new MatchPropertiesCommand(explicit.id,[target.id]));assert.deepEqual(target.style,explicit.style);
 const reread=DxfDocumentParser.parse(DxfDocumentWriter.writeBytes(doc),{fileName:'match-exact.dxf'}),round=reread.entities.find(x=>x.geometry?.start?.y===500);
 assert.equal(round.style.lineTypeScale,2.5);assert.equal(round.style.transparency,33554560);assert.deepEqual(round.geometry,geometry);
});

import {cegToUxmlXml,uxmlToCeg} from '../formats/uxml/ceg-uxml-bridge.js';
import {hydrateEditableUxml} from '../formats/uxml/editable-uxml-import.js';
import {exactGuideFromDerived} from '../geometry/engineering-guide-exchange.js';
test('B05 eight exact guides through UXML XML, editable reopen, move, delete, re-export and undo',async()=>{
 const e=createRouteEngine(),reopened=createRouteEngine();try{
 const a=p(741000,30000),b=p(751000,40000),c=p(741000,35000),d=p(744000,35000),q=p(741000,36000);
 const cases=[['LINE',[a,b],{}],['POLYLINE',[a,b,c,a],{}],['SPLINE',[a,b,c],{}],['RECTANGLE',[a,b],{}],['POLYGON',[c,d],{sides:5}],['ELLIPSE',[c,d,q],{}],['CIRCLE',[c,d],{}],['ARC',[c,d,q],{}]];
 for(const [type,points,options] of cases)await e.executeAsync(createCommand(CommandTypes.GUIDE_CREATE,{id:'exchange-'+type,guideType:type,points,options}));
 const m=e.getState().model,xml=cegToUxmlXml(buildEngineeringExportGraph({model:m}));
 const imported=uxmlToCeg(xml,{skipCatalogueEnrichment:true}),result=hydrateEditableUxml(imported,'B05');
 assert.equal(result.project.model.guides.length,8);assert.equal(result.project.model.routes.length,0);assert.equal(result.project.model.components.length,0);
 reopened.replaceProject(result.project);const before=reopened.getState().model;
 for(const g of m.guides){const actual=before.guides.find(x=>x.id===g.id);assert.ok(actual);assert.equal(actual.type,g.type);for(const k of ['path','planar','conic','points'])assert.deepEqual(actual[k],g[k]);}
 const bad=structuredClone(imported.ceg.components['exchange-CIRCLE'].derived);bad.guideConic.radius=-1;assert.throws(()=>exactGuideFromDerived(bad));bad.guideCoordinateUnit='IN';assert.throws(()=>exactGuideFromDerived(bad));
 reopened.moveGuide('exchange-ELLIPSE',{dx:125,dy:250,dz:50});const moved=reopened.getState().model;
 assert.deepEqual(moved.guides.find(x=>x.id==='exchange-ELLIPSE').conic.center,p(c.x+125,c.y+250,50));
 await reopened.executeAsync(createCommand(CommandTypes.GUIDE_DELETE,{id:'exchange-POLYGON'}));const edited=reopened.getState().model;
 const round=hydrateEditableUxml(uxmlToCeg(cegToUxmlXml(buildEngineeringExportGraph({model:edited})),{skipCatalogueEnrichment:true}),'edited').project.model;
 assert.equal(round.guides.length,7);assert.ok(!round.guides.some(x=>x.id==='exchange-POLYGON'));assert.equal(round.routes.length,0);for(const g of edited.guides){const x=round.guides.find(a=>a.id===g.id);for(const k of ['path','planar','conic','points'])assert.deepEqual(x[k],g[k]);}
 assert.ok(await reopened.undoAsync());assert.deepEqual(reopened.getState().model,moved);assert.ok(await reopened.undoAsync());assert.deepEqual(reopened.getState().model,before);assert.equal(cegToUxmlXml(buildEngineeringExportGraph({model:m})).includes('exchange-POLYGON'),true);
 }finally{e.dispose();reopened.dispose();}
});
test('Native imported record overlay: optional scale and transparency insert, update, remove; save without mutating geometry',()=>{
 const s=createCadDocumentSession(),{document:doc}=s.createBlankDocument('style-overlay.dxf',{acadVersion:'AC1024'});
 const add=(y,style)=>{const e=new DxfEntity({type:'LINE',layerId:'0',style,geometry:{start:p(0,y),end:p(1000,y),extrusion:p(0,0,1)},state:{generated:true}});s.executeCommand(new AddEntityCommand(e));};
 add(0,{});add(500,{lineTypeScale:2.5,transparency:33554560});add(1000,{lineTypeScale:3,transparency:33554600});
 const original=DxfDocumentWriter.writeBytes(doc),session=createCadDocumentSession(),native=session.loadDxf(original,'style-overlay.dxf').document;
 const [plain,styled,target]=native.entities.filter(e=>e.type==='LINE'),old=structuredClone(target.geometry);
 const reparse=()=>DxfDocumentParser.parse(DxfDocumentWriter.writeBytes(native),{fileName:'style-reopen.dxf'}).entities.filter(e=>e.type==='LINE');
 session.executeCommand(new MatchPropertiesCommand(plain.id,[target.id]));let rows=reparse();assert.equal(rows[2].style.lineTypeScale,undefined);assert.equal(rows[2].style.transparency,null);assert.deepEqual(rows[2].geometry,old);
 session.executeCommand(new MatchPropertiesCommand(styled.id,[plain.id,target.id]));rows=reparse();for(const i of [0,2]){assert.equal(rows[i].style.lineTypeScale,2.5);assert.equal(rows[i].style.transparency,33554560);}
 assert.deepEqual(rows[1].geometry,styled.geometry);assert.deepEqual(rows[2].geometry,old);session.undo();rows=reparse();assert.equal(rows[2].style.lineTypeScale,undefined);session.undo();assert.deepEqual(DxfDocumentWriter.writeBytes(native),original);
});

import {transformConstructionGuide} from '../geometry/engineering-guide-transform.js';
test('R03 exact guide transforms, analytical distances, distinct copies, native/UXML reopen and undo',async()=>{
 const e=createRouteEngine();try{
 const a=p(731000,30000),b=p(741000,40000),c=p(731000,35000),d=p(734000,35000),q=p(731000,36000);
 for(const [type,points,options] of [['LINE',[a,b],{}],['POLYLINE',[a,b,c,a],{}],['SPLINE',[a,b,c],{}],['RECTANGLE',[a,b],{}],['POLYGON',[c,d],{sides:5}],['ELLIPSE',[c,d,q],{}],['CIRCLE',[c,d],{}],['ARC',[c,d,q],{}]])await e.executeAsync(createCommand(CommandTypes.GUIDE_CREATE,{id:'r03-'+type,guideType:type,points,options}));
 const before=e.getState().model,pivot=a,apply=payload=>e.executeAsync(createCommand(CommandTypes.GUIDE_TRANSFORM,payload));
 for(const g of before.guides){await apply({id:g.id,transform:{kind:'rotate',pivot,angle:90}});const actual=e.getState().model.guides.find(x=>x.id===g.id);assert.equal(actual.type,g.type);const expected=g.conic?.center||g.points[0],got=actual.conic?.center||actual.points[0];near(got.x,pivot.x-(expected.y-pivot.y));near(got.y,pivot.y+(expected.x-pivot.x));}
 const rotated=e.getState().model;for(const g of rotated.guides)await apply({id:g.id,transform:{kind:'scale',pivot,factor:2}});
 const scaled=e.getState().model;near(scaled.guides.find(g=>g.type==='CIRCLE').conic.radius,6000);
 const ellipse=scaled.guides.find(g=>g.type==='ELLIPSE');near(Math.hypot(ellipse.conic.majorAxis.x,ellipse.conic.majorAxis.y),6000);near(ellipse.conic.ratio,1/3);assert.ok(Number.isFinite(conicGuideLength(ellipse.conic)));
 for(const g of scaled.guides)await apply({id:g.id,transform:{kind:'mirror',pivot,angle:0}});
 const mirrored=e.getState().model,arc=mirrored.guides.find(g=>g.type==='ARC');near(arc.conic.sweep,Math.PI/2);
 await apply({id:'r03-CIRCLE',transform:{kind:'array',delta:p(0,0,3200),count:3},copyIds:['array-1','array-2','array-3']});
 const m=e.getState().model;assert.equal(m.guides.length,11);assert.equal(m.routes.length,0);assert.equal(m.components.length,0);near(m.guides.find(g=>g.id==='array-3').conic.center.z,9600);
 assert.throws(()=>transformConstructionGuide(ellipse,{kind:'scale',pivot,factor:0}));assert.throws(()=>transformConstructionGuide(ellipse,{kind:'mirror',pivot,angle:NaN}));
 const round=hydrateEditableUxml(uxmlToCeg(cegToUxmlXml(buildEngineeringExportGraph({model:m})),{skipCatalogueEnrichment:true}),'R03').project.model;
 assert.equal(round.guides.length,11);for(const g of m.guides){const actual=round.guides.find(x=>x.id===g.id);assert.ok(actual);for(const k of ['path','planar','conic','points'])assert.deepEqual(actual[k],g[k]);}
 const doc=createCadDocumentSession().loadDxf(cegToDxf(buildEngineeringExportGraph({model:m})),'r03-transforms.dxf').document;assert.ok(doc.entities.some(x=>x.type==='SPLINE'));assert.ok(doc.entities.some(x=>x.type==='ELLIPSE'));assert.equal(doc.entities.filter(x=>x.type==='CIRCLE').length,4);
 assert.ok(await e.undoAsync());assert.deepEqual(e.getState().model,mirrored);assert.ok(await e.redoAsync());assert.deepEqual(e.getState().model,m);
 }finally{e.dispose();}
});

import {guideMeasurement} from '../geometry/engineering-guide-line-edit.js';
test('R03 line editing: hand geometry versus actual authority, source selection, history and no physical mutation',async()=>{
 const e=createRouteEngine();try{
 const make=(id,a,b)=>e.executeAsync(createCommand(CommandTypes.GUIDE_CREATE,{id,guideType:'LINE',points:[a,b]}));
 await make('line',p(731000,30000),p(741000,30000));await make('other',p(741000,30000),p(741000,35000));await make('unrelated',p(731000,50000),p(741000,50000));
 const initial=e.getState().model,edit=(id,transform,copyIds)=>e.executeAsync(createCommand(CommandTypes.GUIDE_TRANSFORM,{id,transform,copyIds})),get=id=>e.getState().model.guides.find(g=>g.id===id);
 near(guideMeasurement(get('line'),'dist').value,10000);
 await edit('line',{kind:'trim',endpoint:1,point:p(739000,30000)});near(guideMeasurement(get('line'),'dist').value,8000);
 await edit('line',{kind:'extend',endpoint:1,point:p(741000,30000)});near(guideMeasurement(get('line'),'dist').value,10000);
 await edit('line',{kind:'join',otherId:'other'});assert.equal(get('line').type,'POLYLINE');assert.ok(!get('other'));assert.deepEqual(get('line').path.definition,[p(731000,30000),p(741000,30000),p(741000,35000)]);
 await edit('line',{kind:'explode'},['exploded']);assert.equal(get('line').type,'LINE');near(guideMeasurement(get('exploded'),'dist').value,5000);
 await edit('line',{kind:'break',point:p(735000,30000)},['split']);near(guideMeasurement(get('line'),'dist').value,4000);near(guideMeasurement(get('split'),'dist').value,6000);
 await edit('line',{kind:'offset',distance:500});assert.deepEqual(get('line').path.definition,[p(731000,30500),p(735000,30500)]);
 await edit('line',{kind:'stretch',endpoint:1,point:p(731000,33500,4000)});near(guideMeasurement(get('line'),'dist').value,5000);
 const final=e.getState().model;assert.deepEqual(get('unrelated'),initial.guides[2]);assert.equal(final.routes.length,0);assert.equal(final.components.length,0);
 for(let i=0;i<7;i++)assert.ok(await e.undoAsync());assert.deepEqual(e.getState().model,initial);for(let i=0;i<7;i++)assert.ok(await e.redoAsync());assert.deepEqual(e.getState().model,final);
 }finally{e.dispose();}
});

import {solveGuideCorner} from '../geometry/engineering-guide-corner.js';
test('R03 exact corner fillet and chamfer, source coordinates, atomic history and native reopen',async()=>{
 const e=createRouteEngine();try{
 const origin=p(731000,30000),a=p(741000,30000),b=p(731000,40000);
 for(const [id,end] of [['corner-a',a],['corner-b',b]])await e.executeAsync(createCommand(CommandTypes.GUIDE_CREATE,{id,guideType:'LINE',points:[origin,end]}));
 const initial=e.getState().model,edit=(kind,params)=>e.executeAsync(createCommand(CommandTypes.GUIDE_TRANSFORM,{id:'corner-a',transform:{kind,otherId:'corner-b',...params},copyIds:['new-corner']}));
 await edit('fillet',{radius:1000});const m=e.getState().model,arc=m.guides.find(g=>g.id==='new-corner');assert.equal(arc.type,'ARC');near(arc.conic.center.x,732000);near(arc.conic.center.y,31000);near(arc.conic.sweep,Math.PI/2);near(conicGuideLength(arc.conic),Math.PI*500);near(guideMeasurement(m.guides[0],'dist').value,9000);near(guideMeasurement(m.guides[1],'dist').value,9000);
 assert.equal(m.routes.length,0);assert.equal(m.components.length,0);assert.ok(await e.undoAsync());assert.deepEqual(e.getState().model,initial);
 await edit('chamfer',{distance1:3000,distance2:4000});const final=e.getState().model;near(guideMeasurement(final.guides[2],'dist').value,5000);
 assert.throws(()=>solveGuideCorner([origin,a],[origin,b],{kind:'fillet',radius:20000}));assert.throws(()=>solveGuideCorner([origin,a],[p(731003.2,30000),b],{kind:'fillet',radius:1000}));assert.throws(()=>solveGuideCorner([origin,a],[origin,p(731000,40000,1)],{kind:'fillet',radius:1000}));
 const doc=createCadDocumentSession().loadDxf(cegToDxf(buildEngineeringExportGraph({model:final})),'corner.dxf').document;assert.equal(doc.entities.filter(x=>x.type==='LINE').length,3);
 assert.ok(await e.undoAsync());assert.deepEqual(e.getState().model,initial);assert.ok(await e.redoAsync());assert.deepEqual(e.getState().model,final);
 }finally{e.dispose();}
});
test('R03 older DXF source remains unchanged, explicit forward export retains group 440',()=>{
 const s=createCadDocumentSession(),{document:doc}=s.createBlankDocument('legacy.dxf',{acadVersion:'AC1015'}),e=new DxfEntity({type:'LINE',layerId:'0',style:{transparency:33554560,lineTypeScale:2.5},geometry:{start:p(0,0),end:p(1000,0),extrusion:p(0,0,1)},state:{generated:true}});s.executeCommand(new AddEntityCommand(e));
 assert.throws(()=>DxfDocumentWriter.writeBytes(doc),/440/);const bytes=DxfDocumentWriter.writeAsVersion(doc,'AC1024'),r=DxfDocumentParser.parse(bytes,{fileName:'upgraded.dxf'});assert.equal(r.source.acadVersion,'AC1024');assert.equal(r.entities[0].style.transparency,33554560);assert.equal(r.entities[0].style.lineTypeScale,2.5);assert.equal(doc.source.acadVersion,'AC1015');assert.deepEqual(r.entities[0].geometry,e.geometry);
});

import {createGuideAnnotation} from '../geometry/engineering-guide-annotation.js';
test('R03 actual guide style and six drafting annotation families preserve exact exchange and source identity',async()=>{
 const e=createRouteEngine();try{const a=p(731000,30000),b=p(734000,34000),c=p(731000,36000),d=p(734000,30000),f=p(734000,36000);
 const create=(id,guideType,points,options={})=>e.executeAsync(createCommand(CommandTypes.GUIDE_CREATE,{id,guideType,points,options}));
 await create('g1','LINE',[a,b]);await create('g2','LINE',[c,f]);const edit=(id,transform)=>e.executeAsync(createCommand(CommandTypes.GUIDE_TRANSFORM,{id,transform}));
 const style={guideColor:0x13579b,guideLineType:'R03_DASHED',guideLineTypeScale:2.5,guideLineWeight:35};await edit('g1',{kind:'style',style});await edit('g2',{kind:'matchprop',otherId:'g1'});
 const specs=[['DIM_LINEAR',[a,b,c],{height:100}],['DIM_ALIGNED',[a,b,c],{height:100}],['DIM_RADIUS',[a,d],{height:100}],['MTEXT',[a],{height:100,text:'Source note'}],['LEADER',[a,b,c],{height:100,text:'Leader text'}],['HATCH',[a,d,f,c],{}]];
 for(const [k,points,options] of specs)await create(k,k,points,options);
 const m=e.getState().model,by=id=>m.guides.find(g=>g.id===id);near(by('DIM_LINEAR').annotation.value,3000);near(by('DIM_ALIGNED').annotation.value,5000);near(by('DIM_RADIUS').annotation.value,3000);near(by('HATCH').annotation.value,18000000);
 assert.equal(by('MTEXT').annotation.text,'Source note');assert.equal(by('LEADER').annotation.segments.length,2);assert.deepEqual(by('g1').attributes,by('g2').attributes);assert.equal(m.routes.length,0);assert.equal(m.components.length,0);
 assert.throws(()=>createGuideAnnotation('HATCH',[a,f,d,c]));assert.throws(()=>createGuideAnnotation('DIM_RADIUS',[a,a],{height:100}));
 const graph=buildEngineeringExportGraph({model:m}),round=hydrateEditableUxml(uxmlToCeg(cegToUxmlXml(graph),{skipCatalogueEnrichment:true}),'R03 annotation').project.model;
 assert.equal(round.guides.length,8);for(const g of m.guides){const got=round.guides.find(x=>x.id===g.id);assert.deepEqual(got.annotation,g.annotation);if(g.id==='g1'||g.id==='g2')for(const k of Object.keys(style))assert.equal(got.attributes[k],style[k]);}
 const warnings=[],doc=createCadDocumentSession().loadDxf(cegToDxf(graph,{warnings}),'annotations.dxf').document;assert.ok(doc.entities.some(x=>x.type==='HATCH'));assert.ok(doc.entities.some(x=>x.type==='MTEXT'));const styled=doc.entities.filter(x=>x.type==='LINE'&&x.style?.trueColor===style.guideColor);assert.equal(styled.length,2);for(const x of styled){assert.equal(x.style.lineType,'R03_DASHED');near(x.style.lineTypeScale,2.5);assert.equal(x.style.lineWeight,35);}assert.ok(warnings.some(x=>x.includes('Non-associative')));
 assert.ok(await e.undoAsync());assert.equal(e.getState().model.guides.length,7);assert.ok(await e.redoAsync());assert.deepEqual(e.getState().model,m);
 }finally{e.dispose();}
});

import {nativeCoordinateCreate,nativeCoordinateModify} from '../js/ui/cad/native-coordinate-commands.js';
import {forwardDxfOptions} from '../js/ui/cad/native-dxf-version-editor.js';
test('R03 native coordinate authority creates exact 8 families and reopens, with explicit version options',()=>{
 const s=createCadDocumentSession(),{document:doc}=s.createBlankDocument('coordinate.dxf',{acadVersion:'AC1024'}),a=p(731000,30000),b=p(734000,34000),c=p(731000,36000),d=p(734000,30000);
 for(const [kind,points,options] of [['LINE',[a,b],{}],['POLYLINE',[a,b,c],{}],['SPLINE',[a,b,c],{}],['RECTANGLE',[a,b],{}],['POLYGON',[a,d],{sides:5}],['ELLIPSE',[a,d,c],{}],['CIRCLE',[a,d],{}],['ARC',[a,d,c],{}]])s.executeCommand(nativeCoordinateCreate(kind,points,options,'0'));
 const types=doc.entities.map(e=>e.type);assert.equal(types.length,8);assert.equal(types.filter(t=>t==='POLYLINE').length,3);const round=DxfDocumentParser.parse(DxfDocumentWriter.writeBytes(doc),{fileName:'native-coordinate.dxf'});assert.deepEqual(round.entities.map(e=>e.type),types);
 const line=doc.entities[0],before=structuredClone(line.geometry);s.executeCommand(nativeCoordinateModify('SCALE',[line.id],{point:a,factor:2},doc));const scaled=doc.getEntity(line.id);near(Math.hypot(scaled.geometry.end.x-scaled.geometry.start.x,scaled.geometry.end.y-scaled.geometry.start.y),10000);
 s.undo();assert.deepEqual(doc.getEntity(line.id).geometry,before);s.redo();assert.equal(doc.source.acadVersion,'AC1024');assert.deepEqual(forwardDxfOptions('AC1024').map(x=>x[0]),['AC1024','AC1027','AC1032']);
});

test('R03 committed 3D POLYLINE compound identities survive save, undo and redo',()=>{
 const s=createCadDocumentSession(),{document:doc}=s.createBlankDocument('compound.dxf',{acadVersion:'AC1024'}),a=p(731000,30000,300),b=p(734000,34000,600),c=p(731000,36000,900);
 const command=nativeCoordinateCreate('POLYLINE',[a,b,c],{},'0');s.executeCommand(command);const e=doc.entities[0],children=e.attributes.subEntities,handles=[e.handle,...children.map(x=>x.handle),e.source.seqendHandle];
 assert.equal(handles.length,5);assert.equal(new Set(handles).size,5);assert.ok(handles.every(h=>doc.handles.has(h)));
 assert.deepEqual(e.geometry.vertices.map(v=>v.handle),children.map(v=>v.handle));assert.ok(children.every(v=>v.ownerHandle===e.handle));assert.deepEqual(e.geometry.vertices.map(({x,y,z})=>({x,y,z})),[a,b,c]);
 const bytes=DxfDocumentWriter.writeBytes(doc),parsed=DxfDocumentParser.parse(bytes,{fileName:'compound-reopen.dxf'}),out=parsed.entities[0];assert.deepEqual(out.geometry.vertices.map(v=>v.handle),children.map(v=>v.handle));assert.deepEqual(out.geometry.vertices.map(({x,y,z})=>({x,y,z})),[a,b,c]);assert.equal(out.type,'POLYLINE');assert.equal(out.handle,e.handle);
 s.undo();assert.equal(doc.entities.length,0);s.redo();assert.deepEqual([doc.entities[0].handle,...doc.entities[0].attributes.subEntities.map(x=>x.handle),doc.entities[0].source.seqendHandle],handles);assert.deepEqual(DxfDocumentWriter.writeBytes(doc),bytes);
});
