// What is drawn and exported: solids in named materials, windows with frame and glass, and one set
// of meshes per placed file, however often it stands in the room.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import * as THREE from 'three';
import {GLTFExporter} from 'three/addons/exporters/GLTFExporter.js';
import {buildMesh} from '../domains/piping/geometry-builder.js';
import {objectLibrary} from '../geometry/solid-record-mesh.js';
import {readObjectParts,objectMeasure} from '../js/glb/object-library.js';
import {buildExportScene} from '../js/glb/engineering-export-scene.js';
import {writableFittingMaterial} from '../js/renderer/fitting-shape-ownership.js';
import {shapeRecord,wallGeometry,outlineGeometry} from '../core/engineering/shape-solid.js';
import {placedRecord,placedCorners} from '../core/engineering/placed-object.js';
import {NAMED_MATERIALS,namedMaterial} from '../core/engineering/named-materials.js';
import {scenePoint} from '../core/engineering/scene-axes.js';
globalThis.FileReader??=class{readAsArrayBuffer(b){b.arrayBuffer().then(r=>{this.result=r;this.onloadend?.();});}readAsDataURL(b){b.arrayBuffer().then(r=>{this.result='data:'+b.type+';base64,'+Buffer.from(r).toString('base64');this.onloadend?.();});}};
const P=(x,y,z=0)=>({x,y,z}),glb=scene=>new Promise((ok,no)=>new GLTFExporter().parse(scene,ok,no,{binary:true})),near=(a,b,t=1e-3)=>assert.ok(Math.abs(a-b)<=t,a+' is not '+b);
/** A chair of eleven boxes in two materials, 500 wide, 450 deep and 900 high; its back is at −Z. */
function chair(){const wood=new THREE.MeshStandardMaterial({color:0xc49a62,name:'Oak'}),cloth=new THREE.MeshStandardMaterial({color:0x4a6785,name:'Cloth'}),g=new THREE.Group(),box=(x,y,z,w,h,d,m)=>{const b=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),m);b.position.set(x,y,z);g.add(b);};
 for(const x of [-.23,.23])for(const z of [-.205,.205])box(x,.225,z,.04,.45,.04,wood);box(0,.475,0,.5,.05,.45,cloth);box(0,.8,-.215,.5,.2,.02,cloth);for(const x of [-.23,.23])box(x,.7,-.205,.04,.4,.04,wood);for(const y of [.1,.2,.3])box(0,y,0,.42,.02,.02,wood);g.rotation.y=0;return g;}
const wall=openings=>shapeRecord('w',wallGeometry(P(0,0),P(5000,0),{heightMm:2700,thicknessMm:150,openings}),{name:'West wall',material:'Plaster'});
const window={id:'v',kind:'WINDOW',alongMm:1000,widthMm:1500,sillMm:900,heightMm:1250};
const boxOf=o=>new THREE.Box3().setFromObject(o);

