import fs from 'node:fs';
import assert from 'node:assert/strict';
import {projectRouteGeometry} from '../formats/uxml/route-geometry-projection.js';
import {publishResolvedGeometry} from '../formats/uxml/resolved-geometry-publication.js';
import {normalizeRuntimeSettings} from '../core/engineering/runtime-settings.js';
const fixture=JSON.parse(fs.readFileSync(new URL('./fixtures/geometry-wt01-tangent-extract.json',import.meta.url))),original=JSON.stringify(fixture);
const policy=normalizeRuntimeSettings({exportUxmlResolvedGeometry:1,exportUxmlRecoverRouteTangents:1}),elbow=Object.values(fixture.components).find(c=>c.type==='ELBOW'),pipes=Object.values(fixture.components).filter(c=>c.type==='PIPE');
const good=projectRouteGeometry(fixture,policy);
assert.equal(good.projections.size,3);
assert.equal(good.projections.get(elbow.id).geometry.odMm,219.1);
assert.ok(Math.abs(good.projections.get(elbow.id).geometry.wallThicknessMm-8.18)<1e-9);
assert.equal(good.projections.get(elbow.id).source.length,2);
for(const p of [elbow,...pipes])assert.equal(publishResolvedGeometry(p,fixture,policy,good).bodies.length,1);
const g=good.projections.get(elbow.id).geometry;
assert.ok(pipes.every(p=>['ep1','ep2'].some(k=>[g.ep1,g.ep2].some(q=>JSON.stringify(q)===JSON.stringify(good.projections.get(p.id).geometry[k])))));
const no=(change)=>{const f=structuredClone(fixture);change(f);const r=projectRouteGeometry(f,policy);assert.equal(r.projections.size,0);assert.ok(r.issues.has(elbow.id));};
// Five falsifiers: incorrect route identity, inconsistent end OD, duplicate owner,
// declared radius conflict, explicit unknown field; no half-trimming.
no(f=>f.components[elbow.id].attributes.PREV_SEGMENT_ID='not-source-segment');
no(f=>f.components[pipes[0].id].derived.engineeringGeometry={...f.components[pipes[0].id].derived.engineeringGeometry,odMm:199});
no(f=>{const p=structuredClone(f.components[pipes[0].id]);p.id='second-route-owner';f.components[p.id]=p;});
no(f=>f.components[elbow.id].attributes['BEND-RADIUS-MM']='251');
no(f=>f.components[elbow.id].derived.engineeringGeometry={odMm:null});
// General: original graph unchanged and explicit opt-in controls the projection.
assert.equal(JSON.stringify(fixture),original);assert.equal(projectRouteGeometry(fixture,{...policy,exportUxmlRecoverRouteTangents:0}).projections.size,0);
console.log(JSON.stringify({realSource:fixture.source.gitBlob,critical:5,general:2,trimmedLegs:2,recoveredElbow:1,result:'PASS'}));
