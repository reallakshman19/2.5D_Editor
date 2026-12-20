import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {readNativeXmlText} from '../formats/uxml/native-xml-stream.js';
import {collectGeometry} from '../vendor/geometry-contract/geometry-contract.mjs';
async function load(){for(const s of ['@playwright/test','playwright/test'])try{return await import(s)}catch{}return import(pathToFileURL(path.join(process.env.ENGINEERING_TEST_DEPS||path.dirname(process.execPath),'node_modules','playwright','test.mjs')).href);}
const {test}=await load(),base='http://127.0.0.1:3098';
const shapeSets=[
 [['box',{lengthX:90,lengthY:60,lengthZ:30}],['cylinder',{radius:20,length:85}],['sphere',{diameter:50}],['snout',{radiusBottom:25,radiusTop:12,height:50,offsetX:0,offsetY:0}]],
 [['pyramid',{bottomX:70,bottomY:50,topX:35,topY:25,offsetX:0,offsetY:0,height:40}],['elbow',{bendRadius:45,tubeRadius:8,sweepAngleRad:Math.PI/2}],['extrusion',{outer:[[0,0],[60,0],[60,40],[0,40]],holes:[],heightMm:25}],['sweep',{outer:[[0,0],[20,0],[20,10],[0,10]],sections:[{originMm:[0,0,0],basis:{x:[1,0,0],y:[0,1,0],z:[0,0,1]}},{originMm:[10,10,80],basis:{x:[1,0,0],y:[0,1,0],z:[0,0,1]}}]}]]
];
for(const [variant,size] of [[0,{width:1440,height:900}],[1,{width:390,height:844}]])test('generic production canvas '+variant,async({page},info)=>{
 const errors=[];page.on('pageerror',e=>errors.push(e.message));await page.setViewportSize(size);
 await page.goto(base+'/index.html',{waitUntil:'domcontentloaded'});await page.waitForFunction(()=>!!window.__viewerShell?.getRouteEngine?.(),{},{timeout:60000});
 await page.locator('#hifi-btn-piping').click();
 const source=variant?'editor-olet-drain-sp02':'editor-l-elbow-sp01',sourcePath=path.resolve(info.config.rootDir,'fixtures/geometry-native',source+'.uxml'),original=readNativeXmlText(await fs.readFile(sourcePath,'utf8'));
 await page.locator('#hifi-input-pcf').setInputFiles(sourcePath);
 await page.waitForFunction(()=>!!window.__viewerShell.getRouteEngine().getState().model.uxmlSource);
 const existing=await page.evaluate(()=>window.__viewerShell.getRouteEngine().getState().model.components.map(c=>c.id));
 const uid='GENERIC-CANVAS-'+variant;
 const select=()=>page.evaluate(({id,variant})=>variant?window.__threeEdit.select(id):window.__viewerShell.setSharedSelection([id],id),{id:uid,variant});
 const open=async()=>{if(variant)await page.locator('#hifi-panel-three-edit').getByRole('button',{name:'Generic geometry',exact:true}).click();else await page.locator('#hifi-btn-generic-geometry').click();await page.getByRole('dialog',{name:'Generic geometry assembly'}).waitFor();};
 if(variant)await page.locator('#hifi-tab-three-edit').click();
 await open();const d=page.getByRole('dialog',{name:'Generic geometry assembly'}),field=n=>d.locator('[data-ga-field="'+n+'"]');
 await field('uid').fill(uid);await field('origin').fill('480,200,160');
 await field('attrs').fill(JSON.stringify({TAG:uid,OWNER:'development trial'}));
 for(const [i,[kind,parameters]] of shapeSets[variant].entries()){
  await field('body').fill(kind);await field('kind').selectOption(kind);await field('offset').fill([i*115,0,0].join(','));
  if(['extrusion','sweep'].includes(kind))await field('parameters').fill(JSON.stringify(parameters));else for(const [k,v] of Object.entries(parameters))await field('dimension-'+k).fill(String(v));
  await d.getByRole('button',{name:'Add / update body'}).click();assert.match(await d.getByRole('status').textContent(),/Staged/);
 }
 await d.getByRole('checkbox',{name:'Fit actual assembly after apply'}).check();await d.getByRole('button',{name:'Create assembly'}).click();await d.waitFor({state:'detached',timeout:60000});
 const get=()=>page.evaluate(id=>window.__viewerShell.getRouteEngine().getState().model.components.find(c=>c.id===id),uid);
 const record=await get();assert.equal(record.geometry.geometryAssembly.bodies.length,4);
 assert.deepEqual(await page.evaluate(id=>window.__viewerShell.getRouteEngine().getDerivedComponents().find(c=>c.id===id).geometry.geometryAssembly.bodies.map(b=>b.id),uid),shapeSets[variant].map(v=>v[0]));
 const meshes=()=>page.evaluate(({uid,variant})=>{const renderer=variant?window.__threeEdit.renderer:window.__viewerShell.renderer,rows=[];renderer._meshGroup.traverse(m=>{if(m.isMesh&&m.userData.geometryOccurrenceId===uid)rows.push({id:m.userData.geometryBodyId,vertices:m.geometry.attributes.position.count,triangles:m.geometry.index.count/3});});return rows;},{uid,variant});
 await page.waitForFunction(({uid,variant})=>{let n=0;const r=variant?window.__threeEdit.renderer:window.__viewerShell.renderer;r._meshGroup.traverse(m=>{if(m.isMesh&&m.userData.geometryOccurrenceId===uid)n++});return n===4;},{uid,variant});
 const meshReceipt=await meshes();assert.equal(meshReceipt.length,4);assert.ok(meshReceipt.every(m=>m.vertices>=3&&m.triangles>=1));
 await page.waitForTimeout(250);await page.screenshot({path:info.outputPath('canvas-'+variant+'.png'),fullPage:true});
 // Real screen click on an actual mesh (not a selection API or catalogue box).
 await select();await open();const first=shapeSets[variant][0][0];await d.getByRole('button',{name:'Pick body on canvas'}).click();
 const point=await page.evaluate(({uid,variant,first})=>{const r=variant?window.__threeEdit.renderer:window.__viewerShell.renderer;let m;r._meshGroup.traverse(o=>{if(o.isMesh&&o.userData.geometryOccurrenceId===uid&&o.userData.geometryBodyId===first)m=o;});if(!m)throw Error('No body mesh');m.geometry.computeBoundingBox();r._meshGroup.updateMatrixWorld(true);r._camera.updateMatrixWorld(true);const q=m.geometry.boundingBox.getCenter(m.position.clone());m.localToWorld(q);q.project(r._camera);const b=r._renderer.domElement.getBoundingClientRect();return {x:b.left+(q.x+1)*b.width/2,y:b.top+(1-q.y)*b.height/2};},{uid,variant,first});
 await page.mouse.click(point.x,point.y);await d.waitFor({state:'visible'});assert.equal(await field('body').inputValue(),first);await d.getByRole('button',{name:'Fit selected body'}).click();assert.match(await d.getByRole('status').textContent(),/Fit actual body/);
 await field('offset').fill('7,8,9');await d.getByRole('button',{name:'Add / update body'}).click();await d.getByRole('button',{name:'Apply assembly edit'}).click();await d.waitFor({state:'detached',timeout:60000});
 assert.deepEqual((await get()).geometry.geometryAssembly.bodies[0].transform.originMm,[7,8,9]);assert.deepEqual((await get()).geometry.geometryAssembly.bodies.slice(1),record.geometry.geometryAssembly.bodies.slice(1));
 await page.evaluate(()=>window.__viewerShell.getRouteEngine().undoAsync());assert.deepEqual((await get()).geometry.geometryAssembly.bodies[0].transform.originMm,[0,0,0]);await page.evaluate(()=>window.__viewerShell.getRouteEngine().redoAsync());assert.deepEqual((await get()).geometry.geometryAssembly.bodies[0].transform.originMm,[7,8,9]);
 for(let i=0;i<10;i++){
  await select();await open();assert.equal(await field('uid').inputValue(),uid);
  await field('origin').fill([481+i,200,160].join(','));await d.getByRole('button',{name:'Apply assembly edit'}).click();await d.waitFor({state:'detached',timeout:60000});
  assert.equal((await get()).geometry.origin.x,481+i);
  await page.evaluate(()=>window.__viewerShell.getRouteEngine().undoAsync());assert.equal((await get()).geometry.origin.x,480+i);
  await page.evaluate(()=>window.__viewerShell.getRouteEngine().redoAsync());assert.equal((await get()).geometry.origin.x,481+i);
 }
 if(variant)await page.locator('#hifi-tab-viewer').click();
 const ids=await page.evaluate(()=>window.__viewerShell.getRouteEngine().getState().model.components.map(c=>c.id));assert.deepEqual(ids.filter(x=>x!==uid),existing);
 await page.getByRole('button',{name:'Runtime settings',exact:true}).click();const cfg=page.locator('dialog[open]').last();await cfg.getByLabel(/UXML publish resolved physical geometry for RVM/).fill('1');await cfg.getByRole('button',{name:'Apply',exact:true}).click();await cfg.getByRole('button',{name:'Close',exact:true}).click();
 const ev=page.waitForEvent('download',{timeout:60000});await page.locator('#hifi-btn-export-uxml').click();const file=await (await ev).path(),raw=await fs.readFile(file,'utf8'),doc=readNativeXmlText(raw),bodies=collectGeometry(doc).bodies.filter(b=>b.uid===uid);
 assert.equal(collectGeometry(doc).bodies.filter(b=>b.uid!==uid).length,3,'Original source physical bodies retained after editable canvas roundtrip');assert.equal(bodies.length,4);assert.deepEqual(bodies.map(b=>b.body.id),shapeSets[variant].map(v=>v[0]));assert.deepEqual(bodies[0].body.transform.originMm,[497,208,169]);
 for(const sourceRecord of original.components){
  const current=doc.components.find(c=>c.id===sourceRecord.id),historical=current?.derived?.geometrySourceRecord;
  assert.equal(historical?.sourceOccurrenceId,sourceRecord.id);
  assert.deepEqual(historical.rawAttributes,Object.fromEntries(Object.entries(sourceRecord.rawAttributes||{}).filter(([k])=>k!=='pipeAdapter')));
 }
 assert.equal(doc.components.find(c=>c.id===uid).derived.geometrySourceRecord,undefined);
 await fs.writeFile(info.outputPath('generic-canvas-'+variant+'.uxml'),raw);assert.deepEqual(errors,[]);
 console.log('GEO21_CANVAS',JSON.stringify({source,viewport:size.width,canvas:variant?'3D Edit':'2.5D',bodyKinds:shapeSets[variant].map(x=>x[0]),edits:11,undos:11,redos:11,actualBodyPick:first,localBodyEdit:[7,8,9],sourceIdentity:true,sourceRawAttributeProvenance:true,exported:bodies.length,meshReceipt}));
});
