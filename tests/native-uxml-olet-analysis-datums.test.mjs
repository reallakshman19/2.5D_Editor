import test from 'node:test';
import assert from 'node:assert/strict';
import {hostedGraph} from './p8-native-topology-fixture.mjs';
import {cegToUxmlXml} from '../formats/uxml/ceg-uxml-writer.js';
import {readNativeXmlText,nativeXmlChunks} from '../formats/uxml/native-xml-stream.js';
import {uxmlToCeg} from '../formats/uxml/ceg-uxml-bridge.js';
import {hydrateEditableUxml} from '../formats/uxml/editable-uxml-import.js';
import {serializeEngineeringUxml} from '../formats/engineering/export-uxml.js';
const read=xml=>uxmlToCeg(xml,{skipCatalogueEnrichment:true});
const wire=g=>readNativeXmlText(cegToUxmlXml(g));
const owned=(a,role)=>a.anchors.filter(x=>x.componentId==='O'&&(!role||x.role===role));
const analysis=a=>owned(a).filter(x=>['CP','BP'].includes(x.role));
const xml=a=>[...nativeXmlChunks(a)].join('');
const host=a=>a.components.find(c=>c.id==='O').derived.engineeringOutletHost;

test('verified outlet publishes host-axis CP and face BP without adding physical ports, spans or links',()=>{
 const g=hostedGraph({coincident:true}),before=structuredClone(g),a=wire(g),h=host(a);
 assert.equal(h.hostComponentId,'H');
 const root=owned(a,'EP1')[0],face=owned(a,'EP2')[0];
 assert.deepEqual(owned(a,'CP')[0].point,{x:500,y:0,z:0});
 assert.deepEqual(owned(a,'BP')[0].point,face.point);
 assert.notDeepEqual(owned(a,'CP')[0].point,root.point);
 assert.equal(a.ports.filter(p=>p.componentId==='O').length,2);
 assert.equal(a.segments.filter(s=>s.componentId==='O').length,1);
 for(const datum of analysis(a)){
  assert.ok(!a.ports.some(p=>p.anchorId===datum.id));
  assert.ok(!a.segments.some(s=>[s.startAnchorId,s.endAnchorId].includes(datum.id)));
 }
 assert.deepEqual(g,before);
});

test('unresolved host and uncorroborated joint emit no invented CP or BP',()=>{
 for(const id of ['H','O']){
  const g=hostedGraph();delete g.components[id].derived.engineeringGeometry.equipmentJoint;
  const a=wire(g);assert.equal(host(a),undefined);assert.equal(analysis(a).length,0);
  assert.equal(owned(a,'EP2').length,1);
 }
});

test('editor return does not create duplicate anchors; source labels survive without owning geometry',()=>{
 const g=hostedGraph();g.components.O.attributes.SOURCE='route-engine-inline';
 const first=wire(g);assert.equal(analysis(first).length,2);
 const reopened=read(xml(first));assert.equal(reopened.ceg.components.O.anchorIds.length,2);
 assert.equal(reopened.ceg.components.O.attributes.SOURCE,'route-engine-inline');
 const out=readNativeXmlText(cegToUxmlXml(reopened.ceg));
 assert.equal(analysis(out).length,2);
 assert.deepEqual(analysis(out).map(a=>[a.role,a.point]),analysis(first).map(a=>[a.role,a.point]));
 assert.equal(out.components.find(c=>c.id==='O').derived.engineeringAttributes.SOURCE,'route-engine-inline');
 assert.equal(out.ports.filter(x=>x.componentId==='O').length,2);
 const sourceOnly=readNativeXmlText(serializeEngineeringUxml({model:hydrateEditableUxml(reopened,'olet.uxml').project.model}).text);
 assert.equal(sourceOnly.components.find(c=>c.id==='O').derived.engineeringAttributes.SOURCE,'route-engine-inline');
 // The unedited exchange retains source-only witnesses exactly, but this
 // CEG-only fixture lacks native route attachment authority in the live editor.
 assert.deepEqual(analysis(sourceOnly),analysis(first));
 assert.equal(host(sourceOnly),undefined);
 for(const datum of analysis(sourceOnly)){
  assert.ok(!sourceOnly.ports.some(p=>p.anchorId===datum.id));
  assert.ok(!sourceOnly.segments.some(s=>[s.startAnchorId,s.endAnchorId,s.supportAnchorId].includes(datum.id)));
 }
});

test('foreign or inconsistent source CP is not silently stripped',()=>{
 for(const change of [a=>{a.sourceField='EXTERNAL';},a=>{a.point.x+=2;}]){
  const raw=wire(hostedGraph());const cp=owned(raw,'CP')[0];change(cp);
  const g=read(xml(raw)).ceg;assert.ok(g.anchors[cp.id]);assert.equal(g.components.O.anchorIds.length,4);
 }
});
