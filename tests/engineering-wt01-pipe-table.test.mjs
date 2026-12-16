// WT-01 SP-05 (B2): pipe OD and wall from size + schedule, from the catalogue's PIPE rows.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createCatalogueLibrary} from '../data/catalogue/library.js';
import {registerPipeSectionRows,resolvePipeSection} from '../core/engineering/pipe-section.js';
import {effectivePipeSpecification,propagatePipeSpecification} from '../core/engineering/connected-pipe-specification.js';

const snapshot=new URL('../data/catalogue/snapshot/',import.meta.url);
const haveSnapshot=fs.existsSync(new URL('pipe.json',snapshot));
// Same row shape as the catalogue's PIPE family; used when the generated snapshot is absent.
const rows=[{id:'PIPE|NPS8|SCH40',nominalNps:'8',schedule:'40',odMm:219.1,wallThicknessMm:8.18},{id:'PIPE|NPS6|SCH80',nominalNps:'6',schedule:'80',odMm:168.3,wallThicknessMm:10.97},{id:'PIPE|NPS6|SCH40',nominalNps:'6',schedule:'40',odMm:168.3,wallThicknessMm:7.11}];

test('catalogue rows resolve NPS 8 Sch 40 and DN 150 Sch 80',async()=>{
 const source=haveSnapshot?await createCatalogueLibrary({read:async n=>JSON.parse(fs.readFileSync(new URL(n,snapshot),'utf8'))}).loadFamily('PIPE'):rows;
 assert.ok(registerPipeSectionRows(source)>=3);
 assert.deepEqual(resolvePipeSection({size:'NPS 8',schedule:'40'}),{odMm:219.1,wallThicknessMm:8.18,recordId:'PIPE|NPS8|SCH40',source:'PIPE_TABLE'});
 for(const q of [{dn:150,schedule:'80'},{size:'150',schedule:'SCH 80'},{size:'NPS6',schedule:'80'}]){const r=resolvePipeSection(q);assert.equal(r.odMm,168.3);assert.equal(r.wallThicknessMm,10.97);}
 assert.equal(resolvePipeSection({size:'NPS 8',schedule:''}),null,'no schedule stays unresolved');
 assert.equal(resolvePipeSection({size:'',schedule:'40'}),null);
});

test('a span with size and schedule but no OD/wall gets them from the table; propagate works',()=>{
 registerPipeSectionRows(rows);
 const route={id:'r',spec:{size:'NPS 8',schedule:'40'},nodes:[{id:'a',x:0,y:0,z:0},{id:'b',x:1000,y:0,z:0},{id:'c',x:2000,y:0,z:0}],segments:[{id:'s1',kind:'PIPE',from:'a',to:'b'},{id:'s2',kind:'PIPE',from:'b',to:'c',properties:{size:'NPS 6',schedule:'40'}}]};
 const s1=effectivePipeSpecification(route,route.segments[0]);
 assert.equal(s1.odMm,219.1);assert.equal(s1.wallThicknessMm,8.18);assert.equal(s1.sources.odMm,'PIPE_TABLE');
 assert.equal(effectivePipeSpecification(route,route.segments[1]).odMm,168.3,'a resized span reads its own size');
 // An authored OD is kept; only the missing wall comes from the table.
 const authored=effectivePipeSpecification({...route,spec:{...route.spec,odMm:219.1}},route.segments[0]);
 assert.equal(authored.odMm,219.1);assert.equal(authored.sources.odMm,undefined);assert.equal(authored.sources.wallThicknessMm,'PIPE_TABLE');
 // A schedule missing: unresolved, as before.
 assert.equal(effectivePipeSpecification({...route,spec:{size:'NPS 8'}},route.segments[0]).odMm,null);
 const result=propagatePipeSpecification({command:{routeId:'r',segmentId:'s1',overwriteLocal:true},originals:[route],connections:[]});
 assert.ok(!(result.warnings||[]).some(w=>/missing/i.test(w)),'propagate does not refuse: '+(result.warnings||[]).join('; '));
});
