// WT-01 SP-10 (E-36): moving an open pipe end along its pipe is a direct edit; a support that
// would fall off is named; a blocked network move names what holds it, never "reducer".
import test from 'node:test';
import assert from 'node:assert/strict';
import {prepareConnectedSpanEdit} from '../core/engineering/connected-span-edit.js';

// B2-like branch: anchored start a, 3 m run to the open end c along -X, support S-08 at 1.5 m.
const route=()=>({id:'b2',spec:{pipeline:'B2',size:'NPS4'},
 nodes:[{id:'a',x:3000,y:6000,z:4000,fixed:true},{id:'c',x:0,y:6000,z:4000}],
 segments:[{id:'s',from:'a',to:'c',kind:'PIPE'}],
 engineering:[{id:'S08',type:'SUPPORT',payload:{name:'S-08',supportType:'REST'},anchor:{segmentId:'s',fraction:0.5},restraints:{}}]});
const move=(r,x)=>prepareConnectedSpanEdit({command:{routeId:'b2',segmentId:'s',operation:'endpoint',nodeId:'c',point:{x,y:6000,z:4000}},originals:[r],components:[],connections:[]});

test('SP-10: shortening a free end with a support mid-span is allowed; the support keeps its position',()=>{
 const out=move(route(),500);
 assert.deepEqual(out.warnings,[]);
 const r=out.routes[0],c=r.nodes.find(n=>n.id==='c'),s=r.engineering[0];
 assert.equal(c.x,500);
 assert.ok(Math.abs(3000+(500-3000)*s.anchor.fraction-1500)<1e-6,'support still at x = 1500');
 assert.equal(r.nodes.find(n=>n.id==='a').x,3000,'other end unchanged');
});

test('SP-10: lengthening a free end is allowed too',()=>{
 const out=move(route(),-1000);assert.deepEqual(out.warnings,[]);assert.equal(out.routes[0].nodes.find(n=>n.id==='c').x,-1000);
});

test('SP-10: shortening past the support is refused and names it',()=>{
 const out=move(route(),2000);
 assert.equal(out.routes.length,0);
 assert.match(out.warnings[0],/Support S-08 at \(1500, 6000, 4000\) would fall off the span/);
 assert.doesNotMatch(out.warnings[0],/reducer/i);
});

test('SP-10: an end that is not free goes through the network solve, and a block names the holder',()=>{
 const r=route();r.nodes[1].fixed=true;// both ends locked
 const out=move(r,500);
 assert.equal(out.routes.length,0);
 assert.doesNotMatch(out.warnings[0],/reducer/i);
 assert.match(out.warnings[0],/Protected or loop constraints block the move.*held by locked node c/);
});
