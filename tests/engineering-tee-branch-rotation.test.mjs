import test from 'node:test';
import assert from 'node:assert/strict';
import {captureNetworkTransaction,mergeNetworkTransaction,networkPreparationInput,prepareNetworkTransaction,restoreNetworkPreparationResult} from '../core/engineering/network-transaction.js';
const n=(id,x,y,z=0)=>({id,x,y,z});
const s=(id,from,to)=>({id,from,to,kind:'PIPE'});
const command={type:'rotateTeeBranch',routeId:'r',teeId:'tee',branchPortId:'b',angle:90};
const route=()=>({id:'r',spec:{size:'100',odMm:114.3,wallThicknessMm:6},nodes:[n('l',850,0),n('r',1150,0),n('b',1000,156),n('a',1000,300),n('z',1000,700),n('o',1000,460,75),n('t',1000,460,140),n('e',1250,0)],segments:[s('bb','b','a'),s('span','a','z'),s('outlet','o','t'),s('header','r','e')],engineering:[
 {id:'tee',type:'TEE',ports:{runIn:'l',runOut:'r',branch:'b'},payload:{},lastPoint:{x:1000,y:0,z:0}},
 {id:'olet',type:'OLET',ports:{runOut:'o'},anchor:{segmentId:'span',fraction:0.4},payload:{},lastPoint:{x:1000,y:460,z:0}},
 {id:'fixedHeaderGuide',type:'SUPPORT',anchor:{segmentId:'header',fraction:0.4},payload:{}}
]});
const stateOf=(r,connections=[])=>({model:{routes:[r],components:[],connections},diagnostics:{},selection:{activeRouteId:'r'}});
function prepare(state,cmd=command){
 const c=captureNetworkTransaction(state,cmd);
 const result=restoreNetworkPreparationResult(c,prepareNetworkTransaction(structuredClone(networkPreparationInput(c))));
 return {result,patch:mergeNetworkTransaction(state,c,result)};
}
const xyz=n=>[n.x,n.y,n.z];
const near=(actual,want)=>assert.ok(Math.hypot(...actual.map((v,i)=>v-want[i]))<=0.01,JSON.stringify({actual,want}));
test('an open hosted-olet branch rotates without moving header or manufacturing a model tap',()=>{
 const original=route(),state=stateOf(original),base=structuredClone(state),{result,patch}=prepare(state);
 assert.deepEqual(state,base);
 assert.deepEqual(result.warnings,[]); assert.strictEqual(patch.model.connections,state.model.connections);
 const r=patch.model.routes[0];
 const expected={b:[1000,0,156],a:[1000,0,300],z:[1000,0,700],o:[1000,-75,460],t:[1000,-140,460]};
 for(const [i,p] of r.nodes.entries())if(expected[p.id])near(xyz(p),expected[p.id]);else assert.deepEqual(p,original.nodes[i]);
 assert.deepEqual(r.segments.map(q=>[q.id,q.from,q.to]),original.segments.map(q=>[q.id,q.from,q.to]));
 assert.deepEqual(r.engineering[1].anchor,original.engineering[1].anchor);
 assert.deepEqual(r.engineering[2],original.engineering[2]);
});
for(const [label,modify,message] of [
 ['alternate protected header path',r=>r.segments.push(s('return','t','r')),/protected tee run port/],
 ['downstream loop',r=>r.segments.push(s('return','t','b')),/closed connection loop/],
 ['fixed endpoint',r=>{r.nodes.find(n=>n.id==='z').fixed=true;},/fixed or locked/],
 ['unknown host station',r=>{r.engineering[1].anchor.fraction=null;},/unresolved host station/]
])test(label+' is refused without a model patch',()=>{
 const original=route();modify(original);const state=stateOf(original),before=structuredClone(state),{result,patch}=prepare(state);
 assert.deepEqual(state,before);assert.match(result.warnings[0],message);assert.deepEqual(result.routes,[]);assert.equal('model' in patch,false);
});
test('a formerly valid preview cannot apply after model revision',()=>{
 const before=stateOf(route()),c=captureNetworkTransaction(before,command),result=prepareNetworkTransaction(c),after=stateOf(route());
 after.model.connections=before.model.connections;
 assert.throws(()=>mergeNetworkTransaction(after,c,result),/Connected route changed/);
});
test('unselected tee port and zero angles are refusal-only',()=>{
 const state=stateOf(route());
 for(const cmd of [{...command,branchPortId:'r'},{...command,angle:0},{...command,angle:360}]){
  const {patch,result}=prepare(state,cmd);assert.equal('model' in patch,false);assert.match(result.warnings[0],/original geometry retained/);
 }
});

