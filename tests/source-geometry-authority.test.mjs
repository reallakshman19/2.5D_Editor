import assert from 'node:assert/strict';
import fs from 'node:fs';
import {readNativeXmlText,nativeXmlBlob} from '../formats/uxml/native-xml-stream.js';
import {attachSourceGeometry} from '../formats/uxml/source-geometry-authority.js';
import {publishNativeGeometryDocument} from '../formats/uxml/native-geometry-document.js';
import {normalizeRuntimeSettings} from '../core/engineering/runtime-settings.js';
import {IDENTITY_BASIS as basis} from '../vendor/geometry-contract/geometry-contract.mjs';
const read=n=>readNativeXmlText(fs.readFileSync(new URL('./fixtures/geometry-native/'+n+'.uxml',import.meta.url),'utf8'));
const policy=normalizeRuntimeSettings({exportUxmlResolvedGeometry:1,exportUxmlRecoverRouteTangents:1});
const config={toleranceMm:.0001,maxWork:2000000,tessellation:{radialSegments:48,longitudinalSegments:48}};
const body={id:'explicit-dimension-trial',role:'physical',kind:'box',parameters:{lengths:[23,31,47]},transform:{originMm:[0,0,0],basis}};
const rows=[];
for(const name of ['glb-pcf-route-z','glb-pcf-pcf-scene','lfea-bm1-drawing']){
 const source=read(name),original=JSON.stringify(source),before=publishNativeGeometryDocument(source,policy);
 for(const c of before.components.filter(c=>!c.derived.geometryExchange.bodies.length&&c.anchorIds.length).slice(0,2)){
  const anchor=source.anchors.find(a=>a.id===c.anchorIds[0]),originMm=[anchor.point.x,anchor.point.y,anchor.point.z],input={id:c.id,anchorId:anchor.id,originMm,bodies:[body],evidence:'TEST ONLY: explicitly authored dimensions; not source recovery'};
  const add=(d=source,a=input)=>attachSourceGeometry(d,a,config,policy),attached=add(),output=publishNativeGeometryDocument(attached,policy);
  const after=output.components.find(x=>x.id===c.id);assert.equal(after.derived.geometryExchange.bodies.length,1);assert.equal(after.derived.geometryAssembly.authority.evidence,input.evidence);
  assert.deepEqual(output.anchors,source.anchors);assert.deepEqual(output.ports,source.ports);assert.deepEqual(output.segments,source.segments);assert.deepEqual(after.rawAttributes,c.rawAttributes);
  const round=readNativeXmlText(await nativeXmlBlob(output).text());assert.equal(publishNativeGeometryDocument(round,policy).components.find(x=>x.id===c.id).derived.geometryExchange.bodies.length,1);
  assert.throws(()=>add(source,{...input,anchorId:'wrong'}),/contradicts/);
  assert.throws(()=>add(source,{...input,originMm:[originMm[0]+1,...originMm.slice(1)]}),/contradicts/);
  assert.throws(()=>add(source,{...input,evidence:''}),/evidence/);
  assert.throws(()=>add(attached),/Existing authored/);
  const stale=structuredClone(attached);stale.anchors=stale.anchors.map(a=>a.id===anchor.id?{...a,point:{...a.point,x:a.point.x+1}}:a);assert.equal(publishNativeGeometryDocument(stale,policy).components.find(x=>x.id===c.id).derived.geometryExchange.bodies.length,0);
  assert.equal(JSON.stringify(source),original);rows.push({name,id:c.id,anchor:anchor.id,explicitTrial:true,critical:5,general:2});
  if(rows.length===5)break;
 }
 if(rows.length===5)break;
}
assert.equal(rows.length,5);const resolved=read('editor-l-elbow-sp01'),c=resolved.components[0],a=resolved.anchors.find(a=>a.id===c.anchorIds[0]);assert.throws(()=>attachSourceGeometry(resolved,{id:c.id,anchorId:a.id,originMm:[a.point.x,a.point.y,a.point.z],evidence:'test',bodies:[body]},config,policy),/already resolved/);
console.log(JSON.stringify({result:'PASS',rows,sourceRecoveryClaims:0}));
