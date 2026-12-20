import fs from 'node:fs';
import assert from 'node:assert/strict';
import {readNativeXmlText,nativeXmlBlob} from '../formats/uxml/native-xml-stream.js';
import {publishNativeGeometryDocument} from '../formats/uxml/native-geometry-document.js';
import {prepareSourceSection,attachSourceSection} from '../formats/uxml/source-anchored-section.js';
import {amendSourceGeometry} from '../formats/uxml/source-geometry-amendment.js';
import {nativeGeometryConflicts} from '../formats/uxml/native-source-conflicts.js';
import {normalizeRuntimeSettings} from '../core/engineering/runtime-settings.js';
const load=n=>readNativeXmlText(fs.readFileSync(new URL('./fixtures/geometry-native/'+n+'.uxml',import.meta.url),'utf8'));
const policy=normalizeRuntimeSettings({exportUxmlResolvedGeometry:1,exportUxmlRecoverRouteTangents:1});
const config={tessellation:{radialSegments:48,longitudinalSegments:48},toleranceMm:.0001,maxWork:2000000};
const d=load('glb-pcf-route-z'),initial=JSON.stringify(d),pub=publishNativeGeometryDocument(d,policy);
const c=d.components.find(x=>x.type==='PIPE'&&x.anchorIds.length===2);
assert.equal(pub.components.find(x=>x.id===c.id).derived.geometryExchange.recovery.classification,'missing-source-information');
const anchors=d.anchors.filter(a=>a.componentId===c.id),delta=['x','y','z'].map(k=>anchors[1].point[k]-anchors[0].point[k]),length=Math.hypot(...delta);
const input={id:c.id,startAnchorId:anchors[0].id,endAnchorId:anchors[1].id,radialReference:Math.abs(delta[2])/length<.9?[0,0,1]:[1,0,0],profile:{kind:'polygon',outer:[[-10,-10],[10,-10],[10,10],[-10,10]],holes:[[[-3,-3],[-3,3],[3,3],[3,-3]]]},bodyId:'authored',role:'physical',evidence:'explicit authored acceptance cross-section; not original source dimensions'};
const s=prepareSourceSection(d,input,config);assert.equal(s.witness.lengthMm,length);assert.ok(s.preview.indices.length>0);
const attached=attachSourceSection(d,input,config,policy),published=publishNativeGeometryDocument(attached,policy),round=readNativeXmlText(await nativeXmlBlob(published).text());
assert.deepEqual(round.anchors,d.anchors);assert.deepEqual(round.ports,d.ports);assert.equal(round.components.find(x=>x.id===c.id).derived.geometryExchange.bodies.length,1);
assert.equal(JSON.stringify(d),initial);
for(const patch of [{endAnchorId:'foreign'},{endAnchorId:input.startAnchorId},{radialReference:[0,0,0]},{bodyId:''},{evidence:''},{profile:{kind:'annulus',outerRadiusMm:3,innerRadiusMm:4}},{profile:{...input.profile,holes:[[[0,0],[30,0],[30,30],[0,30]]]}}])assert.throws(()=>attachSourceSection(d,{...input,...patch},config,policy));
assert.throws(()=>amendSourceGeometry(d,{id:c.id,kind:'documented',locator:'',changes:{odMm:50}},policy));
const sp=load('editor-l-elbow-sp01'),p=sp.components.find(x=>x.type==='PIPE'),g=p.derived.engineeringGeometry;
const control=structuredClone(p);control.rawAttributes.odMm=String(g.odMm/1000)+' m';assert.equal(nativeGeometryConflicts(control).filter(x=>x.field==='odMm').length,0);
const bad=structuredClone(sp);bad.components.find(x=>x.id===p.id).rawAttributes.odMm='1 mm';
const conflict=publishNativeGeometryDocument(bad,policy).components.find(x=>x.id===p.id).derived.geometrySourceConflicts.find(x=>x.field==='odMm');assert.equal(conflict.rawValue,'1 mm');assert.equal(conflict.typedValue,g.odMm);
console.log('Actual tracked route Z source section, seven invalid authoring falsifiers, retained topology and SP01 duplicate authority passed.');
// Independent IR falsifiers: source dimensions aliases and connectivity are
// clearly unverified but usable typed geometry and original native data remain.
for(const [field,value] of [['odMm',300],['wallMm',6]]){
 const d=structuredClone(sp),c=d.components.find(x=>x.id===p.id);c.derived.dimensions[field]=value;const result=publishNativeGeometryDocument(d,policy),edited=result.components.find(x=>x.id===p.id);
 assert.equal(edited.derived.geometryExchange.sourceAuthority,'contradictory-source-typed-geometry-unverified');
 assert.ok(edited.derived.geometrySourceConflicts.some(r=>r.rawField==='derived.dimensions.'+field));assert.equal(edited.derived.geometryExchange.bodies.length,1);
}
const badPort=structuredClone(sp);badPort.ports[0].connectsTo='unknown';const retained=publishNativeGeometryDocument(badPort,policy);
assert.deepEqual(retained.ports,badPort.ports);assert.ok(retained.geometryPublicationWarnings.some(x=>x.includes('missing or ambiguous connected port target')));
