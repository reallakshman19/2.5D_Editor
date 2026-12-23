import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {buildExportScene} from '../js/vendor/buildExportScene.js';
import {scenePoint} from '../core/engineering/scene-axes.js';
import {pcfComponentsToCeg} from '../formats/pcf/pcf-to-ceg.js';
import {writeEngineeringPcf} from '../formats/pcf/engineering-pcf-writer.js';
import {cegToGltf} from '../formats/gltf/ceg-to-gltf.js';
import {gltfToCeg} from '../formats/gltf/gltf-to-ceg.js';
const log={info(){},warn(){},error(code,d){throw Error(code+' '+d.message);}};
const p=(x,y,z,bore=100)=>({x,y,z,bore});
const scene=components=>{const s=buildExportScene({components},log);s.updateMatrixWorld(true);return id=>s.getObjectByName(id);};
const box=mesh=>new THREE.Box3().setFromObject(mesh);
const near=(a,b,tol=5e-5)=>{for(const k of ['x','y','z'])assert.ok(Math.abs(a[k]-b[k])<=tol,k+': '+a[k]+' vs '+b[k]);};

test('DEF-001 exported meshes are in glTF metres, Y up, at the scene-axes position',()=>{
 const get=scene([
  {id:'east',type:'PIPE',bore:150,ep1:p(0,0,1000,150),ep2:p(1000,0,1000,150)},
  {id:'north',type:'PIPE',bore:150,ep1:p(0,0,0,150),ep2:p(0,2000,0,150)},
  {id:'skew',type:'PIPE',bore:150,ep1:p(100,200,300,150),ep2:p(1100,2200,2300,150)},
  {id:'valve',type:'VALVE',bore:100,ep1:p(0,500,0),ep2:p(300,500,0)},
  {id:'elbow',type:'ELBOW',bore:100,ep1:p(0,0,0),ep2:p(150,150,0),cp:p(150,0,0)},
  {id:'support',type:'SUPPORT',bore:100,cp:p(400,500,600)},
 ]);
 near(box(get('east')).getCenter(new THREE.Vector3()),{x:.5,y:1,z:0});
 const size=box(get('east')).getSize(new THREE.Vector3());assert.ok(Math.abs(size.x-1)<1e-6&&Math.abs(size.y-.15)<1e-6);
 near(box(get('north')).getCenter(new THREE.Vector3()),{x:0,y:0,z:-1});
 near(box(get('skew')).getCenter(new THREE.Vector3()),scenePoint({x:600,y:1200,z:1300}));
 near(get('valve').getWorldPosition(new THREE.Vector3()),scenePoint({x:150,y:500,z:0}));
 near(get('elbow').getWorldPosition(new THREE.Vector3()),scenePoint({x:150,y:0,z:0}));
 near(get('support').getWorldPosition(new THREE.Vector3()),scenePoint({x:400,y:500,z:600}));
});
test('DEF-001 a reducer has each bore at its own end and outward-facing faces',()=>{
 const mesh=scene([{id:'r',type:'REDUCER-CONCENTRIC',bore:200,ep1:p(0,0,0,200),ep2:p(300,0,0,100)}])('r'),v=new THREE.Vector3(),pos=mesh.geometry.attributes.position,r={0:0,300:0};
 for(let i=0;i<pos.count;i++){v.fromBufferAttribute(pos,i).applyMatrix4(mesh.matrixWorld);const x=Math.round(v.x*1000);r[x]=Math.max(r[x],Math.hypot(v.y,v.z)*1000);}
 assert.ok(Math.abs(r[0]-100)<1e-3&&Math.abs(r[300]-50)<1e-3,JSON.stringify(r));
 // Signed volume stays positive: the axis change is a rotation, not a mirror.
 const g=mesh.geometry.index?mesh.geometry.toNonIndexed():mesh.geometry,a=g.attributes.position,A=new THREE.Vector3(),B=new THREE.Vector3(),C=new THREE.Vector3();let vol=0;
 for(let i=0;i<a.count;i+=3){A.fromBufferAttribute(a,i);B.fromBufferAttribute(a,i+1);C.fromBufferAttribute(a,i+2);vol+=A.dot(B.cross(C))/6;}
 assert.ok(vol>0);
});

