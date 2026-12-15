import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {serializeEngineeringUxml} from '../formats/engineering/export-uxml.js';
import {nativeDimensions} from '../formats/uxml/native-dimension-publication.js';
import {fromUxmlXml,toCanonicalGeometry} from '../vendor/pipe-component-data/src/index.js';
import {reconcileCompactPhysical} from './compact20-physical-reconciliation.mjs';
import {applyCataloguePipeRow,applyCataloguePipeRowToLine} from '../core/engineering/catalogue-authoring.js';
const dir=process.env.PR41_BENCHMARK;if(!dir)throw Error('Supply immutable PR41 benchmark directory');
const read=(name,sha)=>{const b=readFileSync(join(dir,name));assert.equal(createHash('sha256').update(b).digest('hex'),sha);return b.toString('utf8');};
const project=JSON.parse(read('R22-final.eng25d','f3519a0a8b439624ecfbbea7464d8c1d2a3b0d3d473bf4b60ccfa1228615d01a'));
const old=fromUxmlXml(read('R22-final.uxml','dc9e77769519cad8ebb2663f3185e4c9448b0d8d3255f5c16b95d3532992b7ea'));
const receipt=JSON.parse(read('R22-staged20-receipt.json','02b558de0ff3a66637ce251e3d203e6be15a39ab7640f6d556ba3a11922f982a'));
const publish=()=>fromUxmlXml(serializeEngineeringUxml({model:project.model}).text),fresh=publish();
const records=g=>Object.fromEntries(['Components','Anchors','Ports','Segments','Supports'].map(k=>[k,g[k.toLowerCase()]]));
const reconcile=(g=fresh)=>reconcileCompactPhysical(records(g),records(old),receipt);
const pipe=old.components.find(c=>c.type==='PIPE'),g=pipe.derived.engineeringGeometry,a=pipe.rawAttributes;
const near=(v,e)=>assert.ok(Math.abs(v-e)<1e-6,`${v} != ${e}`);
test('CF1 pinned native identities, topology and all independently sourced dimensions',()=>{const r=reconcile();assert.equal(r.dimensionChecks,98);assert.equal(r.unknownSupportMass,2);assert.deepEqual(r.counts,{Components:20,Anchors:42,Ports:39,Segments:20,Supports:2});});
test('CF2 actual native reader accounts for every pipe rate and fitting mass once',()=>{const r=reconcile(),c=toCanonicalGeometry(fresh,{fluidDensityKgM3:0});near(c.totals.mass_kg,r.knownDryMassKg);near(c.segments.reduce((s,x)=>s+x.metalMass_kg,0),r.pipeMassKg);near(c.segments.reduce((s,x)=>s+x.componentWeight_kg,0),r.fittingMassKg);assert.equal(c.segments.filter(x=>x.componentType==='PIPE').length,9);});
test('CF3 edited wall or mismatched catalogue provenance cannot reuse old linear mass',()=>{const prev=nativeDimensions('PIPE',g,a);assert.ok(prev.weightKgPerM>0);for(const [geom,attrs] of [[{...g,wallThicknessMm:g.wallThicknessMm+1},a],[g,{...a,'CATALOGUE-REVISION':'different'}],[g,{...a,catalogueWeightKgPerM:99}],[g,{...a,SCHEDULE:'different'}]])assert.equal(nativeDimensions('PIPE',geom,attrs,prev).weightKgPerM,undefined);});
test('CF4 physical gasket and flange bore are not the host pipe ID',()=>{const gasket=fresh.components.find(x=>x.type==='GASKET'),flange=fresh.components.find(x=>x.type==='FLANGE');assert.equal(gasket.derived.dimensions.boreMm,receipt.catalogue.G.gasketBoreMm);assert.equal(gasket.derived.dimensions.odMm,receipt.catalogue.G.gasketOdMm);assert.equal(gasket.derived.dimensions.wallMm,undefined);assert.equal(flange.derived.dimensions.boreMm,receipt.catalogue.F1.flangeBoreMm);});
test('CF5 explicit material density takes precedence without double counting catalogue mass',()=>{const d=nativeDimensions('PIPE',g,{...a,'MATERIAL-DENSITY-KG-M3':7850},{weightKg:100,weightKgPerM:200});assert.equal(d.materialDensityKgM3,7850);assert.equal(d.weightKgPerM,undefined);assert.equal(d.weightKg,undefined);});
test('GF1 benchmark detects altered source topology, mass and unrecognized dimension fields',()=>{for(const mutate of [x=>x.anchors[0].point.x+=1,x=>x.components.find(c=>c.type==='PIPE').derived.dimensions.weightKgPerM+=1,x=>x.components.find(c=>c.type==='PIPE').derived.dimensions.unproved=3]){const bad=structuredClone(fresh);mutate(bad);assert.throws(()=>reconcile(bad));}assert.deepEqual(records(publish()),records(fresh));});
test('GF2 actual pinned catalogue row applies to a single span and only same-size line spans',()=>{const row=receipt.catalogue.P,source=project.model.routes.find(r=>r.segments.filter(s=>s.kind==='PIPE'&&(s.properties?.size??r.spec.size)===row.size).length>=2),route={...source,segments:source.segments.map(s=>s.kind==='PIPE'&&(s.properties?.size??source.spec.size)===row.size?{...s,properties:{...s.properties,custom:Object.fromEntries(Object.entries(s.properties?.custom||{}).filter(([k])=>k!=='CATALOGUE-RECORD-ID'))}}:s)},eligible=route.segments.filter(s=>s.kind==='PIPE'&&(s.properties?.size??route.spec.size)===row.size);assert.ok(eligible.length>=2);const before=structuredClone(route),one=applyCataloguePipeRow(route,eligible[0].id,row).route;assert.equal(one.segments.find(s=>s.id===eligible[0].id).properties.custom['CATALOGUE-RECORD-ID'],row.id);assert.deepEqual(one.segments.filter(s=>s.id!==eligible[0].id),before.segments.filter(s=>s.id!==eligible[0].id));const all=applyCataloguePipeRowToLine(one,row);assert.equal(all.count,eligible.length-1);assert.deepEqual(all.route.nodes,before.nodes);assert.deepEqual(all.route.segments.filter(s=>!eligible.some(x=>x.id===s.id)),before.segments.filter(s=>!eligible.some(x=>x.id===s.id)));assert.deepEqual(route,before);});
// Additional authority transitions on the actual pinned pipe record.
test('R03-CF1 invalidated catalogue identity cannot retain historical rate or total mass',()=>{
 const prior={...nativeDimensions('PIPE',g,a),weightKg:88,materialDensityKgM3:7777};
 const live={SIZE:a.SIZE,SCHEDULE:a.SCHEDULE,'ENGINEERING-ORIGINAL-CATALOGUE-ID':a['CATALOGUE-RECORD-ID']};
 const d=nativeDimensions('PIPE',g,live,prior);for(const k of ['weightKgPerM','weightKg','materialDensityKgM3'])assert.equal(d[k],undefined);assert.equal(d.boreMm,prior.boreMm);
});
test('R03-CF2 explicit invalid density cannot revive a previous material selection',()=>{
 const previous={odMm:g.odMm,wallMm:g.wallThicknessMm,wallThicknessMm:g.wallThicknessMm,materialDensityKgM3:7850};
 for(const value of [null,'',0,-1])assert.equal(nativeDimensions('PIPE',g,{'MATERIAL-DENSITY-KG-M3':value},previous).materialDensityKgM3,undefined);
});
test('R03-CF3 a different live catalogue identity with missing rate does not inherit old mass',()=>{
 const prior={...nativeDimensions('PIPE',g,a),weightKg:88};const live=Object.fromEntries(Object.entries(a).filter(([key])=>key!=='catalogueWeightKgPerM'));
 const d=nativeDimensions('PIPE',g,live,prior);assert.equal(d.weightKgPerM,undefined);assert.equal(d.weightKg,undefined);
});
test('R03-GF1 untouched historical pipe without current catalogue selection remains readable',()=>{
 const prior={odMm:g.odMm,wallMm:g.wallThicknessMm,wallThicknessMm:g.wallThicknessMm,boreMm:Math.round((g.odMm-2*g.wallThicknessMm)*1000)/1000,weightKgPerM:8.63};
 assert.deepEqual(nativeDimensions('PIPE',{}, {},prior),prior);
});
