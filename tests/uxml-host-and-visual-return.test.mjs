import test from 'node:test';
import assert from 'node:assert/strict';
import {pcfComponentsToCeg} from '../formats/pcf/pcf-to-ceg.js';
import {hostedGraph,elbowGraph,pipe,p} from './p8-native-topology-fixture.mjs';
import {cegToUxmlXml} from '../formats/uxml/ceg-uxml-writer.js';
import {uxmlToCeg} from '../formats/uxml/ceg-uxml-bridge.js';
import {hydrateEditableUxml} from '../formats/uxml/editable-uxml-import.js';
import {readNativeXmlText} from '../formats/uxml/native-xml-stream.js';
import {serializeEngineeringUxml} from '../formats/engineering/export-uxml.js';
const load=text=>uxmlToCeg(text,{skipCatalogueEnrichment:true});
const model=text=>hydrateEditableUxml(load(text),'source.uxml').project.model;
const write=m=>serializeEngineeringUxml({model:m}).text;
const reread=text=>write(model(text));
function source(){
 const g=hostedGraph({coincident:true});
 Object.assign(g.components.H.attributes,{ROUTE_ID:'authored',SEGMENT_ID:'host1'});
 Object.assign(g.components.O.attributes,{ROUTE_ID:'authored','ENGINEERING-HOST-SEGMENT':'host1','ENGINEERING-HOST-STATION-FRACTION':.5,'ENGINEERING-ATTACHMENT':'{"segmentId":"host1","fraction":0.5}'});
 return cegToUxmlXml(g);
}
const role=(a,r)=>a.anchors.find(t=>t.componentId==='O'&&t.role===r);
const outlet=a=>a.components.find(c=>c.id==='O');
test('editable source survives two returns: station declaration follows regenerated host IDs without changing physical topology',()=>{
 let xml=source();
 for(let i=0;i<3;i++){
  const a=readNativeXmlText(xml), o=outlet(a),h=a.components.find(c=>c.id==='H');
  const oa=o.derived.engineeringAttributes,ha=h.derived.engineeringAttributes;
  assert.equal(oa.ROUTE_ID,ha.ROUTE_ID);
  assert.equal(oa['ENGINEERING-HOST-SEGMENT'],ha.SEGMENT_ID);
  assert.equal(oa['ENGINEERING-HOST-STATION-FRACTION'],.5);
  assert.equal(o.derived.engineeringOutletHost.hostComponentId,'H');
  assert.deepEqual(role(a,'CP').point,{x:500,y:0,z:0});
  assert.deepEqual(role(a,'BP').point,role(a,'EP2').point);
  assert.equal(a.ports.filter(p=>p.componentId==='O').length,2);
  assert.equal(a.segments.filter(p=>p.componentId==='O').length,1);
  assert.equal(load(xml).ceg.components.O.anchorIds.length,2);
  xml=reread(xml);
 }
});
test('a same-axis competing host is not substituted after the actual host is deleted or displaced',()=>{
 for(const change of ['delete','move']){
  const m=model(reread(source())), key=m.uxmlSource.projectionIds.find(([,v])=>v==='H')[0],r=m.routes.find(r=>'route:'+r.id+':seg:source'===key);
  assert.ok(r);
  if(change==='delete')m.routes=m.routes.filter(s=>s!==r);else for(const n of r.nodes)n.y+=15;
  const a=readNativeXmlText(write(m));
  assert.ok(!role(a,'CP')&&!role(a,'BP'));
  assert.equal(outlet(a).derived.engineeringOutletHostStatus,'UNRESOLVED');
  assert.equal(a.segments.filter(p=>p.componentId==='O').length,1);
 }
});
test('a stored visual-only marker survives loss of transient segment tags; a real bend still publishes its arc',()=>{
 const g=elbowGraph(true);
 g.components.E.attributes={SIZE:'NPS8'};
 g.components.E.derived={...g.components.E.derived,engineeringGeometryStatus:'VISUAL_CORNER_ONLY'};
 let xml=cegToUxmlXml(g);
 for(let i=0;i<3;i++){
  const a=readNativeXmlText(xml),e=a.components.find(c=>c.id==='E');
  assert.equal(e.derived.engineeringGeometryStatus,'VISUAL_CORNER_ONLY');
  assert.equal(e.derived.dimensions?.arcLengthMm,undefined);
  assert.equal(e.anchorIds.length,3);
  assert.ok(!a.ports.some(p=>p.componentId==='E')&&!a.segments.some(s=>s.componentId==='E'));
  xml=reread(xml);
 }
 const a=readNativeXmlText(cegToUxmlXml(elbowGraph(false)));
 assert.equal(a.ports.filter(p=>p.componentId==='E').length,2);
 assert.equal(a.segments.filter(s=>s.componentId==='E').length,1);
 assert.ok(Math.abs(a.components.find(c=>c.id==='E').derived.dimensions.arcLengthMm-Math.PI*150)<1e-6);
});


test('gasket envelope remains a typed annulus and never becomes a pipe section on return',()=>{
 const gasket={id:'G',type:'GASKET',geometry:{ep1:p(50),ep2:p(53.2),bore:200,gasketOdMm:279.4,gasketBoreMm:215.9,gasketThicknessMm:3.2},attributes:{SIZE:'200',WEIGHT:.434}};
 const graph=pcfComponentsToCeg([gasket,pipe('P',p(53.2),p(1000))],{graphOnly:true}).graph;
 let text=cegToUxmlXml(graph);
 for(let i=0;i<3;i++){
  const a=readNativeXmlText(text),g=a.components.find(c=>c.id==='G'),p=a.components.find(c=>c.id==='P');
  assert.equal(g.bore,200);
  assert.deepEqual(g.derived.engineeringGeometry,{gasketOdMm:279.4,gasketBoreMm:215.9,gasketThicknessMm:3.2});
  assert.equal(g.derived.dimensions.odMm,279.4);
  assert.equal(g.derived.dimensions.boreMm,215.9);
  assert.equal(p.derived.engineeringGeometry.odMm,219.1);
  assert.equal(p.derived.engineeringGeometry.wallThicknessMm,8.18);
  text=reread(text);
 }
});