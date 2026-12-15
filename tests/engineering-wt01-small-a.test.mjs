// WT-01 walkthrough small fixes, batch A (E-06/E-07, E-08, E-09, E-39, E-46).
import test from 'node:test';
import assert from 'node:assert/strict';
import {parseFittingDirection} from '../core/engineering/fitting-direction.js';
import {insertPipeAttachment} from '../core/engineering/pipe-attachments.js';
import {nominalSizeReading} from '../core/engineering/nominal-size.js';
import {portCompatibility} from '../core/engineering/topofix-port-audit.js';
import {copyConnectedNetwork} from '../core/engineering/copy-connected-network.js';

const route=()=>({id:'r',spec:{size:'NPS8'},nodes:[{id:'a',x:0,y:0,z:0},{id:'b',x:1000,y:0,z:0}],segments:[{id:'s',from:'a',to:'b',kind:'PIPE'}],engineering:[]});

test('E-09: sign-first axis directions read the same as axis-first',()=>{
 assert.deepEqual(parseFittingDirection('+X'),parseFittingDirection('X+'));
 assert.deepEqual(parseFittingDirection('-y'),{x:0,y:-1,z:0});
 assert.equal(parseFittingDirection('+W'),null);
});

test('E-08: an unresolved fitting says which check failed',()=>{
 const noLength=insertPipeAttachment(route(),{id:'V',component:'VALVE',segmentId:'s',stationMm:500});
 assert.match(noLength.warning,/fitting length missing/);assert.doesNotMatch(noLength.warning,/branch/);
 const tooLong=insertPipeAttachment(route(),{id:'V',component:'VALVE',segmentId:'s',stationMm:100,length:300});
 assert.match(tooLong.warning,/not enough pipe: the 300\.0 mm fitting at station 100\.0 mm/);
 const badDir=insertPipeAttachment(route(),{id:'T',component:'TEE',segmentId:'s',stationMm:500,length:200,branchLength:100,branchDirection:'up'});
 assert.match(badDir.warning,/branch direction "up" not understood/);
 const ok=insertPipeAttachment(route(),{id:'T',component:'TEE',segmentId:'s',stationMm:500,length:200,branchLength:100,branchDirection:'+Z'});
 assert.equal(ok.warning,undefined);
});

test('E-06/E-07: a bare size number is reported as DN with its NPS',()=>{
 const r=nominalSizeReading('8');assert.equal(r.bare,true);assert.match(r.message,/read as NPS 1\/4 \(DN 8\).*Write NPS8/);
 assert.deepEqual([nominalSizeReading('NPS8').bare,nominalSizeReading('NPS8').label],[false,'NPS 8 (DN 200)']);
 assert.equal(nominalSizeReading(''),null);assert.equal(nominalSizeReading('abc'),null);
});

test('E-46: unknown mating OD names the port and the way to fix it',()=>{
 const n=[1,0,0],m=[-1,0,0],a={ownerId:'t1',type:'TEE',sourceId:'T1',role:'BRANCH_OUT',od:0,normal:n},b={ownerId:'p',type:'PIPE',sourceId:'B1',role:'EP1',od:114.3,normal:m};
 const why=portCompatibility(a,b);
 assert.match(why,/^unknown mating outside diameter: TEE T1 BRANCH_OUT has no OD/);assert.match(why,/BRANCH_OD_MM/);assert.doesNotMatch(why,/B1/);
});

test('E-39: a copied support keeps its tag with a copy suffix',()=>{
 const original={id:'r',nodes:[{id:'a',x:0,y:0,z:0},{id:'b',x:1000,y:0,z:0}],segments:[{id:'s',from:'a',to:'b',kind:'PIPE'}],
  engineering:[{id:'S-07',type:'SUPPORT',payload:{id:'S-07',routeId:'r',segmentId:'s'},anchor:{segmentId:'s',fraction:.5},lastPoint:{x:500,y:0,z:0}},
   {id:'att-1',type:'SUPPORT',payload:{id:'att-1',supportName:'S-08-C1',routeId:'r',segmentId:'s'},anchor:{segmentId:'s',fraction:.2},lastPoint:{x:200,y:0,z:0}}]};
 const out=copyConnectedNetwork({command:{dx:0,dy:2000,dz:0,copyId:'k'},originals:[original],components:[],connections:[]});
 const routes=out.routes||out.addedRoutes||out.model?.routes||Object.values(out).find(Array.isArray);
 const copied=routes.flatMap(r=>r.engineering||[]);
 assert.deepEqual(copied.map(e=>e.payload.supportName).sort(),['S-07-C1','S-08-C2']);
 assert.ok(copied.every(e=>e.id!=='S-07'));
});

import {componentTreeLabel,hostSpanLabel} from '../js/ui/engineering-readable-labels.js';
import {contextCompatibility} from '../data/catalogue/discovery.js';
test('E-34: tree rows and host spans show size, length and end points',()=>{
 const pipe={id:'route:0811cb79-bca8:seg:d1018202-aaaa',type:'PIPE',attributes:{SIZE:'NPS8'},geometry:{ep1:{x:0,y:0,z:1000},ep2:{x:3000,y:0,z:1000}}};
 assert.equal(componentTreeLabel(pipe),'PIPE · d1018202… · NPS 8 (DN 200) · 3000 mm · (0,0,1000)→(3000,0,1000)');
 assert.equal(componentTreeLabel({id:'S-07',type:'SUPPORT',attributes:{'SUPPORT-NAME':'S-07'},geometry:{origin:{x:5,y:6,z:7}}}),'SUPPORT · S-07 · at (5,6,7)');
 const route={spec:{size:'NPS6'},nodes:[{id:'a',x:0,y:0,z:0},{id:'b',x:0,y:2500,z:0}]};
 assert.equal(hostSpanLabel(route,{id:'seg-1',from:'a',to:'b'}),'PIPE seg-1 · NPS 6 (DN 150) · 2500 mm · (0,0,0)→(0,2500,0)');
});
test('E-20: an olet record cannot confirm the header size',()=>{
 const c=contextCompatibility({component:'OLET',size:'150',nominalNps:'6'},{SIZE:'NPS6'});
 assert.deepEqual(c.matches,[]);assert.match(c.unknown[0],/Header size/);
});
