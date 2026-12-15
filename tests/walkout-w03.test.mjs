import test from 'node:test';
import assert from 'node:assert/strict';
import {createRouteEngine} from '../editor/route-engine.js';
import {executeMacroAsync} from '../macro/macro-engine.js';
import {CadCommandBar} from '../js/ui/cad/cad-command-bar.js';
import {createThreeEditCommandPlane} from '../js/ui/three-edit-command-plane.js';
const origin={x:2000,y:300,z:400};
test('F9/F6 live command path persists actual macro components; authored placement retains source',async()=>{
 const engine=createRouteEngine(),ctx={getRouteEngine:()=>engine};
 const r=await executeMacroAsync('VALVE AT=2000,300,400 OD=100 TYPE=GATE',ctx);
 assert.equal(r.committedToEngineering,true);const c=engine.getInlineComponents().find(c=>c.id===r.comp.id);assert.deepEqual(c.geometry.origin,origin);assert.equal(c.type,'VALVE');assert.equal(c.metadata.portRefs,undefined);
 const s=await executeMacroAsync('SUPPORT AT=2500,0,400 KIND=GUIDE NAME=S-01',ctx);assert.equal(s.committedToEngineering,true);assert.deepEqual(engine.getInlineComponents().find(c=>c.id===s.comp.id).geometry.origin,{x:2500,y:0,z:400});
});
test('F8 PLINE and POLYLINE canonical async engineering paths have identical source points',async()=>{
 const points='0,0,0 1000,0,250 1000,2000,500';
 const models=[];for(const name of ['PLINE','POLYLINE']){const engine=createRouteEngine(),ctx={getRouteEngine:()=>engine};await executeMacroAsync(name+' '+points+' OD=100',ctx);const route=engine.getRoutes()[0];assert.ok(route);models.push(route.nodes.map(({x,y,z})=>({x,y,z})));assert.equal(route.segments.length,2);}
 assert.deepEqual(models[0],models[1]);assert.deepEqual(models[0],[{x:0,y:0,z:0},{x:1000,y:0,z:250},{x:1000,y:2000,z:500}]);
});
test('F7 result receipt publishes actual numeric result instead of invocation placeholder',async()=>{const observed=[];const c=createThreeEditCommandPlane(r=>observed.push(r));c.register('3d.guide-area',()=>({kind:'notice',message:'800 mm²'}));const r=await c.dispatch('3d.guide-area');assert.equal(r.message,'800 mm²');assert.equal(observed.length,1);assert.equal(c.lastResult('3d.guide-area').message,r.message);});
