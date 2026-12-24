import assert from 'node:assert/strict';
import {expectedOccurrences,inspectOccurrences,inspectConnectivity} from './staged20-witness.mjs';
const rows={F1:{id:'f',length:100},F2:{id:'f',length:100},V1:{id:'v',length:300},T1:{id:'t',length:200,branchCenterToEnd:100},R1:{id:'r',length:160},S1:{id:'s'}};
for(const stage of [6,18,20]){const expected=expectedOccurrences(stage,rows);assert.equal(expected.length,stage);assert.deepEqual(inspectOccurrences(expected,expected.map((r,i)=>({...r,id:String(i)}))).errors,[]);}
const expected=expectedOccurrences(20,rows),actual=expected.map((r,i)=>({...structuredClone(r),id:String(i)}));
for(const mutate of [a=>a.pop(),a=>a[0].ep2.x++,a=>a.find(c=>c.type==='TEE').bp.z=0,a=>a.find(c=>c.type==='REDUCER').record='wrong',a=>a.find(c=>c.type==='TEE').reference='wrong',a=>a.find(c=>c.type==='TEE').record='t',a=>a.find(c=>c.type==='SUPPORT').origin.x++,a=>a[1].id=a[0].id]){const a=structuredClone(actual);mutate(a);assert.ok(inspectOccurrences(expected,a).errors.length);}
const model={routes:[{id:'r',nodes:[{id:'a'},{id:'b'},{id:'c'},{id:'d'},{id:'e'}],segments:[{id:'p',from:'a',to:'b'},{id:'q',from:'c',to:'d'}],engineering:[{id:'t',type:'TEE',ports:{runIn:'b',runOut:'c',branch:'e'}},{id:'s',type:'SUPPORT',anchor:{segmentId:'p',fraction:.5}}]}]};
assert.deepEqual(inspectConnectivity(model),{networks:1,connectedNodes:5,errors:[]});
const disconnected=structuredClone(model);disconnected.routes[0].engineering.shift();assert.equal(inspectConnectivity(disconnected).networks,2);
const invalid=structuredClone(model);invalid.routes[0].engineering[1].anchor.segmentId='bad';assert.ok(inspectConnectivity(invalid).errors.length);
assert.equal(expectedOccurrences(20,rows).filter(r=>r.type==='PIPE').length,13);
console.log('20-element analytical witness: 6/18/20 inventory, eight geometry/identity falsifiers, connectivity and support-host falsifiers');
