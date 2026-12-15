// WT-01 SP-05 (E-16): one exact pipe record applied to every span of the line with the same
// nominal size, in one transaction (instead of one span at a time).
import test from 'node:test';
import assert from 'node:assert/strict';
import {PCD_REVISION} from '../data/catalogue/source-pin.js';
import {applyCataloguePipeRowToLine,lineCataloguePipeSpans,spanNominalDn} from '../core/engineering/catalogue-authoring.js';

const row={component:'PIPE',id:'PIPE|NPS8|SCH40',source:'Database/Pipe/PIPE40.csv',revision:PCD_REVISION,size:'200',schedule:'40',odMm:219.1,wallThicknessMm:8.18};
// NPS 8 line: three 8" spans (two inherit the route size, one typed 'NPS8'), then two 6" spans after a reducer.
const route=()=>({id:'A',spec:{pipeline:'A',size:'NPS8'},nodes:[0,1,2,3,4,5].map(i=>({id:'n'+i,x:i*1000,y:0,z:0})),
 segments:[{id:'s1',from:'n0',to:'n1',kind:'PIPE'},{id:'s2',from:'n1',to:'n2',kind:'PIPE',properties:{size:'NPS8'}},{id:'s3',from:'n2',to:'n3',kind:'PIPE'},
  {id:'s4',from:'n3',to:'n4',kind:'PIPE',properties:{size:'150'}},{id:'s5',from:'n4',to:'n5',kind:'PIPE',properties:{size:'150'}}]});

test('SP-05: span nominal size reads NPS, DN and plain DN numbers',()=>{
 const r=route();assert.deepEqual(r.segments.map(s=>spanNominalDn(r,s)),[200,200,200,150,150]);
});

test('SP-05: the record goes on every 8" span of the line, not the 6" spans',()=>{
 const r=route();assert.deepEqual(lineCataloguePipeSpans(r,row),['s1','s2','s3']);
 const out=applyCataloguePipeRowToLine(r,row);assert.equal(out.count,3);
 for(const s of out.route.segments.slice(0,3)){assert.equal(s.properties.odMm,219.1);assert.equal(s.properties.wallThicknessMm,8.18);assert.equal(s.properties.schedule,'40');}
 for(const s of out.route.segments.slice(3))assert.equal(s.properties.odMm,undefined);
 assert.deepEqual(out.warnings,['3 span(s) on this line set to PIPE|NPS8|SCH40'],'no false size-change warning for NPS8 vs 200');
 // Applying again finds nothing left to do.
 assert.throws(()=>applyCataloguePipeRowToLine(out.route,row),/No 200 pipe span on this line needs this record/);
});
