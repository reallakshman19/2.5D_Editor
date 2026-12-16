// WT-01 SP-09 (E-22, E-10): cap, blind and flange flush at an open route end.
import test from 'node:test';
import assert from 'node:assert/strict';
import {editTopologyRecord} from '../editor/local-topology-command.js';
import {CommandTypes} from '../editor/command-types.js';
import {routeModelToComponents} from '../editor/route-engine-utils.js';
import {EngineeringDiagnostics} from '../core/engineering/network-diagnostics.js';

// NPS 8 run a-b-c along X; b-c is the 3 m end span.
const route=()=>({id:'r',spec:{pipeline:'L',size:'NPS8',rating:'150'},
 nodes:[{id:'a',x:0,y:0,z:0},{id:'b',x:2000,y:0,z:0},{id:'c',x:5000,y:0,z:0}],
 segments:[{id:'s1',from:'a',to:'b',kind:'PIPE'},{id:'s2',from:'b',to:'c',kind:'PIPE'}],engineering:[]});
const insert=(r,payload)=>editTopologyRecord(r,{type:CommandTypes.INSERT_PIPE_ATTACHMENT,payload:{routeId:'r',segmentId:'s2',...payload}});
const len=(r,id)=>{const s=r.segments.find(x=>x.id===id),a=r.nodes.find(n=>n.id===s.from),b=r.nodes.find(n=>n.id===s.to);return Math.hypot(b.x-a.x,b.y-a.y,b.z-a.z);};
const openEnds=async r=>{const d=new EngineeringDiagnostics();d.updateRoute(r);const out=await d.result();return out.rows.filter(x=>x.code==='OPEN_END').map(x=>x.entityId);};

test('SP-09: a cap sits flush at the open end; the pipe is cut back by its length; the end is closed',async()=>{
 const before=await openEnds(route());assert.ok(before.includes('c'));
 const {route:r,warnings}=insert(route(),{endFitting:'CAP',nodeId:'c',length:178,id:'CAP1'});
 const cap=r.engineering.find(e=>e.id==='CAP1');
 assert.ok(cap,'placed: '+warnings.join('; '));assert.equal(cap.geometryStatus,'CLOSED_END');assert.equal(cap.warning,undefined);
 assert.ok(Math.abs(len(r,'s2')-(3000-178))<1e-6,'pipe cut back');
 assert.equal(r.nodes.some(n=>n.id==='c'),false,'old end node removed');
 const comp=routeModelToComponents([r]).find(c=>c.metadata?.source?.attachmentId==='CAP1'||c.id.includes('CAP1'));
 assert.ok(comp,'cap projected');assert.equal(comp.type,'CAP');
 assert.ok(Math.abs(comp.geometry.ep2.x-5000)<1e-6,'cap back face at the old end');
 const after=await openEnds(r);assert.equal(after.length,before.length-1,'one open end fewer');
});

test('SP-09: a blind flange closes the end with its thickness',()=>{
 const {route:r}=insert(route(),{endFitting:'BLIND',nodeId:'c',length:35,id:'BL1'});
 const bl=r.engineering.find(e=>e.id==='BL1');
 assert.equal(bl.type,'FLANGE');assert.equal(bl.payload.subtype,'BLIND');assert.equal(bl.closure.kind,'BLIND_INLET');
 assert.ok(Math.abs(len(r,'s2')-2965)<1e-6);
});

test('SP-09: a weld-neck flange at a nozzle end keeps the end node (and its link); flange runs from the cut pipe to it',()=>{
 const {route:r,warnings}=insert(route(),{endFitting:'FLANGE',subtype:'WN',nodeId:'c',length:102,id:'F1',protectedPorts:['c']});
 const f=r.engineering.find(e=>e.id==='F1');
 assert.ok(f,'placed: '+warnings.join('; '));assert.equal(f.ports.runOut,'c');
 assert.ok(r.nodes.some(n=>n.id==='c'),'end node kept');assert.equal(r.nodes.at(-1).id,'c','still the last node');
 assert.ok(Math.abs(len(r,'s2')-2898)<1e-6);
 const comp=routeModelToComponents([r]).find(c=>c.type==='FLANGE');assert.ok(comp);assert.equal(comp.metadata?.warnings?.length??0,0);
});

test('SP-09: a cap is refused at a connected end, and at a node that is not an open end',()=>{
 const linked=insert(route(),{endFitting:'CAP',nodeId:'c',length:178,protectedPorts:['c']});
 assert.equal(linked.route.engineering.length,0);assert.match(linked.warnings[0],/connected or locked/);
 const mid=insert(route(),{endFitting:'CAP',nodeId:'b',length:178});
 assert.equal(mid.route.engineering.length,0);assert.match(mid.warnings[0],/not an open route end/);
 const short=insert(route(),{endFitting:'CAP',nodeId:'c',length:3500});
 assert.match(short.warnings[0],/not enough pipe/);
});

test('SP-09: a nozzle anchor at the end stays on the end node behind the flange; a cap there is refused',()=>{
 const withAnchor=()=>{const r=route();r.engineering=[{id:'N1',type:'SUPPORT',payload:{supportType:'ANCHOR'},anchor:{segmentId:'s2',fraction:1},restraints:{}}];return r;};
 const {route:r}=insert(withAnchor(),{endFitting:'FLANGE',nodeId:'c',length:102,id:'F1'});
 const a=r.engineering.find(e=>e.id==='N1');
 assert.equal(a.anchor,null);assert.deepEqual(a.ports,{runIn:'c'});assert.equal(a.warning,undefined);
 const comp=routeModelToComponents([r]).find(c=>!['PIPE','FLANGE'].includes(c.type));
 assert.ok(Math.abs(comp.geometry.origin.x-5000)<1e-6,'anchor still at the nozzle face');
 return openEnds(r).then(open=>{assert.equal(open.includes('c'),false,'anchored nozzle end not open');
 const cap=insert(withAnchor(),{endFitting:'CAP',nodeId:'c',length:102});
 assert.equal(cap.route.engineering.length,1);assert.match(cap.warnings[0],/support sits at route end/);});
});
