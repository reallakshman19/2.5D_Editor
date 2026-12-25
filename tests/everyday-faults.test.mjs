import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRouteEngine} from '../editor/route-engine.js';
import {EngineeringDiagnostics} from '../core/engineering/network-diagnostics.js';
import {nominalInventoryGroup,CORNER_WITHOUT_FITTING} from '../core/engineering/inventory-grouping.js';
import {steelSummaryText} from '../js/ui/steel-schedule-section.js';
import {historyShortcut} from '../js/ui/history-shortcuts.js';

const frame=JSON.parse(readFileSync(new URL('./fixtures/steel/portal-frame.solidplan',import.meta.url),'utf8')).model;

test('Auto Tee refuses steel, also when a candidate is handed in',()=>{
 const engine=createRouteEngine({});engine.execute({type:'EDIT_STEEL_MEMBERS',payload:{operation:'add',add:frame.routes}});
 const routes=engine.getState().model.routes;assert.equal(routes.length,11);
 for(const r of routes)assert.equal(engine.getAutoTeeCandidate(r.id,null),null);
 assert.throws(()=>engine.execute({type:'AUTO_TEE',payload:{routeId:'T1',candidate:{routeId:'T1',nodeId:routes.find(r=>r.id==='T1').nodes[0].id,branchRouteId:'L1'}}}),/cannot join steel/);
 assert.equal(engine.getState().model.routes,routes);
});
test('Pipe connectivity leaves steel out and still reports the pipe',async()=>{
 const d=new EngineeringDiagnostics();for(const r of frame.routes)d.updateRoute(r);
 d.updateRoute({id:'P',nodes:[{id:'a',x:0,y:0,z:0},{id:'b',x:500,y:0,z:0}],segments:[{id:'s',from:'a',to:'b',kind:'PIPE'}],spec:{custom:{odMm:60}}});
 const r=await d.result();assert.deepEqual(r.counts,{OPEN_END:2});assert.equal(r.networkCount,1);
});
test('A corner that is only drawn is not listed as an elbow',()=>{
 const drawn={type:'ELBOW',attributes:{'ENGINEERING-BEND-BASIS':'VISUAL_CORNER_ONLY'}},real={type:'ELBOW',attributes:{SIZE:'DN50'}};
 assert.equal(nominalInventoryGroup(real).type,'ELBOW');assert.equal(nominalInventoryGroup(drawn).type,CORNER_WITHOUT_FITTING);
});
test('The steel summary rounds a noisy sum like the tables do',()=>{
 const totals=massKg=>({count:1,cutLengthMm:null,massKg,massKnown:1,warnings:0});
 for(const v of [887.05,887.0499999999998,887.0500000000002])assert.match(steelSummaryText({totals:totals(v)}),/ 887\.1 kg steel/);
});
test('History keys leave text fields alone',()=>{
 const key=(k,o={})=>historyShortcut({key:k,ctrlKey:true,target:{tagName:'DIV'},...o});
 assert.equal(key('z'),'undo');assert.equal(key('Z',{shiftKey:true}),'redo');assert.equal(key('y'),'redo');assert.equal(key('z',{ctrlKey:false,metaKey:true}),'undo');
 assert.equal(key('z',{target:{tagName:'INPUT',type:'text'}}),null);assert.equal(key('z',{target:{tagName:'INPUT',type:'checkbox'}}),'undo');assert.equal(key('z',{altKey:true}),null);assert.equal(key('z',{defaultPrevented:true}),null);
});
test('Debug lists a drawn corner as open work, not as a broken elbow',async()=>{
 globalThis.window??={addEventListener(){}};globalThis.document??={readyState:'loading',addEventListener(){}};const {domain:piping}=await import('../domains/piping/index.js');
 const corner={id:'c',type:'ELBOW',attributes:{'ENGINEERING-BEND-BASIS':'VISUAL_CORNER_ONLY'},geometry:{cp:{x:0,y:0,z:0}}},broken={id:'e',type:'ELBOW',attributes:{SIZE:'DN50'},geometry:{cp:{x:0,y:0,z:0}}};
 assert.deepEqual(piping.validate([corner]).map(r=>[r.severity,r.code]),[['warn','CORNER_WITHOUT_ELBOW']]);
 assert.deepEqual(piping.validate([broken]).map(r=>r.code),['MISSING_EP1','MISSING_EP2']);
});
