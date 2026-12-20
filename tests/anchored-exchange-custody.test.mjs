import assert from 'node:assert/strict';
import fs from 'node:fs';
import {readNativeXmlText,nativeXmlBlob} from '../formats/uxml/native-xml-stream.js';
import {publishNativeGeometryDocument} from '../formats/uxml/native-geometry-document.js';
import {uxmlToCeg} from '../formats/uxml/ceg-uxml-bridge.js';
import {hydrateEditableUxml} from '../formats/uxml/editable-uxml-import.js';
import {buildEngineeringExportGraph} from '../formats/engineering/export-graph.js';
import {cegToUxmlXmlWithWarnings} from '../formats/uxml/ceg-uxml-writer.js';
import {normalizeRuntimeSettings} from '../core/engineering/runtime-settings.js';
import {uxmlSourceChanges,restoreUxmlSource} from '../core/engineering/uxml-recovery-records.js';
const fixture=readNativeXmlText(fs.readFileSync(new URL('./fixtures/geometry-native/editor-l-elbow-sp01.uxml',import.meta.url),'utf8'));
const settings=normalizeRuntimeSettings({exportUxmlResolvedGeometry:1,exportUxmlRecoverRouteTangents:1,exportDxfPipeRadialSegments:48,bendRadialSegments:48,bendLongitudinalSegments:48});
const document=publishNativeGeometryDocument(fixture,settings);
const xml=await nativeXmlBlob(document).text(),model=hydrateEditableUxml(uxmlToCeg(xml,{skipCatalogueEnrichment:true})).project.model;
const exportGraph=m=>buildEngineeringExportGraph({model:m}),output=readNativeXmlText(cegToUxmlXmlWithWarnings(exportGraph(model),settings).text);
const source=document.components.filter(c=>c.derived.geometryExchange.bodies.length);
assert.ok(source.length>=3);
for(const c of source){
 const current=output.components.find(x=>x.id===c.id);
 assert.deepEqual(current.derived.geometryExchange.bodies,c.derived.geometryExchange.bodies);
 for(const id of c.anchorIds)assert.deepEqual(output.anchors.find(a=>a.id===id).point,document.anchors.find(a=>a.id===id).point);
}
const [liveId,id]=model.uxmlSource.projectionIds.find(([l,s])=>l.startsWith('route:')&&source.some(c=>c.id===s));
const mutate=fn=>{const m=structuredClone(model),r=m.routes.find(r=>'route:'+r.id+':seg:source'===liveId);fn(r,m);return m;};
const prove=m=>{const c=exportGraph(m).components[id];assert.ok(c.derived.geometryExchangeHistorical);assert.equal(c.derived.geometryExchange,undefined);return c;};
prove(mutate(r=>r.nodes[0].x+=50));
prove(mutate(r=>r.spec.odMm=999));
prove(mutate(r=>r.spec.wallThicknessMm=1.234));
prove(mutate((r,m)=>{m.uxmlSource.exchangeProjections=[];}));
const descriptive=mutate(r=>{r.segments[0].properties.custom.DESCRIPTION='review label only';});
assert.deepEqual(exportGraph(descriptive).components[id].derived.geometryExchange.bodies,exportGraph(model).components[id].derived.geometryExchange.bodies);
const restored=structuredClone(model);restored.uxmlSource=restoreUxmlSource(uxmlSourceChanges(null,model.uxmlSource));
assert.deepEqual(restored.uxmlSource.exchangeProjections,model.uxmlSource.exchangeProjections);
assert.deepEqual(exportGraph(restored).components[id].derived.geometryExchange.bodies,exportGraph(model).components[id].derived.geometryExchange.bodies);
// Changed geometry is kept historical; the independently edited neighbor does
// not seize body ownership of unaffected occurrences.
const moved=mutate(r=>r.nodes[0].y+=30),g=exportGraph(moved);
const unaffected=source.filter(c=>c.id!==id);
assert.ok(unaffected.some(c=>JSON.stringify(g.components[c.id]?.derived.geometryExchange?.bodies)===JSON.stringify(c.derived.geometryExchange.bodies)));
for(const value of [2,.5,.05]){
 const p=publishNativeGeometryDocument(fixture,normalizeRuntimeSettings({...settings,exportUxmlFacetToleranceUm:value*1000,exportDxfPipeRadialSegments:128,bendRadialSegments:128,bendLongitudinalSegments:256}));
 assert.equal(p.components.filter(c=>c.derived.geometryExchange.bodies.length).length,source.length);
 for(const c of p.components)for(const b of c.derived.geometryExchange.bodies){const f=b.asset.resolution.facetPrecision;if(f?.achievedMm>value)assert.match(c.derived.geometryExchange.warning,/budget not met/);}
}
console.log(JSON.stringify({result:'PASS',sourceBodies:source.length,critical:5,general:2,actualToleranceLevels:3}));
