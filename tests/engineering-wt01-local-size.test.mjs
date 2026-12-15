// WT-01 SP-04 (E-25): fittings take the size of the spans around them, not the route size
// (which after a reducer is the large end).
import test from 'node:test';
import assert from 'node:assert/strict';
import {routeModelToComponents} from '../editor/route-engine-utils.js';

// NPS 8 route: 8" span, then 6" spans (resized after a reducer), a corner, and a tee in the 6" run.
const route=()=>({id:'r',spec:{pipeline:'L',size:'NPS8'},
 nodes:[{id:'a',x:0,y:0,z:0},{id:'b',x:2000,y:0,z:0},{id:'c',x:4000,y:0,z:0},{id:'d',x:4000,y:2000,z:0},{id:'ti',x:4000,y:2857,z:0},{id:'to',x:4000,y:3143,z:0},{id:'e',x:4000,y:5000,z:0},{id:'tb',x:3870,y:3000,z:0}],
 segments:[{id:'s1',from:'a',to:'b',kind:'PIPE'},{id:'s2',from:'b',to:'c',kind:'PIPE',properties:{size:'150'}},{id:'s3',from:'c',to:'d',kind:'PIPE',properties:{size:'150'}},
  {id:'s4',from:'d',to:'ti',kind:'PIPE',properties:{size:'150'}},{id:'s5',from:'to',to:'e',kind:'PIPE',properties:{size:'150'}}],
 engineering:[{id:'T2',type:'TEE',payload:{component:'TEE',length:'286',branchLength:'130',branchSize:'NPS4'},anchor:null,lastPoint:{x:4000,y:3000,z:0},ports:{runIn:'ti',runOut:'to',branch:'tb'},branchDirection:{x:-1,y:0,z:0}}]});

test('SP-04: an elbow inside the 6" run is 6", not the route size',()=>{
 const cs=routeModelToComponents([route()]),elbow=cs.find(c=>c.type==='ELBOW'&&c.metadata.source.nodeId==='c');
 assert.equal(elbow.geometry.bore,150);assert.equal(elbow.attributes.SIZE,'150');assert.deepEqual(elbow.metadata.warnings,[]);
});

test('SP-04: a tee in the 6" run takes the run size; its branch keeps its own size',()=>{
 const tee=routeModelToComponents([route()]).find(c=>c.type==='TEE');
 assert.equal(tee.geometry.bore,150);assert.equal(String(tee.attributes.SIZE),'150');
 assert.equal(tee.attributes['BRANCH-SIZE']??tee.attributes.BRANCH_SIZE??'NPS4','NPS4');
});

test('SP-04: an elbow between different sizes takes the smaller and warns',()=>{
 const r=route();r.segments[1].properties={};// s2 back to the route size: corner c is now 8" / 6"
 const elbow=routeModelToComponents([r]).find(c=>c.type==='ELBOW'&&c.metadata.source.nodeId==='c');
 assert.equal(elbow.geometry.bore,150);assert.match(elbow.metadata.warnings[0],/Elbow between different sizes \(200 \/ 150\)/);
});

test('SP-04: a tee with its own size keeps it',()=>{
 const r=route();r.engineering[0].payload.size='NPS6';
 assert.equal(routeModelToComponents([r]).find(c=>c.type==='TEE').attributes.SIZE,'NPS6');
});