test('about 25 named materials, each with a colour and a surface',()=>{
 assert.equal(NAMED_MATERIALS.length,28);assert.equal(new Set(NAMED_MATERIALS.map(m=>m.name)).size,28);
 for(const m of NAMED_MATERIALS){assert.match(m.color,/^#[0-9a-f]{6}$/);assert.ok(m.roughness>=0&&m.roughness<=1&&m.metalness>=0&&m.metalness<=1&&m.opacity>0&&m.opacity<=1);}
 assert.equal(namedMaterial('  oak ').name,'Oak');assert.equal(namedMaterial('S355'),null);
});
test('a wall is one solid at its place; a window adds a frame, a post and two panes',()=>{
 const plain=buildMesh(wall([]),'NavisDark',{visualProfile:'3d'});assert.ok(plain.isMesh);assert.equal(plain.geometry.userData.physicalSolid,true);const b=boxOf(plain);near(b.max.x-b.min.x,5);near(b.max.y,2.7);near(b.max.z,.075);
 const parts=buildMesh(wall([window]),'NavisDark',{visualProfile:'3d'}).children;assert.deepEqual(parts.map(m=>m.userData.partName||''),['','Window frames','Window glass']);assert.equal(parts[1].geometry.attributes.position.count,5*36);assert.equal(parts[2].geometry.attributes.position.count,2*36);assert.ok(parts[2].material.transparent);
 for(const p of ['2d-draft','line-diagram'])assert.ok(buildMesh(wall([window]),'NavisDark',{visualProfile:p}),p);
});
test('a file becomes one mesh per material, with its own size and foot',async()=>{
 const {parts,box,triangles}=await readObjectParts(await glb(chair()));assert.equal(parts.length,2);assert.equal(triangles,11*12);const m=objectMeasure(box);assert.deepEqual(m.sizeMm.map(Math.round),[500,450,900]);assert.deepEqual(m.footMm.map(Math.round),[0,0,0]);
});
test('a fitting without complete dimensions is exported with the body of the 3D view',async()=>{
 const reducer={id:'R1',type:'REDUCER',geometry:{origin:P(76,0),ep1:P(0,0),ep2:P(152,0),bore:200,reducerSmallOdMm:168.3},attributes:{NAME:'R1'}},out=await buildExportScene([reducer],buildMesh),b=boxOf(out.root);
 assert.equal(out.parts,1);near(b.min.x,0);near(b.max.x,.152);near(b.max.y,.1,2e-3);out.dispose();
});
test('mirrored, instanced and nested parts keep their place and face outwards',async()=>{
 const g=new THREE.Group(),m=new THREE.MeshStandardMaterial(),mesh=new THREE.Mesh(new THREE.BoxGeometry(1,1,1),m);mesh.scale.x=-1;mesh.position.x=2;const inner=new THREE.Group();inner.position.y=1;inner.add(mesh);g.add(inner);
 const {parts,box}=await readObjectParts(await glb(g));near(box.min.x,1.5);near(box.max.y,1.5);const p=parts[0].geometry,a=new THREE.Vector3(),b=new THREE.Vector3(),c=new THREE.Vector3();let volume=0;for(let i=0;i<p.index.count;i+=3){[a,b,c].forEach((v,k)=>v.fromBufferAttribute(p.attributes.position,p.index.getX(i+k)));volume+=a.dot(b.clone().cross(c))/6;}near(volume,1);
});
test('ten chairs share the same meshes, stand where their records say, and can be highlighted one by one',async()=>{
 const {parts,box}=await readObjectParts(await glb(chair())),file={id:'glb-chair',title:'Chair',...objectMeasure(box)};
 const place=i=>placedRecord('object:'+i,file,P(i*1000,2000,100),{xAxis:{x:0,y:1,z:0}}),waiting=buildMesh(place(0),'NavisDark',{visualProfile:'3d'});assert.equal(waiting.userData.awaitingFile,true);near(boxOf(waiting).max.y,1);
 const before=boxOf(waiting);objectLibrary.set(file.id,parts);assert.equal(waiting.userData.awaitingFile,undefined);assert.equal(waiting.children.length,2);const after=boxOf(waiting);for(const k of ['x','y','z']){near(before.min[k],after.min[k]);near(before.max[k],after.max[k]);}
 const all=Array.from({length:10},(_,i)=>buildMesh(place(i),'NavisDark',{visualProfile:'3d'}));assert.equal(new Set(all.flatMap(o=>o.children.map(m=>m.geometry))).size,2);
 for(const [i,o] of all.entries()){const b=boxOf(o),q=placedCorners(place(i)).map(p=>scenePoint(p));for(const k of ['x','y','z']){near(b.min[k],Math.min(...q.map(p=>p[k])));near(b.max[k],Math.max(...q.map(p=>p[k])));}}
 // The back of the chair (−Z in the file, north in the model) turns with it: a quarter to the left is west.
 const back=all[0].children.map(m=>m.geometry.attributes.position).length;assert.equal(back,2);const top=new THREE.Vector3();let west=0,n=0;all[0].updateMatrixWorld(true);for(const m of all[0].children)for(let i=0;i<m.geometry.attributes.position.count;i++){top.fromBufferAttribute(m.geometry.attributes.position,i).applyMatrix4(m.matrixWorld);if(top.y>.8){n++;if(top.x<0)west++;}}assert.ok(n&&west===n);
 const first=all[0].children[0],second=all[1].children[0];assert.equal(first.material,second.material);const own=writableFittingMaterial(first);assert.notEqual(own,second.material);assert.equal(own.name,second.material.name);let freed=0;second.geometry.addEventListener('dispose',()=>freed++);second.geometry.dispose();second.material.dispose();assert.equal(freed,0,'removing one chair frees nothing the others use');
 const out=await buildExportScene([...Array.from({length:10},(_,i)=>place(i)),{...place(10),attributes:{NAME:'Red chair',GROUP:'Living room/Chairs',MATERIAL:'Brick'}},wall([window]),shapeRecord('s',outlineGeometry('SLAB',[P(0,0),P(5000,0),P(5000,4000),P(0,4000)],150),{name:'Floor',material:'Oak'})],buildMesh,{name:'Room'});
 assert.deepEqual(out.root.children.map(g=>[g.name,g.children.length]),[['Objects',10],['Living room',1],['Walls',1],['Slabs',1]]);assert.equal(out.root.getObjectByName('Chair (2)').children.length,2);assert.equal(out.root.getObjectByName('West wall').children[2].name,'West wall · Window glass');
 const data=await glb(out.root),json=JSON.parse(new TextDecoder().decode(new Uint8Array(data,20,new DataView(data).getUint32(12,true))));assert.equal(json.meshes.length,2+2+3+1,'two meshes for the chair, two for the recoloured one, three for the wall, one floor');assert.ok(['Plaster','Oak','Cloth','Glass','White paint','Brick'].every(n=>json.materials.some(m=>m.name===n)));
 objectLibrary.clear();
});
