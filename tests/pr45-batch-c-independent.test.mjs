import test from 'node:test';
import assert from 'node:assert/strict';
import {npsToDn,parseBore} from '../editor/route-engine-utils.js';
import {nativeDimensions} from '../formats/uxml/native-dimension-publication.js';
import {readNativeSourceMetadata,writeNativeSourceMetadata} from '../formats/uxml/native-source-metadata.js';
import {toCanonicalGeometry} from '../vendor/pipe-component-data/src/index.js';
test('CF4 independent annulus mass on four physical pipe sections',()=>{
 for(const [od,t,rho,L] of [[219.1,8.18,7850,1000],[60.3,3.91,7850,2500],[114.3,6.02,8000,1800],[323.9,9.53,7850,6000]]){
  const dimensions=nativeDimensions('PIPE',{odMm:od,wallThicknessMm:t},{'MATERIAL-DENSITY-KG-M3':rho});
  const graph={components:[{id:'p',type:'PIPE',bore:od-2*t,derived:{dimensions}}],segments:[{id:'s',componentId:'p',type:'PIPE_AXIS',length:L}],anchors:[],supports:[]};
  const actual=toCanonicalGeometry(graph,{fluidDensityKgM3:0}).segments[0].metalMass_kg;
  const expected=Math.PI*t*(od-t)*L*rho*1e-9;
  console.log(JSON.stringify({od,t,rho,L,actual,expected,absoluteErrorKg:Math.abs(actual-expected)}));
  assert.equal(actual,Math.round(expected*1e6)/1e6,`Published six-decimal mass: ${actual} vs ${expected}`);
 }
});
test('CF5 fourteen tabulated nominal sizes and explicit DN remain distinct from actual OD',()=>{
 for(const [n,d] of [[.125,6],[.25,8],[.375,10],[.5,15],[.75,20],[1,25],[1.25,32],[1.5,40],[2,50],[2.5,65],[3,80],[3.5,90],[4,100],[12,300]]){assert.equal(npsToDn(n),d);assert.equal(parseBore({size:'DN'+d}),d);}
});
test('GF1 unknown dimensional data is not synthesized',()=>{
 for(const type of ['PIPE','TEE','ELBOW','VALVE'])assert.deepEqual(nativeDimensions(type,{odMm:null,wallThicknessMm:''},{'MATERIAL-DENSITY-KG-M3':null,WEIGHT:''}),{});
});
test('GF2 repeated native restraint publication preserves row order and edited anchor evidence',()=>{
 const rows=[{kind:'REST',frame:'GLOBAL',direction:'Z'},{kind:'GUIDE',frame:'PIPE',direction:'LATERAL',gap:3},{kind:'STOP',frame:'PIPE',direction:'AXIAL',gap:2}];
 let attributes={'ENGINEERING-RESTRAINTS':JSON.stringify(rows)};
 for(let i=0;i<10;i++){
  const adapter={anchors:[],supports:[{componentId:'s',restraint:{}}]},graph={anchors:{},components:{s:{type:'SUPPORT',attributes}}};
  writeNativeSourceMetadata(adapter,graph);attributes={};readNativeSourceMetadata(adapter,{anchors:{},components:{s:{type:'SUPPORT',attributes}}});assert.deepEqual(JSON.parse(attributes['ENGINEERING-RESTRAINTS']),rows);
 }
 const adapter={anchors:[{id:'a',point:{x:1,y:2,z:4}}],supports:[]};writeNativeSourceMetadata(adapter,{anchors:{a:{uxmlSource:{point:{x:1,y:2,z:3},confidence:'SOURCE'}}},components:{}});assert.equal(adapter.anchors[0].confidence,'EXPLICIT_ENGINEERING');assert.equal(adapter.anchors[0].derivationMethod,'EDITED_CEG_ANCHOR');
});
