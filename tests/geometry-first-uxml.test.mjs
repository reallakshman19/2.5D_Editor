import assert from 'node:assert/strict';
import fs from 'node:fs';
import {toCeg} from '../vendor/pipe-component-data/src/index.js';
import {cegToUxmlXmlWithWarnings,cegToUxmlBlobWithWarnings} from '../formats/uxml/ceg-uxml-writer.js';
import {readNativeXmlText} from '../formats/uxml/native-xml-stream.js';
import {normalizeRuntimeSettings} from '../core/engineering/runtime-settings.js';
import {collectGeometry} from '../vendor/geometry-contract/geometry-contract.mjs';
// Original source pipe subset: 3DM samples/WT01_C2.uxml Git blob
// ee6303f33acabff7dc4329151de3c996a129801a. No dimensions fabricated.
const fixture=JSON.parse(fs.readFileSync(new URL('./fixtures/geometry-wt01-real-pipe.json',import.meta.url),'utf8')),ceg=toCeg(fixture);
for(const c of Object.values(ceg.components))c.attributes={...c.attributes,...c.derived.engineeringAttributes};
const src=JSON.stringify(ceg),policy=normalizeRuntimeSettings({exportUxmlResolvedGeometry:1,exportDxfPipeRadialSegments:96});
const result=cegToUxmlXmlWithWarnings(ceg,policy),parsed=readNativeXmlText(result.text),collected=collectGeometry(parsed);
assert.equal(collected.bodies.length,1);const {uid,body}=collected.bodies[0];
assert.equal(uid,fixture.components[0].id);assert.equal(body.asset.parameters.topology,'closed');
assert.equal(body.asset.parameters.indices.length/3,768);
const p=body.asset.parameters,positions=p.positionsMm,volume=p.indices.reduce((sum,v,i)=>{if(i%3)return sum;const [a,b,c]=p.indices.slice(i,i+3).map(j=>positions.slice(j*3,j*3+3));return sum+(a[0]*(b[1]*c[2]-b[2]*c[1])+a[1]*(b[2]*c[0]-b[0]*c[2])+a[2]*(b[0]*c[1]-b[1]*c[0]))/6;},0);
const od=219.1,id=202.74,length=750.8,expected=Math.PI/4*(od*od-id*id)*length;
assert.ok(Math.abs(Math.abs(volume)-expected)/expected<.001,'annular volume matches real field dimensions');
const blob=await cegToUxmlBlobWithWarnings(ceg,policy);const blobParsed=readNativeXmlText(await blob.blob.text());assert.deepEqual(blobParsed.components,parsed.components);assert.deepEqual(blobParsed.anchors,parsed.anchors);
assert.equal(JSON.stringify(ceg),src);
const legacy=readNativeXmlText(cegToUxmlXmlWithWarnings(ceg,{...policy,exportUxmlResolvedGeometry:0}).text);
assert.equal(collectGeometry(legacy).bodies.length,0);assert.deepEqual(parsed.anchors,legacy.anchors);
const lower=collectGeometry(readNativeXmlText(cegToUxmlXmlWithWarnings(ceg,{...policy,exportDxfPipeRadialSegments:24}).text));
assert.equal(lower.bodies[0].body.asset.parameters.indices.length/3,192);assert.notEqual(lower.bodies[0].body.geometryRef,body.geometryRef);
console.log(JSON.stringify({realSource:fixture.components[0].id,volumeMm3:Math.abs(volume),expectedVolumeMm3:expected,relativeError:Math.abs(Math.abs(volume)-expected)/expected,triangles:768,legacyParity:true,blobParity:true,result:'PASS'}));
