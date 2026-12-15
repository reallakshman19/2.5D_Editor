import test from 'node:test';
import assert from 'node:assert/strict';
import {cegToUxmlXml} from '../formats/uxml/ceg-uxml-writer.js';
import {fromUxmlXml,toCanonicalGeometry} from '../vendor/pipe-component-data/src/index.js';
import {hostedGraph,elbowGraph} from './p8-native-topology-fixture.mjs';
const publish=g=>fromUxmlXml(cegToUxmlXml(g)),get=(raw,id)=>raw.components.find(x=>x.id===id),relation=raw=>get(raw,'O').derived.engineeringOutletHost;
const changeGeometry=(g,id,changes)=>{const c=g.components[id];return {...g,components:{...g.components,[id]:{...c,derived:{...c.derived,engineeringGeometry:{...c.derived.engineeringGeometry,...changes}}}}};};
test('CF1 visual overlay preserves corner and pipe length but has no second mass segment or false open ports',()=>{
 const raw=publish(elbowGraph(true)),e=get(raw,'E'),analysis=toCanonicalGeometry(raw,{fluidDensityKgM3:0});
 assert.equal(e.derived.engineeringGeometryStatus,'VISUAL_CORNER_ONLY');assert.equal(e.segmentIds.length,0);assert.equal(e.portIds.length,0);assert.equal(raw.anchors.filter(a=>a.componentId==='E').length,3);
 assert.equal(analysis.segments.length,2);assert.equal(analysis.segments.reduce((n,s)=>n+s.length_mm,0),2600);
});
test('CF2 physical elbow retains two mates and developed length',()=>{
 const raw=publish(elbowGraph()),e=get(raw,'E');assert.equal(e.portIds.length,2);assert.equal(e.segmentIds.length,1);
 assert.ok(Math.abs(e.derived.dimensions.arcLengthMm-150*Math.PI)<1e-6);for(const port of raw.ports.filter(x=>x.componentId==='E'))assert.equal(raw.ports.find(x=>x.id===port.connectsTo)?.connectsTo,port.id);
});
test('CF3 actual UXML host incidence references one real host segment and a physical outlet root',()=>{
 const raw=publish(hostedGraph()),j=relation(raw),host=get(raw,'H');assert.equal(get(raw,'O').derived.engineeringOutletHostStatus,'EXPLICIT_ENGINEERING');assert.equal(j.hostComponentId,'H');assert.equal(j.hostSegmentId,host.segmentIds[0]);assert.equal(j.stationMm,500);assert.equal(j.fraction,.5);assert.deepEqual(j.centerlinePointMm,{x:500,y:0,z:0});
 assert.equal(host.segmentIds.length,1);assert.equal(raw.ports.filter(p=>p.componentId==='H').length,2);assert.equal(raw.anchors.find(a=>a.id===j.rootAnchorId).point.y,109.55);
 const face=raw.ports.find(p=>p.anchorId===j.outletFaceAnchorId);assert.equal(raw.ports.find(p=>p.id===face.connectsTo)?.componentId,'D');
});
test('CF4 stale or moved outlet face, missing host dimensions and one-sided joint cannot publish a host relation',()=>{
 const g=hostedGraph(),c=g.components.O,id=c.anchorIds.find(k=>g.anchors[k].role==='EP2'),a=g.anchors[id];
 const moved={...g,anchors:{...g.anchors,[id]:{...a,point:{...a.point,y:a.point.y+1}}}};
 for(const bad of [moved,changeGeometry(g,'H',{wallThicknessMm:9}),changeGeometry(g,'H',{equipmentJoint:null}),changeGeometry(g,'O',{wallThicknessMm:5})])assert.equal(relation(publish(bad)),undefined);
});
test('CF5 coincident second pipe cannot steal the explicitly authored host',()=>{
 const raw=publish(hostedGraph({coincident:true}));assert.equal(relation(raw).hostComponentId,'H');assert.equal(raw.ports.filter(p=>p.componentId==='H2').length,2);
});
test('GF1 repeated native publication preserves source and never splits host mass',()=>{
 const g=hostedGraph(),before=structuredClone(g);for(let i=0;i<3;i++){const raw=publish(g);assert.deepEqual(relation(raw).centerlinePointMm,{x:500,y:0,z:0});assert.equal(raw.segments.filter(s=>s.componentId==='H').length,1);}assert.deepEqual(g,before);
});
test('GF2 unresolved outlet remains a real editable component, never a fabricated host connection',()=>{
 const g=hostedGraph(),bad=changeGeometry(g,'O',{equipmentJoint:null}),raw=publish(bad);assert.equal(relation(raw),undefined);assert.equal(get(raw,'O').derived.engineeringOutletHostStatus,'UNRESOLVED');assert.equal(get(raw,'O').portIds.length,2);assert.equal(raw.ports.find(p=>p.role==='OLET_HEADER_TAP').connectsTo,'ENDPOINT');
});

test('GF3 native namespace rewrites all explicit host relation IDs',()=>{const raw=fromUxmlXml(cegToUxmlXml(hostedGraph()),{idNamespace:'P8'}),o=raw.components.find(c=>c.type==='OLET'),j=o.derived.engineeringOutletHost;assert.equal(j.outletComponentId,o.id);assert.equal(j.hostComponentId,'P8:H');assert.ok(raw.segments.some(s=>s.id===j.hostSegmentId&&s.componentId===j.hostComponentId));for(const k of ['hostStartAnchorId','hostEndAnchorId','rootAnchorId','outletFaceAnchorId'])assert.ok(raw.anchors.some(a=>a.id===j[k]),k);});
