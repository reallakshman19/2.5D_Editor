// WT-01 SP-01 (E-48): derived elbows are wired into the exported topology.
import test from 'node:test';
import assert from 'node:assert/strict';
import {buildEngineeringExportGraph} from '../formats/engineering/export-graph.js';
import {prepareNativeUxmlAdapter} from '../formats/uxml/ceg-uxml-writer.js';
import {routeModelToComponents} from '../editor/route-engine-utils.js';

const model=()=>({routes:[{id:'r',spec:{size:'NPS8',odMm:219.1,wallThicknessMm:8.18,materialDensityKgM3:7850,bendRadiusMm:250},
 nodes:[{id:'a',x:0,y:0,z:0},{id:'b',x:3000,y:0,z:0},{id:'c',x:3000,y:2000,z:0}],
 segments:[{id:'s1',from:'a',to:'b',kind:'PIPE'},{id:'s2',from:'b',to:'c',kind:'PIPE'}]}],components:[],guides:[]});
const dist=(p,q)=>Math.hypot(p.x-q.x,p.y-q.y,p.z-q.z);

test('SP-01: the elbow carries size, bend radius and angle; the live model is not trimmed',()=>{
 const live=routeModelToComponents(model().routes);
 const elbow=live.find(c=>c.type==='ELBOW'),pipe=live.find(c=>c.attributes.SEGMENT_ID==='s1');
 // Live model: a schematic corner carries no section (the pipes run to the corner).
 assert.equal(elbow.geometry.odMm,undefined);assert.equal(elbow.attributes.ANGLE,'90');assert.equal(elbow.geometry.bendRadiusMm,250);
 assert.deepEqual(pipe.geometry.ep2,{x:3000,y:0,z:0},'editor geometry keeps the corner');
 const exported=routeModelToComponents(model().routes,[],[],null,{trimAtElbows:true});
 const p1=exported.find(c=>c.attributes.SEGMENT_ID==='s1'),p2=exported.find(c=>c.attributes.SEGMENT_ID==='s2'),e=exported.find(c=>c.type==='ELBOW');
 assert.equal(e.geometry.odMm,219.1);assert.equal(e.geometry.wallThicknessMm,8.18);
 assert.ok(dist(p1.geometry.ep2,e.geometry.ep1)<1e-9&&dist(p2.geometry.ep1,e.geometry.ep2)<1e-9,'pipes end at the tangent points');
 // Length along the run: trimmed pipe + elbow tangent leg = original leg.
 assert.ok(Math.abs(dist(p1.geometry.ep1,p1.geometry.ep2)+dist(e.geometry.ep1,e.geometry.cp)-3000)<1e-9);
 assert.ok(Math.abs(dist(p2.geometry.ep1,p2.geometry.ep2)+dist(e.geometry.cp,e.geometry.ep2)-2000)<1e-9);
});

test('SP-01: export wires pipe -> elbow -> pipe and the pipes no longer meet directly',()=>{
 const graph=buildEngineeringExportGraph({model:model()});
 const owner=id=>{const a=graph.anchors[id];return Object.values(graph.components).find(c=>c.anchorIds.includes(id))?.type+':'+a.role;};
 const links=graph.topologyLinks.map(l=>l.anchorIds.map(owner).sort().join('+'));
 assert.ok(links.includes('ELBOW:EP1+PIPE:EP2'),links.join(' | '));
 assert.ok(links.includes('ELBOW:EP2+PIPE:EP1'),links.join(' | '));
 assert.ok(!links.some(l=>l==='PIPE:EP1+PIPE:EP2'||l.split('+').length>2),'no pipe-to-pipe or four-way corner link: '+links.join(' | '));
 const adapter=prepareNativeUxmlAdapter(graph),ports=adapter.ports||[];
 const elbowId=adapter.components.find(c=>c.type==='ELBOW').id,elbowPorts=ports.filter(p=>p.componentId===elbowId);
 assert.equal(elbowPorts.length,2);
 assert.ok(elbowPorts.every(p=>p.connectsTo&&ports.find(q=>q.id===p.connectsTo)?.componentId!==elbowId),'both elbow ports connect to a pipe');
 const dims=adapter.components.find(c=>c.type==='ELBOW').derived?.dimensions||{};
 assert.equal(dims.odMm,219.1);assert.equal(dims.wallMm,8.18);assert.equal(dims.bendRadiusMm,250);assert.equal(dims.angleDeg,90);
 // Steel along the arc: 42.55 kg/m x (250 x pi/2) mm = 16.7 kg.
 assert.equal(dims.weightBasis,'ARC_ESTIMATE');assert.ok(Math.abs(dims.weightKg-16.71)<0.05,'elbow mass '+dims.weightKg);
});

test('SP-01: live quantities count the bend steel once (pipes to the corner, elbow without section)',async()=>{
 const {componentQuantities}=await import('../core/engineering/engineering-quantities.js');
 const live=routeModelToComponents(model().routes),elbow=live.find(c=>c.type==='ELBOW');
 assert.equal(componentQuantities(elbow).metalVolumeM3,null);
});

test('SP-01: no explicit radius means visual overlay only, no fabricated physical mass or trimmed pipe',()=>{const m=model();m.routes[0].spec={size:'NPS8',odMm:219.1,wallThicknessMm:8.18,materialDensityKgM3:7850};const graph=buildEngineeringExportGraph({model:m}),adapter=prepareNativeUxmlAdapter(graph),e=adapter.components.find(c=>c.type==='ELBOW');assert.equal(e.derived.engineeringGeometryStatus,'VISUAL_CORNER_ONLY');assert.equal(e.segmentIds.length,0);assert.equal(adapter.segments.filter(s=>s.componentId===e.id).length,0);assert.ok(adapter.anchors.some(a=>a.componentId==='route:r:seg:s1'&&a.role==='EP2'&&a.point.x===3000));});
test('SP-01: do not trim occupied spans, external corner links or impossible radius',()=>{for(const mode of ['attachment','connection','large']){const m=model(),r=m.routes[0];if(mode==='attachment')r.engineering=[{id:'support',type:'SUPPORT',payload:{id:'support',component:'SUPPORT'},anchor:{segmentId:'s1',fraction:.5},lastPoint:{x:1500,y:0,z:0}}];if(mode==='connection')m.connections=[{id:'join',a:{routeId:'r',nodeId:'b'},b:{routeId:'missing',nodeId:'x'}}];if(mode==='large')r.spec.bendRadiusMm=5000;const a=prepareNativeUxmlAdapter(buildEngineeringExportGraph({model:m})),e=a.components.find(c=>c.type==='ELBOW');assert.equal(e.segmentIds.length,0,mode);}});