const model=[
 {id:'p1',type:'PIPE',geometry:{ep1:p(0,0,0),ep2:p(1000,0,0),bore:100},attributes:{SCHEDULE:'40','PIPELINE-REFERENCE':'L1'}},
 {id:'e1',type:'ELBOW',geometry:{ep1:p(1000,0,0),ep2:p(1150,150,0),cp:p(1150,0,0),bore:100},attributes:{SKEY:'ELBW'}},
 {id:'t1',type:'TEE',geometry:{ep1:p(1150,150,0),ep2:p(1150,350,0),cp:p(1150,250,0),bp:p(1250,250,0,50),bore:100},attributes:{}},
 {id:'v1',type:'VALVE',geometry:{ep1:p(1150,350,0),ep2:p(1150,600,0),bore:100},attributes:{SKEY:'VTFL',RATING:'150'}},
 {id:'f1',type:'FLANGE',geometry:{ep1:p(1150,600,0),ep2:p(1150,675,0),bore:100},attributes:{}},
 {id:'r1',type:'REDUCER-CONCENTRIC',geometry:{ep1:p(1150,675,0),ep2:p(1150,775,0,80),bore:100},attributes:{}},
 {id:'s1',type:'SUPPORT',geometry:{origin:p(500,0,0),bore:100},attributes:{'SUPPORT-NAME':'PS-1'}},
];
const plain=v=>JSON.parse(JSON.stringify(v));
test('DEF-002 every fitting type keeps its type, anchors, attributes and links through glTF',()=>{
 const {graph}=pcfComponentsToCeg(model,{name:'spool'});graph.topologyLinks.push({anchorIds:[graph.components.p1.anchorIds[1],graph.components.e1.anchorIds[0]],metadata:{kind:'test'}});
 const once=gltfToCeg(JSON.parse(JSON.stringify(cegToGltf(graph))));
 assert.equal(once.diagnostics.filter(d=>d.type==='UNKNOWN_MESH').length,0);
 const roles=(g,id)=>g.components[id].anchorIds.map(a=>[g.anchors[a].role,g.anchors[a].point]);
 for(const c of model){
  assert.equal(once.components[c.id].type,graph.components[c.id].type,c.id);
  assert.deepEqual(roles(once,c.id),roles(graph,c.id),c.id);
  assert.deepEqual(once.components[c.id].attributes,plain(graph.components[c.id].attributes),c.id);
  assert.equal(once.components[c.id].geometryRole,graph.components[c.id].geometryRole,c.id);
 }
 for(const role of ['EP1','EP2'])assert.ok(roles(once,'e1').some(r=>r[0]===role));
 assert.deepEqual(once.topologyLinks.at(-1).anchorIds,graph.topologyLinks.at(-1).anchorIds);
 assert.equal(writeEngineeringPcf(once).text,writeEngineeringPcf(graph).text,'same PCF before and after');
 const twice=gltfToCeg(cegToGltf(once));assert.deepEqual(plain(twice.components),plain(once.components));assert.deepEqual(plain(twice.anchors),plain(once.anchors));
});
test('DEF-002 files without the full record still load, and incomplete ones are reported',()=>{
 const g=gltfToCeg({nodes:[
  {name:'old',extras:{glbPcfEditor:{canonicalId:'old',componentType:'PIPE',ep1:{x:0,y:0,z:0},ep2:{x:3,y:4,z:0}}}},
  {name:'bad',extras:{glbPcfEditor:{canonicalId:'bad',componentType:'ELBOW',component:{anchors:[{id:'a',role:'EP1',point:{x:'NaN',y:0,z:0}}]}}}},
  {name:'raw'},
 ]});
 assert.equal(g.components.old.type,'PIPE');assert.equal(g.components.old.derived.length,5);
 assert.equal(g.components.bad.type,'MESH_OBJECT');assert.equal(g.diagnostics.length,2);assert.match(g.diagnostics[0].reason,/ELBOW metadata has no anchor positions/);
});
