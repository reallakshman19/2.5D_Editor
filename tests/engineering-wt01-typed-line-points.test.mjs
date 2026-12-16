// WT-01 SP-11 (E-03): points typed in the CAD command bar go to the HUD route Line tool.
import test from 'node:test';
import assert from 'node:assert/strict';
import {parseTypedPoint,isTypedPoint} from '../hud/hud-typed-point.js';
import {CadCommandBar} from '../js/ui/cad/cad-command-bar.js';

test('SP-11: absolute and relative typed points',()=>{
 assert.deepEqual(parseTypedPoint('0,0,1000',null).point,{x:0,y:0,z:1000});
 assert.deepEqual(parseTypedPoint('@5000,0,0',{x:0,y:0,z:1000}).point,{x:5000,y:0,z:1000});
 assert.deepEqual(parseTypedPoint('@0, 3000, 0',{x:5000,y:0,z:1000}).point,{x:5000,y:3000,z:1000});
 assert.deepEqual(parseTypedPoint('2500,100',{x:0,y:0,z:1000}).point,{x:2500,y:100,z:1000},'x,y keeps elevation');
 assert.deepEqual(parseTypedPoint('@100,0,0',null,500).point,{x:100,y:0,z:500},'@ before any point is from the origin at the start elevation');
 assert.equal(parseTypedPoint('LINE',null),null);assert.equal(isTypedPoint('X1000'),false);
});

test('SP-11: with the HUD Line tool active, the command bar sends typed points to it, not to the Macro terminal',async()=>{
 // Fake HUD Line tool: records points the same way a click would (first = start, then segments).
 const nodes=[];let anchor=null;
 const hud={getState:()=>({mode:'line-draw'}),submitTypedPoint:t=>{const r=parseTypedPoint(t,anchor);if(!r||r.error)return {ok:false,error:r?.error};anchor=r.point;nodes.push(r.point);return Promise.resolve({ok:true,point:r.point});}};
 const macro=[],status=[];
 const bar=new CadCommandBar({getHudApi:()=>hud,getMacroTerminal:()=>({executeInputLine:l=>{macro.push(l);return {ok:true};}}),setViewerStatus:(m)=>status.push(m)});
 for(const t of ['0,0,0','@5000,0,0','@0,3000,0']){const r=await bar.submit(t);assert.equal(r.ok,true,t);assert.equal(r.mode,'hud-line-point');}
 assert.deepEqual(nodes,[{x:0,y:0,z:0},{x:5000,y:0,z:0},{x:5000,y:3000,z:0}]);
 assert.deepEqual(macro,[],'nothing reached the Macro terminal');
 assert.match(status.at(-1),/Point accepted \(5000, 3000, 0\)/);
});

test('SP-11: without the Line tool, typed text still goes to the Macro terminal',async()=>{
 const macro=[];const bar=new CadCommandBar({getHudApi:()=>({getState:()=>({mode:'idle'})}),getMacroTerminal:()=>({executeInputLine:l=>{macro.push(l);return {ok:true};}})});
 await bar.submit('0,0,1000');assert.deepEqual(macro,['0,0,1000']);
});