test('hosted restraint station and gap survive; only pipe-frame reference rotates',()=>{
 const r=route(),support={id:'g',type:'SUPPORT',anchor:{segmentId:'span',fraction:0.2},lastPoint:{x:1000,y:380,z:0},payload:{},restraints:[
  {type:'REST',frame:'GLOBAL',reference:{x:0,y:0,z:1}},
  {type:'GUIDE',frame:'PIPE',reference:{x:0,y:0,z:1},gapMm:3}
 ]};r.engineering.push(support);
 const {result,patch}=prepare(stateOf(r));assert.deepEqual(result.warnings,[]);
 const moved=patch.model.routes[0].engineering.find(x=>x.id==='g');
 assert.deepEqual(moved.anchor,support.anchor);near(xyz(moved.lastPoint),[1000,0,380]);
 assert.deepEqual(moved.restraints[0],support.restraints[0]);
 near(xyz(moved.restraints[1].reference),[0,-1,0]);assert.equal(moved.restraints[1].gapMm,3);
});

for(const [id,label] of [['l','run-in'],['r','run-out'],['b','branch face'],['z','downstream node']])
 test('unresolved display elevation cannot drive rotation: '+label,()=>{
  const original=route(),n=original.nodes.find(n=>n.id===id);
  assert.equal(n.z,0);n.elevationBasis='UNRESOLVED';
  const state=stateOf(original),before=structuredClone(state),{result,patch}=prepare(state);
  assert.deepEqual(state,before);assert.match(result.warnings[0],/unresolved engineering elevation.*original geometry retained/i);
  assert.deepEqual(result.routes,[]);assert.equal('model' in patch,false);
 });
test('an unrelated provisional header endpoint does not block a known tee branch',()=>{
 const original=route();original.nodes.find(n=>n.id==='e').elevationBasis='UNRESOLVED';
 const {result,patch}=prepare(stateOf(original));assert.deepEqual(result.warnings,[]);
 assert.deepEqual(patch.model.routes[0].nodes.find(n=>n.id==='e'),original.nodes.find(n=>n.id==='e'));
 near(xyz(patch.model.routes[0].nodes.find(n=>n.id==='z')),[1000,0,700]);
});

test('prepared disclosure reports only moved coordinates, identifies fixed header and uses the actual signed pivot and axis',()=>{
 const {result}=prepare(stateOf(route()),{...command,angle:-35}),d=result.editScope;
 assert.equal(d.routeId,'r');assert.equal(d.teeId,'tee');assert.equal(d.branchPortId,'b');assert.equal(d.angle,-35);
 assert.deepEqual(d.pivot,{x:1000,y:0,z:0});assert.deepEqual(d.axis,{x:1,y:0,z:0});assert.deepEqual(d.runPorts,['l','r']);
 assert.deepEqual(d.movedNodes.map(([,i])=>i),['b','a','z','o','t']);
 assert.deepEqual(d.fixedNodes.map(([,i])=>i),['l','r','e']);
 assert.deepEqual(d.changedSpans.map(([,i])=>i),['bb','span','outlet']);
 assert.ok(!d.changedFittings.some(([,i])=>i==='fixedHeaderGuide'));
 assert.equal(prepare(stateOf(route()),{...command,angle:0}).result.editScope,undefined);
});
