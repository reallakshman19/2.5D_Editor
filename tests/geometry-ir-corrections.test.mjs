import assert from 'node:assert/strict';
import {recoverNativePipeDimensions} from '../formats/uxml/source-dimension-authority.js';
import {preserveExchange} from '../formats/uxml/imported-geometry-exchange.js';
import {makeBody,envelope,FRAME,IDENTITY_BASIS as basis} from '../vendor/geometry-contract/geometry-contract.mjs';
import {assemblyBody,authoredBodyInputs,ASSEMBLY_SCHEMA} from '../core/engineering/generic-assembly.js';
const units={coordinates:'MM',bore:'MM'},pipe=(raw,derived={})=>({id:'p',type:'PIPE',rawAttributes:raw,derived});
const raw={'OUTSIDE-DIAMETER':323.850006,'WALL-THICKNESS':9.525},p=pipe(raw);
assert.deepEqual(recoverNativePipeDimensions(p,units),[]);assert.deepEqual(p.derived.engineeringGeometry,{odMm:323.850006,wallThicknessMm:9.525});assert.deepEqual(p.rawAttributes,raw);
for(const [label,c,u] of [
 ['conflicting key',pipe({...raw,OUTSIDE_DIAMETER:301}),units],
 ['unknown units',pipe(raw),{coordinates:'X',bore:'MM'}],
 ['contradictory wall',pipe({'OUTSIDE-DIAMETER':20,'WALL-THICKNESS':15}),units],
 ['no invented bore',pipe({BORE:300}),units],
 ['current explicit null',pipe(raw,{engineeringGeometry:{odMm:null,wallThicknessMm:null}}),units],
 ['current editor envelope',pipe(raw,{engineeringAttributes:{},engineeringGeometry:{odMm:200}}),units],
]) {recoverNativePipeDimensions(c,u);assert.notEqual(c.derived.engineeringGeometry?.odMm,323.850006,label);}
const b=makeBody({id:'a',role:'physical',transform:{originMm:[11,22,33],basis},asset:{kind:'box',frame:FRAME,parameters:{lengths:[7,8,9]},resolution:{method:'external'}},provenance:'source measured'});
const valid=envelope([b]);assert.deepEqual(preserveExchange(valid),valid);
const bad={...b,id:'bad',geometryRef:'bad'},both=preserveExchange(envelope([b,bad]));assert.deepEqual(both.bodies,[b]);assert.deepEqual(both.rejectedBodies,[bad]);assert.match(both.warning,/hash/);
assert.deepEqual(preserveExchange(envelope([b,b])).bodies,[]);
const source=authoredBodyInputs({schema:ASSEMBLY_SCHEMA,frame:FRAME,bodies:[b]})[0],edited=assemblyBody({...source,transform:{originMm:[14,22,33],basis}},{tessellation:{radialSegments:48,longitudinalSegments:48}});
assert.equal(edited.geometryRef,b.geometryRef);assert.equal(edited.provenance,b.provenance);assert.deepEqual(edited.transform.originMm,[14,22,33]);
const changed=assemblyBody({...source,parameters:{lengths:[8,8,9]}},{tessellation:{radialSegments:48,longitudinalSegments:48}});assert.notEqual(changed.geometryRef,b.geometryRef);
console.log('PASS: source authority, invalid siblings, explicit nulls, and lossless transform-only editing');

// Real checked-in native models: the worker (without mirrored attributes)
// must preserve native topology records, not regenerate a catalogue graph.
import fs from 'node:fs';
import {uxmlToCeg} from '../formats/uxml/ceg-uxml-bridge.js';
import {hydrateEditableUxml} from '../formats/uxml/editable-uxml-import.js';
import {serializeEngineeringUxml} from '../formats/engineering/export-uxml.js';
import {buildEngineeringExportGraph} from '../formats/engineering/export-graph.js';
import {readNativeXmlText} from '../formats/uxml/native-xml-stream.js';
import {captureNativeTopology} from '../formats/uxml/native-topology-custody.js';
import {createRouteEngine} from '../editor/route-engine.js';
import {normalizeRuntimeSettings} from '../core/engineering/runtime-settings.js';
import {publishNativeGeometryDocument} from '../formats/uxml/native-geometry-document.js';
const nativePolicy=normalizeRuntimeSettings({exportUxmlResolvedGeometry:1,exportUxmlRecoverRouteTangents:1});
for(const name of ['editor-l-elbow-sp01','editor-olet-drain-sp02','editor-tee-branch-wt01','glb-pcf-pcf-scene','glb-pcf-route-z','lfea-bm1-drawing']){
 const native=fs.readFileSync(new URL('./fixtures/geometry-native/'+name+'.uxml',import.meta.url),'utf8'),parsed=uxmlToCeg(native),project=hydrateEditableUxml(parsed.graph||parsed,name).project,engine=createRouteEngine();
 engine.replaceProject(project);const model=engine.getState().model,source=captureNativeTopology(readNativeXmlText(native)),round=serializeEngineeringUxml({model,policy:nativePolicy});
 const restored=captureNativeTopology(readNativeXmlText(round.text));
 assert.deepEqual(restored,source,name+' native record parity');
 const edited=structuredClone(model),r=edited.routes.find(r=>r.nodes.length>=2);
 if(r){r.nodes[0].x+=25;assert.equal(buildEngineeringExportGraph({model:edited,mirrorEngineeringAttributes:false}).nativeTopologyCustody,undefined);}
 if(name==='lfea-bm1-drawing'){
  const direct=publishNativeGeometryDocument(readNativeXmlText(native),nativePolicy);
  assert.equal(direct.components.filter(c=>c.derived?.geometryExchange?.bodies?.length).length,13);
 }
}
