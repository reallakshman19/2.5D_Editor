// WT-01 SP-03 step 1 (E-28): starter B16.9 fitting rules give WT-01's tees a catalogue record (mass).
import test from 'node:test';
import assert from 'node:assert/strict';
import {starterFittingRules,mergeStarterRules} from '../core/engineering/starter-fitting-rules.js';
import {classCatalogueRequests} from '../core/engineering/catalogue-class-application.js';
import {classPortCompatibility} from '../core/engineering/connected-class-catalogue.js';

const rows=[
 {component:'TEE',subtype:'REDUCING',nominalNps:'8',schedule:'40'},{component:'TEE',subtype:'REDUCING',nominalNps:'8',schedule:'STD'},
 {component:'TEE',subtype:'EQUAL',nominalNps:'6',schedule:'STD'},
 {component:'REDUCER',subtype:'CONCENTRIC',nominalNps:'12',schedule:'STD'},
 {component:'ELBOW',subtype:'LR',nominalNps:'8',schedule:'40'}];

test('starter rules: Sch 40 where the catalogue has it, else STD up to NPS 10; tees and reducers only',()=>{
 const r=starterFittingRules(rows),find=(c,s)=>r.find(x=>x.component===c&&x.size===s)?.fields;
 assert.deepEqual(find('TEE','NPS 8'),{schedule:'40',endType:'BW'});assert.deepEqual(find('TEE','DN 200'),{schedule:'40',endType:'BW'});
 assert.deepEqual(find('TEE','NPS 6'),{schedule:'STD',endType:'BW'});
 assert.equal(find('REDUCER','NPS 12'),undefined,'NPS 12 STD is not Sch 40');
 assert.ok(!r.some(x=>x.component==='ELBOW'),'class application does not cover elbows');
 const merged=mergeStarterRules([{component:'TEE',size:'NPS 8',fields:{schedule:'80'}}],r);
 assert.equal(merged.rules.filter(x=>x.component==='TEE'&&x.size==='NPS 8').length,1,'an existing rule is kept');assert.equal(merged.added,r.length-1);
});

test('class query for a butt-weld tee/reducer drops line rating and AUTO facing and derives subtype / small end',()=>{
 const route={id:'r',spec:{size:'NPS8',schedule:'40',rating:'150'},segments:[],engineering:[
  {id:'T1',type:'TEE',payload:{subtype:'',branchSize:'NPS6',facing:'AUTO'}},
  {id:'T0',type:'TEE',payload:{subtype:'',branchSize:'200',facing:'AUTO'}},
  {id:'RED1',type:'REDUCER',payload:{subtype:'CONCENTRIC',facing:'AUTO',reducerSmallOdMm:168.3}}]};
 const values={...route.spec,catalogueRules:starterFittingRules([...rows,{component:'REDUCER',nominalNps:'8',schedule:'40'}])};
 const q=Object.fromEntries(classCatalogueRequests([route],values,{retain:false}).requests.map(r=>[r.id,r.query]));
 assert.equal(q.T1.subtype,'REDUCING');assert.equal(q.T0.subtype,'EQUAL');
 for(const id of ['T1','RED1']){assert.equal(q[id].rating,undefined);assert.equal(q[id].facing,undefined);}
 assert.equal(q.RED1.branchSize,'150','small end NPS 6 from 168.3 mm');
});

test('catalogue OD rounded to the mm passes for the same nominal size; another pipe series still fails',()=>{
 const route={id:'r',spec:{size:'NPS 8',schedule:'40',odMm:219.1,wallThicknessMm:8.18},nodes:[{id:'a',x:0,y:0,z:0},{id:'b',x:1000,y:0,z:0}],segments:[{id:'s',kind:'PIPE',from:'a',to:'b'}]};
 const tee={id:'T1',type:'TEE',ports:{runIn:'a'}},row={size:'200',nominalNps:'8',odMm:219};
 const ok=classPortCompatibility([route],[],route,tee,row);
 assert.equal(ok.compatible,true);assert.ok(!ok.warnings.some(w=>/mismatch/.test(w)));assert.ok(ok.warnings.some(w=>/Catalogue OD 219 mm read as the pipe OD 219.1/.test(w)));
 const jis=classPortCompatibility([route],[],route,tee,{...row,odMm:216.3});
 assert.equal(jis.compatible,false);
});
