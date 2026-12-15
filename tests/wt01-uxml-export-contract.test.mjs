// WT-01 walkthrough findings E-47, E-50, E-51: UXML export contract for
// analysis readers (PipeComponentData, Simplified 3D Calc).
import test from 'node:test';
import assert from 'node:assert/strict';
import {parseBore,nominalSizeToDn} from '../editor/route-engine-utils.js';
import {nativeDimensions} from '../formats/uxml/native-dimension-publication.js';
import {readNativeSourceMetadata,writeNativeSourceMetadata} from '../formats/uxml/native-source-metadata.js';
import {toCanonicalGeometry} from '../vendor/pipe-component-data/src/index.js';

test('E-47 NPS sizes convert to DN bore instead of the 25 mm floor',()=>{
 const cases={'NPS8':200,'NPS 6':150,'NPS4':100,'NPS2':50,'NPS 1-1/2':40,'1/2"':15,'8"':200,'NPS 3/4':20,'DN200':200,'NPS 24':600};
 for(const [size,dn] of Object.entries(cases))assert.equal(parseBore({size}),dn,size);
 // Plain numbers keep their previous meaning (already DN/mm), including the floor.
 assert.equal(parseBore({size:'200'}),200);assert.equal(parseBore({size:'10'}),25);assert.equal(parseBore({}),100);
 assert.equal(nominalSizeToDn('200'),null);assert.equal(nominalSizeToDn('abc'),null);
});

test('E-50 export publishes the PCD Derived.dimensions contract',()=>{
 const pipe=nativeDimensions('PIPE',{odMm:219.1,wallThicknessMm:8.18},{'MATERIAL-DENSITY-KG-M3':7850});
 assert.deepEqual(pipe,{odMm:219.1,wallMm:8.18,wallThicknessMm:8.18,boreMm:202.74,materialDensityKgM3:7850});
 const tee=nativeDimensions('TEE',{odMm:219.1,wallThicknessMm:8.18},{'MATERIAL-DENSITY-KG-M3':7850,WEIGHT:'16'});
 assert.equal(tee.weightKg,16);assert.equal(Object.hasOwn(tee,'materialDensityKgM3'),false,'fitting mass must not be counted twice');
 assert.deepEqual(nativeDimensions('ELBOW',{},{}),{},'unknown stays absent');
 // PCD reads the published contract: 1 m of NPS 8 Sch 40 = 42.55 kg/m steel.
 const graph={components:[{id:'p',type:'PIPE',bore:200,derived:{dimensions:pipe}}],segments:[{id:'s',componentId:'p',type:'PIPE_AXIS',length:1000}],anchors:[],supports:[]};
 const g=toCanonicalGeometry(graph,{fluidDensityKgM3:0});
 assert.ok(Math.abs(g.segments[0].metalMass_kg-42.55)<0.1,'metal mass '+g.segments[0].metalMass_kg);
 assert.equal(g.segments[0].pipe.outerDiameter_mm,219.1);
});

test('E-51 a support with REST + GUIDE keeps both restraints through UXML',()=>{
 const rows=[{kind:'REST',frame:'GLOBAL',direction:'Z',unilateral:true,gap:null,stiffness:null},{kind:'GUIDE',frame:'PIPE',direction:'LATERAL',unilateral:false,gap:3,stiffness:null}];
 const support={id:'S-05:SUPPORT',componentId:'S-05',restraint:{}};
 writeNativeSourceMetadata({anchors:[],supports:[support]},{anchors:{},components:{'S-05':{id:'S-05',type:'SUPPORT',attributes:{'ENGINEERING-RESTRAINTS':JSON.stringify(rows)}}}});
 assert.equal(support.restraint.kind,'REST');assert.equal(support.restraint.direction,'Z');
 assert.deepEqual(support.restraint.additionalRestraints,[rows[1]]);
 // Editor re-import rebuilds both rows when the source carries no attribute.
 const c={id:'S-05',type:'SUPPORT',attributes:{}};
 readNativeSourceMetadata({anchors:[],supports:[{...support,supportKind:'REST'}]},{anchors:{},components:{'S-05':c}});
 assert.deepEqual(JSON.parse(c.attributes['ENGINEERING-RESTRAINTS']),rows);
 // A single row is published exactly as before.
 const one={componentId:'S-02',restraint:{}};
 writeNativeSourceMetadata({anchors:[],supports:[one]},{anchors:{},components:{'S-02':{id:'S-02',type:'SUPPORT',attributes:{'ENGINEERING-RESTRAINTS':JSON.stringify([rows[1]])}}}});
 assert.deepEqual(one.restraint,rows[1]);
});
