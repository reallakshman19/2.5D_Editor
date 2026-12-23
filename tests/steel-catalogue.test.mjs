import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {steelSections,steelSection,STEEL_CATALOGUE_VERSION} from '../data/catalogue/steel-catalogue.js';
import {steelOutline,outlineProperties} from '../core/engineering/steel-section-outline.js';
import {perforatedPolygonSection} from '../geometry/support-polygon-prism.js';
import {steelRow} from '../tools/sync-steel-catalogue.mjs';
import {STEEL_REVISION} from '../data/catalogue/steel-source-pin.js';
const text=p=>p.map(x=>x.join(',')).join(';');

test('the pinned catalogue holds every upstream section once and is unedited',()=>{
 const rows=steelSections(),count={};for(const r of rows)count[r.family]=(count[r.family]||0)+1;
 assert.deepEqual(count,{UC:12,UB:18,PFC:8,EA:10,SHS:18,RHS:11,CHS:19,HEA:1,UPN:1});
 const file=readFileSync(new URL('../data/catalogue/steel-sections.generated.js',import.meta.url));
 // Regenerate with tools/sync-steel-catalogue.mjs, then update this digest.
 assert.equal(createHash('sha256').update(file).digest('hex'),'543fcfdec25e0bd9e92db4e25064034f072bbfe6ccc9dda274e068c88443596d');
 assert.ok(file.includes(STEEL_REVISION)&&STEEL_CATALOGUE_VERSION.endsWith(STEEL_REVISION));
 assert.throws(()=>{rows[0].D=1;},TypeError);
});
test('lookup is exact: spacing and case only, never the nearest section',()=>{
 assert.equal(steelSection(' ub  305x165x40 ').id,'UB 305x165x40');
 for(const id of ['UB 305x165','UB 305x165x41','',null,undefined])assert.equal(steelSection(id),null);
});
test('analysis stand-ins keep their own identity',()=>{
 assert.equal(steelSection('HEA 160').family,'HEA');assert.equal(steelSection('UPN 100').family,'UPN');
 assert.match(steelSection('UPN 100').note,/taper/);
 assert.throws(()=>steelRow({name:'IPE 200',section_type:'UB',D:.2,B:.1,t:.005,T:.008,A:.00285,mass_kg_m:22.4}),/No shape rule/);
 assert.throws(()=>steelRow({name:'UB 1x1x1',D:.2,B:'',t:.005,T:.008,A:.002,mass_kg_m:22}),/width/);
});
test('every outline is a valid polygon with the listed size and close to the listed area',()=>{
 // Largest difference allowed by family; channels and angles without a source radius draw light.
 const allowed={UB:.026,UC:.026,HEA:.01,PFC:.04,UPN:.04,EA:.02,SHS:.015,RHS:.015,CHS:.01};
 for(const s of steelSections()){
  const o=steelOutline(s),p=outlineProperties(o),kernel=perforatedPolygonSection(text(o.outer),o.holes.map(text).join('|'));
  assert.ok(kernel,s.id+' accepted by the shared polygon kernel');assert.ok(Math.abs(kernel.area-p.area)<1e-6*p.area,s.id);
  const [x0,y0,x1,y1]=p.bounds;assert.ok(Math.abs(x1-x0-s.B)<1e-9&&Math.abs(y1-y0-s.D)<1e-9,s.id+' overall size');
  assert.ok(Math.abs(p.area/s.areaMm2-1)<=allowed[s.family],s.id+' area '+(p.area/s.areaMm2-1));
  assert.ok(Math.abs(s.areaMm2*.00785/s.massKgM-1)<.03,s.id+' listed mass and area agree');
 }
});
