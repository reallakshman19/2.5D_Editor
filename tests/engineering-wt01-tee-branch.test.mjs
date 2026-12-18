// WT-01 SP-03 (E-26, E-42, E-52): a tee with a branch size but no catalogue record gets its
// branch OD from ASME B36.10M, so TopoFix can join the branch line and the export links it.
import test from 'node:test';
import assert from 'node:assert/strict';
import {nominalOutsideDiameterMm} from '../core/engineering/nominal-size.js';
import {inspectTopoFix} from '../core/engineering/topofix-port-audit.js';
import {prepareTopoFix} from '../core/engineering/topofix-repair.js';
import {buildEngineeringExportGraph} from '../formats/engineering/export-graph.js';

const model=()=>({components:[],guides:[],connections:[],routes:[
 {id:'run',spec:{pipeline:'HDR',size:'NPS6',odMm:168.3,wallThicknessMm:7.11},
  nodes:[{id:'a',x:0,y:0,z:0},{id:'ti',x:857,y:0,z:0},{id:'to',x:1143,y:0,z:0},{id:'b',x:2000,y:0,z:0},{id:'tb',x:1000,y:130,z:0}],
  segments:[{id:'s1',from:'a',to:'ti',kind:'PIPE'},{id:'s2',from:'to',to:'b',kind:'PIPE'}],
  engineering:[{id:'T1',type:'TEE',payload:{component:'TEE',length:'286',branchLength:'130',branchSize:'NPS4',branchDirection:'Y+'},anchor:null,lastPoint:{x:1000,y:0,z:0},
   ports:{runIn:'ti',runOut:'to',branch:'tb'},branchDirection:{x:0,y:1,z:0}}]},
 {id:'branch',spec:{pipeline:'B2',size:'NPS4',odMm:114.3,wallThicknessMm:6.02},
  nodes:[{id:'c',x:1000,y:130,z:0},{id:'d',x:1000,y:1500,z:0}],segments:[{id:'s3',from:'c',to:'d',kind:'PIPE'}]}]});

test('SP-03: NPS outside diameters (ASME B36.10M)',()=>{
 assert.equal(nominalOutsideDiameterMm('NPS4'),114.3);assert.equal(nominalOutsideDiameterMm('NPS 6'),168.3);
 assert.equal(nominalOutsideDiameterMm('8"'),219.1);assert.equal(nominalOutsideDiameterMm('NPS 1-1/2'),48.3);
 assert.equal(nominalOutsideDiameterMm('DN100'),114.3);assert.equal(nominalOutsideDiameterMm('abc'),null);
});

test('SP-03: the branch on an unrecorded tee is a TopoFix candidate and exports linked',()=>{
 const m=model(),report=inspectTopoFix(m,1);
 const row=report.findings.find(f=>[f.aType,f.bType].includes('TEE')&&[f.aType,f.bType].includes('PIPE'));
 assert.ok(row,'tee/pipe pair found');assert.equal(row.status,'CANDIDATE',row.reason||'');
 assert.ok(report.eligible.some(f=>f.id===row.id),'eligible for repair');
 const r=prepareTopoFix({command:{type:'topoFixClose',findingId:row.id,limitMm:1,connectionId:'join-1'},originals:m.routes,components:[],connections:[]});
 assert.equal(r.connections.length,1,JSON.stringify(r.warnings));
 const g=buildEngineeringExportGraph({model:{...m,connections:r.connections}});
 const tee=Object.values(g.components).find(c=>c.type==='TEE'),pipe=Object.values(g.components).find(c=>c.attributes?.SEGMENT_ID==='s3');
 const bo=tee.anchorIds.find(id=>g.anchors[id].role==='BRANCH_OUT'),ep1=pipe.anchorIds.find(id=>g.anchors[id].role==='EP1');
 assert.ok(g.topologyLinks.some(l=>l.anchorIds.includes(bo)&&l.anchorIds.includes(ep1)),'BRANCH_OUT linked to the branch EP1');
 assert.equal(tee.derived.branchBore,100);assert.equal(tee.derived.engineeringGeometry.branchOdMm,114.3);
});

test('SP-03: a typed branch OD wins over the table',()=>{
 const m=model();m.routes[0].engineering[0].payload.branchOdMm=115;
 const g=buildEngineeringExportGraph({model:m});
 assert.equal(Object.values(g.components).find(c=>c.type==='TEE').derived.engineeringGeometry.branchOdMm,115);
});

test('TopoFix closes a coaxial gap between separate routes with the default pipeline label',()=>{
 const route=(id,start,end)=>({id,spec:{pipeline:'ROUTE-AUTHORED',size:'NPS4',odMm:114.3,wallThicknessMm:6.02},nodes:[{id:'from',x:start,y:0,z:0},{id:'to',x:end,y:0,z:0}],segments:[{id:'pipe',kind:'PIPE',from:'from',to:'to'}]});
 const m={routes:[route('upstream',0,1000),route('downstream',1001.5,2000)],components:[],connections:[]};
 const candidates=inspectTopoFix(m,2).eligible;
 assert.equal(candidates.length,1);
 assert.equal(candidates[0].gapMm,1.5);
 const command={type:'topoFixClose',findingId:candidates[0].id,limitMm:2,connectionId:'closed-gap'};
 const closed=prepareTopoFix({command,originals:m.routes,components:m.components,connections:m.connections});
 assert.equal(closed.connections.length,1,JSON.stringify(closed.warnings));
 assert.equal(inspectTopoFix({...m,routes:closed.routes,connections:closed.connections},2).eligible.length,0);
});
