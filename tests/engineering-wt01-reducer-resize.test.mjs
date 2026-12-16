// WT-01 SP-04 step 1 (E-15): resize the run downstream of a reducer's small end in one step.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createRouteEngine} from '../editor/route-engine.js';
import {nominalForOd,reducerDownstreamResizePlan,reducerDownstreamResizeCommands} from '../core/engineering/reducer-downstream-resize.js';

// 8" -> reducer (small end 168.3) -> 6" span -> tee run -> span -> corner -> span -> next reducer -> span
const route=()=>({id:'A',spec:{pipeline:'A',size:'NPS8'},
 nodes:['a','b','c','d','e','f','g','h','i','j'].map((id,i)=>({id,x:i*1000,y:0,z:0})),
 segments:[{id:'s1',from:'a',to:'b',kind:'PIPE'},{id:'s2',from:'c',to:'d',kind:'PIPE'},{id:'s3',from:'e',to:'f',kind:'PIPE'},
  {id:'s4',from:'f',to:'g',kind:'PIPE'},{id:'s5',from:'i',to:'j',kind:'PIPE'},{id:'br',from:'x',to:'y',kind:'PIPE'}],
 engineering:[{id:'R1',type:'REDUCER',payload:{reducerSmallOdMm:168.3},ports:{runIn:'b',runOut:'c'}},
  {id:'T1',type:'TEE',payload:{},ports:{runIn:'d',runOut:'e',branch:'x'}},
  {id:'R2',type:'REDUCER',payload:{reducerSmallOdMm:114.3},ports:{runIn:'g',runOut:'i'}}]});

test('small-end OD gives the nominal size',()=>{
 assert.deepEqual(nominalForOd(168.3),{nps:6,dn:150,size:'150'});
 assert.equal(nominalForOd(170),null);
});

test('the plan walks the run through the tee and stops at the next reducer',()=>{
 const p=reducerDownstreamResizePlan(route(),'R1');
 assert.equal(p.ok,true);assert.equal(p.size,'150');
 assert.deepEqual(p.segmentIds,['s2','s3','s4'],'not upstream, not the branch, not past R2');
 assert.match(p.label,/NPS 6 \(3 of 3 spans\)/);
 assert.equal(reducerDownstreamResizePlan(route(),'T1').ok,false);
});

test('on WT-01 the resize sets the three 6" spans and one undo restores them',async()=>{
 const engine=createRouteEngine();
 const r=route();engine.replaceProject({model:{routes:[r],components:[],guides:[],connections:[]}});
 const {commands}=reducerDownstreamResizeCommands(engine.getRoutes()[0],'R1');
 assert.equal(commands.length,3);
 await engine.executePrepared(commands);
 const sizes=()=>Object.fromEntries(engine.getRoutes()[0].segments.map(s=>[s.id,s.properties?.size??null]));
 assert.deepEqual(sizes(),{s1:null,s2:'150',s3:'150',s4:'150',s5:null,br:null});
 assert.equal(await engine.undoAsync(),true);
 assert.deepEqual(sizes(),{s1:null,s2:null,s3:null,s4:null,s5:null,br:null},'one undo restores all three');
});
