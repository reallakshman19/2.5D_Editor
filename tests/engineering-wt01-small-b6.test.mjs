// WT-01 B6 small items. E-37: deleting a span can take the supports it hosts with it.
import test from 'node:test';
import assert from 'node:assert/strict';
import {preparePipeScopeDeletion} from '../core/engineering/delete-pipe-scope.js';

const route=()=>({id:'r',spec:{},nodes:[{id:'a',x:0,y:0,z:0},{id:'b',x:1000,y:0,z:0},{id:'c',x:2000,y:0,z:0}],
 segments:[{id:'s1',kind:'PIPE',from:'a',to:'b'},{id:'s2',kind:'PIPE',from:'b',to:'c'}],
 engineering:[{id:'S-07',type:'SUPPORT',anchor:{segmentId:'s2',fraction:0.25}},{id:'S-08',type:'SUPPORT',anchor:{segmentId:'s2',fraction:0.75}},{id:'S-01',type:'SUPPORT',anchor:{segmentId:'s1',fraction:0.5}}]});
const run=extra=>preparePipeScopeDeletion({command:{routeId:'r',segmentId:'s2',...extra},originals:[route()],components:[],connections:[]});

test('E-37: without the option the hosted supports stay, hostless and warned (unchanged behaviour)',()=>{
 const r=run({}).routes[0];
 assert.deepEqual(r.engineering.map(e=>e.id),['S-07','S-08','S-01']);
 assert.equal(r.engineering.find(e=>e.id==='S-07').anchor,null);
});
test('E-37: with removeHostedSupports only the deleted span\'s supports go, with a warning',()=>{
 const out=run({removeHostedSupports:true}),r=out.routes[0];
 assert.deepEqual(r.engineering.map(e=>e.id),['S-01']);
 assert.ok(out.warnings.some(w=>/2 support\(s\) hosted on the span deleted with it/.test(w)));
});
test('E-37: deleting the last span with its supports removes the empty route',()=>{
 const one={...route(),segments:[{id:'s2',kind:'PIPE',from:'b',to:'c'}],engineering:route().engineering.filter(e=>e.anchor.segmentId==='s2')};
 const out=preparePipeScopeDeletion({command:{routeId:'r',segmentId:'s2',removeHostedSupports:true},originals:[one],components:[],connections:[]});
 assert.deepEqual(out.removedRouteIds,['r']);
});
