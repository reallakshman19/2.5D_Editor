import test from 'node:test';
import assert from 'node:assert/strict';
import {pcfComponentsToCeg} from '../formats/pcf/pcf-to-ceg.js';
import {cegToUxmlXml} from '../formats/uxml/ceg-uxml-writer.js';
import {nativeDimensions} from '../formats/uxml/native-dimension-publication.js';
import {fromUxmlXml,toCanonicalGeometry} from '../vendor/pipe-component-data/src/index.js';
const p=(x,y=0,z=0)=>({x,y,z});
const pipe=(id,a,b)=>({id,type:'PIPE',geometry:{ep1:a,ep2:b,bore:200,odMm:219.1,wallThicknessMm:8.18},attributes:{'MATERIAL-DENSITY-KG-M3':7850}});
const make=items=>pcfComponentsToCeg(items,{graphOnly:true}).graph;
const publish=g=>fromUxmlXml(cegToUxmlXml(g));
const near=(a,b,tol=1e-6)=>assert.ok(Math.abs(a-b)<=tol,a+' != '+b);
const anchor=(g,id,role)=>g.components[id].anchorIds.find(k=>g.anchors[k].role===role);
const bend=(id='E',attrs={})=>({id,type:'ELBOW',geometry:{ep1:p(1000),cp:p(1300),ep2:p(1300,300),odMm:219.1,wallThicknessMm:8.18,bore:200},attributes:{WEIGHT:12,...attrs}});
const outlet=()=>({id:'O',type:'OLET',geometry:{ep1:p(500,109.55),ep2:p(500,159.55),bore:50,odMm:60.3,wallThicknessMm:3.91},attributes:{'ENGINEERING-OUTLET-PROFILE':'AUTHORED_STRAIGHT_BORE',WEIGHT:1.2}});
test('CF1 actual UXML reader uses physical ID and one installed pipe mass basis',()=>{
 const g=make([pipe('P',p(0),p(1000))]),old=g.components.P,stale={...g,components:{P:{...old,derived:{...old.derived,dimensions:{odMm:100,wallMm:1,boreMm:98,weightKg:500,weightKgPerM:900}}}}};
 const raw=publish(stale),result=toCanonicalGeometry(raw,{fluidDensityKgM3:0});near(raw.components[0].derived.dimensions.boreMm,202.74);near(result.segments[0].metalMass_kg,Math.PI/4*(219.1**2-202.74**2)*1e-6*7850,0.001);assert.equal(result.segments[0].componentWeight_kg,0);
});
test('CF2 live fitting weight suppresses historical density and per-metre mass',()=>{
 const g=make([bend()]),old=g.components.E,stale={...g,components:{E:{...old,derived:{...old.derived,dimensions:{materialDensityKgM3:7850,weightKgPerM:99,weightKg:9}}}}};
 const raw=publish(stale),result=toCanonicalGeometry(raw,{fluidDensityKgM3:0});assert.equal(result.segments[0].totalMass_kg,12);assert.equal(result.segments[0].metalMass_kg,0);
});
test('CF3 actual elbow arc length and both pipe mating links reach native reader',()=>{
 const g=make([pipe('A',p(0),p(1000)),bend(),pipe('B',p(1300,300),p(1300,1300))]);
 const linked={...g,topologyLinks:[{anchorIds:[anchor(g,'A','EP2'),anchor(g,'E','EP1')]},{anchorIds:[anchor(g,'E','EP2'),anchor(g,'B','EP1')]}]};
 const raw=publish(linked),e=raw.components.find(c=>c.id==='E'),result=toCanonicalGeometry(raw,{fluidDensityKgM3:0});
 near(e.derived.dimensions.centerlineRadiusMm,300);near(result.segments.find(s=>s.componentId==='E').length_mm,150*Math.PI,0.001);
 const ports=raw.ports.filter(x=>x.componentId==='E');assert.equal(ports.length,2);for(const x of ports)assert.equal(raw.ports.find(q=>q.id===x.connectsTo)?.connectsTo,x.id);
});
test('CF4 two-face authored outlet publishes real branch segment and reciprocal drain connection',()=>{
 const g=make([outlet(),pipe('D',p(500,159.55),p(500,1159.55))]),linked={...g,topologyLinks:[{anchorIds:[anchor(g,'O','EP2'),anchor(g,'D','EP1')]}]};
 const raw=publish(linked),o=raw.components.find(c=>c.id==='O'),ports=raw.ports.filter(x=>x.componentId==='O');assert.equal(ports.length,2);assert.equal(o.segmentIds.length,1);near(raw.segments.find(s=>s.componentId==='O').length,50);
 const face=ports.find(x=>x.role==='OLET_BRANCH_OUT'),root=ports.find(x=>x.role==='OLET_HEADER_TAP');assert.equal(raw.ports.find(x=>x.id===face.connectsTo)?.connectsTo,face.id);assert.equal(root.connectsTo,'ENDPOINT');assert.ok(o.diagnostics.some(x=>x.code==='ENGINEERING_OLET_HOST_INCIDENCE'));
});
test('CF5 visual corner stays unresolved and is not upgraded to a physical arc',()=>{
 const raw=publish(make([bend('V',{PREV_SEGMENT_ID:'a',NEXT_SEGMENT_ID:'b'})]));const e=raw.components[0];assert.equal(e.derived.dimensions.arcLengthMm,undefined);assert.ok(e.diagnostics.some(x=>x.code==='ENGINEERING_PREVIEW_BEND'));
});
test('GF1 partial changed dimensions cannot reuse stale bore or per-metre weight',()=>{
 assert.deepEqual(nativeDimensions('PIPE',{odMm:168.3},{},{odMm:219.1,wallMm:8.18,wallThicknessMm:8.18,boreMm:202.74,weightKgPerM:42.55}),{odMm:168.3});
 assert.deepEqual(nativeDimensions('PIPE',{}, {},{odMm:219.1,wallMm:8.18,boreMm:202.74}),{odMm:219.1,wallMm:8.18,boreMm:202.74});
});
test('GF2 source graph unchanged; repeated native publication does not create extra outlet ports',()=>{
 const g=make([outlet()]),before=structuredClone(g);for(let i=0;i<2;i++){const raw=publish(g);assert.equal(raw.ports.length,2);assert.equal(raw.segments.length,1);}assert.deepEqual(g,before);
});
