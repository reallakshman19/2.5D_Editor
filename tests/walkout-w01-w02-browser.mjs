import {discardUnsavedWork} from './unsaved-work-answer.mjs';
import assert from 'node:assert/strict';
import {WCS_SCENE_DIRECTION} from './wcs-scene-directions.mjs';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {attachThreeEditEvidence} from './three-edit-browser-evidence.mjs';
import {findNativeLinePick} from './compact20-desktop-native-transforms.mjs';
const near=(a,b,tol=1e-6)=>assert.ok(Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)<=tol,JSON.stringify({a,b}));
const xyz=p=>({x:p.x,y:p.y,z:p.z});
export async function runWalkoutBatchOne(context,address){
 const page=await context.newPage(),rows=[],errors=[],dir='artifacts/three-edit';
 await mkdir(dir,{recursive:true});const evidence=await attachThreeEditEvidence(page,'walkout-batch1');
 page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());await discardUnsavedWork(page);
 await page.setViewportSize({width:1440,height:900});
 const read=()=>page.evaluate(()=>window.__viewerShell.getRouteEngine().getState().model);
 const frames=()=>page.evaluate(async()=>{await new Promise(requestAnimationFrame);await new Promise(requestAnimationFrame);});
 const persist=()=>writeFile(dir+'/W01-W02-browser.json',JSON.stringify({rows,errors},null,2));
 const run=async(name,fn)=>{try{const prior=errors.length;const observed=await fn();assert.equal(errors.length,prior,'Uncaught page error');rows.push({name,status:'PASS',observed});}catch(e){rows.push({name,status:'FAIL',error:e.message,stack:e.stack});await evidence.capture('W01-W02-FAIL-'+name.replace(/[^a-z0-9_-]/gi,'-')).catch(()=>{});}finally{console.log('WALKOUT_BATCH1 '+JSON.stringify(rows.at(-1)));await persist();}};
 try{
 await page.goto(address.replace('/__engineering-test','/index.html'),{waitUntil:'domcontentloaded'});
 await page.waitForFunction(()=>!!window.__viewerShell&&!!window.__threeEdit&&!!window.__hudApi);
 await page.locator('#hifi-btn-piping').click();await page.locator('#hifi-btn-mode-draft2d').click();await frames();
 await run('F1 actual catalogue dialog and pinned source inventory',async()=>{
  const catalogue=await page.evaluate(async()=>{const {createCatalogueLibrary}=await import('/data/catalogue/library.js'),l=createCatalogueLibrary(),m=await l.manifest(),counts={};for(const f of ['VALVE','FLANGE','FITTING','SUPPORT'])counts[f]=(await l.loadFamily(f)).length;return {revision:m.revision,counts};});
  assert.equal(catalogue.revision,'85e2c1ae0c49703ebbe3e23ae42942852d24ba7d');assert.ok(Object.values(catalogue.counts).every(n=>n>0));
  await page.locator('#hifi-btn-masterdb').click();const dialog=page.getByRole('dialog',{name:'Component catalogue'});await dialog.waitFor();await dialog.getByLabel('Catalogue family').selectOption('VALVE');await dialog.locator('[data-record-id]').first().waitFor({timeout:20000});await evidence.capture('W01-actual-catalogue');await page.keyboard.press('Escape');return catalogue;
 });
 // Disable snapping through its real toolbar control, so independent
 // camera unprojection provides an exact pointer-coordinate oracle.
 for(const [selector,key] of [['#hifi-snap-mode','snapEnabled'],['#hifi-ortho-mode','orthoEnabled'],['#hifi-polar-mode','polarEnabled']]){
  if(await page.evaluate(k=>!!window.__hudApi.getSnapController()[k],key))await page.locator(selector).click();
 }
 for(const [view,plane,fixed] of [['plan','XY','z'],['front','XZ','y'],['right','YZ','x']])for(const [tool,kind,count] of [['rectangle','RECTANGLE',2],['polygon','POLYGON',2],['circle','CIRCLE',2],['arc','ARC',3],['ellipse','ELLIPSE',3]])await run('F5 '+view+' '+kind,async()=>{
  await page.keyboard.press('Escape');await page.keyboard.press('Escape');await page.locator('[data-view="'+view+'"]').click();await frames();
  const before=await read(),old=before.guides||[],ids=new Set(old.map(g=>g.id));
  await page.locator('#hifi-tool-'+tool).click();
  const planeField=page.locator('[data-field="guidePlane"]'),offsetField=page.locator('[data-field="guidePlaneOffset"]');
  await planeField.waitFor({state:'visible'});assert.equal(await planeField.inputValue(),plane);
  const offset=await page.evaluate(async({direction})=>{const {SCALE}=await import('/geometry/pipe-geometry.js'),t=window.__viewerShell.renderer._controls.target,v=[t.x,t.y,t.z];return Math.round(v.reduce((sum,c,i)=>sum+c*direction[i],0)/SCALE);},{direction:WCS_SCENE_DIRECTION[fixed.toUpperCase()]});
  await offsetField.fill(String(offset));if(kind==='POLYGON')await page.locator('[data-field="guideSides"]').fill('5');await frames();
  const clicks=await page.evaluate(async({axis,offset,directions})=>{
   const {SCALE}=await import('/geometry/pipe-geometry.js'),r=window.__viewerShell.renderer,T=r.getThree(),canvas=r._renderer.domElement,b=canvas.getBoundingClientRect(),cam=r._camera;cam.updateMatrixWorld(true);
   const world=v=>Object.fromEntries(['x','y','z'].map(k=>{const d=directions[k.toUpperCase()];return [k,(v.x*d[0]+v.y*d[1]+v.z*d[2])/SCALE];}));
   for(const base of [.38,.45,.53]){
    const pts=[[base,.39],[base+.19,.52],[base+.06,.72]].map(([fx,fy])=>{const x=Math.round(b.x+b.width*fx),y=Math.round(b.y+b.height*fy),nx=(x-b.x)/b.width*2-1,ny=1-(y-b.y)/b.height*2,a=world(new T.Vector3(nx,ny,-1).unproject(cam)),z=world(new T.Vector3(nx,ny,1).unproject(cam)),t=(offset-a[axis])/(z[axis]-a[axis]),p=Object.fromEntries(['x','y','z'].map(k=>[k,k===axis?offset:a[k]+t*(z[k]-a[k])]));return {x,y,p,visible:document.elementFromPoint(x,y)===canvas};});
    if(pts.every(p=>p.visible&&Object.values(p.p).every(Number.isFinite)))return pts;
   }return null;
  },{axis:fixed,offset,directions:WCS_SCENE_DIRECTION});
  assert.ok(clicks,'No unobscured pointer positions on actual canvas');
  for(let i=0;i<count;i++){await page.mouse.click(clicks[i].x,clicks[i].y);if(i<count-1){await page.waitForFunction(n=>window.__hudApi.getState().draftPoints?.length===n,i+1,{timeout:5000});const p=await page.evaluate(()=>window.__hudApi.getState().draftPoints.at(-1));near(p,clicks[i].p,1e-4);}}
  await page.waitForFunction(n=>(window.__viewerShell.getRouteEngine().getState().model.guides||[]).length===n,old.length+1,{timeout:10000});
  const after=await read(),g=after.guides.find(x=>!ids.has(x.id));assert.equal(g.type,kind);
  assert.ok(g.points.every(p=>Math.abs(p[fixed]-offset)<=1e-6),'Guide deviated from selected construction plane');assert.ok(g.points.length>1);
  if(g.planar){near(g.planar.definition[0],clicks[0].p,1e-4);near(g.planar.definition[1],clicks[1].p,1e-4);}
  if(g.conic){near(g.conic.center,clicks[0].p,1e-4);const radius=Math.hypot(...['x','y','z'].map(k=>clicks[1].p[k]-clicks[0].p[k]));if(g.conic.radius)assert.ok(Math.abs(g.conic.radius-radius)<1e-4);assert.ok(Math.abs(Math.abs(g.conic.normal[fixed])-1)<1e-9);}
  assert.deepEqual(after.routes,before.routes);assert.deepEqual(after.components,before.components);
  await evidence.capture('W02-'+view+'-'+kind);await page.keyboard.press('Escape');await page.locator('#hifi-btn-undo').click();
  await page.waitForFunction(n=>(window.__viewerShell.getRouteEngine().getState().model.guides||[]).length===n,old.length,{timeout:10000});assert.deepEqual(await read(),before,'Undo must preserve exact original source');
  return {plane,offset,points:g.points.length,normal:g.conic?.normal,undo:true};
 });
 await run('F9 actual standalone macro valve placement and undo',async()=>{
  await page.keyboard.press('Escape');await page.keyboard.press('Escape');
  const prior=await read(),ids=new Set((prior.components||[]).map(c=>c.id)),cmd=page.locator('#hifi-cad-cmd-input');
  await cmd.fill('VALVE AT=2000,300,400 OD=100 TYPE=GATE');await cmd.press('Enter');
  await page.waitForFunction(n=>(window.__viewerShell.getRouteEngine().getState().model.components||[]).length>n,ids.size,{timeout:10000});
  const original=(await read()).components.find(c=>!ids.has(c.id)&&c.type==='VALVE');assert.ok(original);near(original.geometry.origin,{x:2000,y:300,z:400});
  await page.locator('#hifi-tab-three-edit').click();await page.waitForFunction(id=>window.__threeEdit.getComponents().some(c=>c.id===id),original.id);await page.evaluate(id=>window.__threeEdit.select(id),original.id);
  const panel=page.locator('#hifi-panel-three-edit');await panel.getByRole('button',{name:'Edit attachment',exact:true}).click();const details=panel.getByLabel('Source geometry and ownership',{exact:true});await details.waitFor({state:'visible'});
  for(const [axis,value] of [['X',250],['Y',-50],['Z',125]])await details.getByLabel('Δ'+axis+' mm',{exact:false}).fill(String(value));
  await details.getByRole('button',{name:'Apply standalone placement',exact:true}).click();
  await page.waitForFunction(id=>window.__viewerShell.getRouteEngine().getState().model.components.find(c=>c.id===id)?.geometry.origin.x===2250,original.id,{timeout:10000});
  const moved=(await read()).components.find(c=>c.id===original.id);near(moved.geometry.origin,{x:2250,y:250,z:525});assert.deepEqual(moved.metadata?.portRefs,original.metadata?.portRefs);await evidence.capture('W02-standalone-valve');
  await panel.getByRole('button',{name:'Undo',exact:true}).click();await page.waitForFunction(id=>window.__viewerShell.getRouteEngine().getState().model.components.find(c=>c.id===id)?.geometry.origin.x===2000,original.id);assert.deepEqual((await read()).components.find(c=>c.id===original.id),original);return {id:original.id,origin:xyz(moved.geometry.origin),undo:true};
 });
 await run('F3 actual native rack XYZ inspector edit undo and redo',async()=>{
  await page.locator('#hifi-mode-switch [data-source]').click();const name='benchmark-piping-rack.dxf',bytes=await readFile('test/'+name);
  await page.locator('#hifi-input-pcf').setInputFiles({name,mimeType:'application/dxf',buffer:bytes});
  await page.waitForFunction(n=>window.__viewerShell.getCadSession().hasDocument()&&window.__viewerShell.getCadSession().sourceName===n,name);await page.locator('#hifi-btn-mode-draft2d').click();await page.locator('[data-view="plan"]').click();await frames();
  const target=await findNativeLinePick(page);assert.ok(target,'No unambiguous rack LINE');await page.mouse.click(target.x,target.y);await frames();
  assert.deepEqual(await page.evaluate(()=>window.__viewerShell.getCadSession().selectionManager.getIds()),[target.id]);
  const get=()=>page.evaluate(id=>window.__viewerShell.getCadSession().document.getEntity(id).geometry,target.id),before=await get(),z=(before.end.z??0)+250;
  if(await page.locator('#hifi-inspector-shell').evaluate(n=>n.classList.contains('collapsed')))await page.locator('#hifi-inspector-toggle').click();
  const field=page.locator('[data-cad-field="end.z"]');await field.waitFor({state:'visible'});const revision=await page.evaluate(()=>window.__viewerShell.getCadSession().document.revision);await field.fill(String(z));await field.press('Enter');
  try{await page.waitForFunction(({id,z})=>window.__viewerShell.getCadSession().document.getEntity(id).geometry.end.z===z,{id:target.id,z},{timeout:10000});}catch(error){const observed=await page.evaluate(id=>{const s=window.__viewerShell.getCadSession(),f=document.querySelector('[data-cad-field="end.z"]');return {documentId:s.document.id,revision:s.document.revision,selection:s.selectionManager.getIds(),actual:s.getEntity(id)?.geometry,field:f?{value:f.value,busy:f.getAttribute('aria-busy'),commitState:f.dataset.commitState,focused:document.activeElement===f}:null,transaction:s.getTransactionStatus(),warning:document.querySelector('[data-cad-command-error]')?.textContent};},target.id);throw Error(error.message+'; XYZ commit witness '+JSON.stringify({revision,target:target.id,z,observed}),{cause:error});}const after=await get();near(after.end,{...before.end,z});assert.deepEqual(after.start,before.start);await evidence.capture('W02-native-rack-XYZ');
  await page.locator('#hifi-btn-undo').click();await page.waitForFunction(({id,z})=>(window.__viewerShell.getCadSession().document.getEntity(id).geometry.end.z??0)===z,{id:target.id,z:before.end.z??0});assert.deepEqual(await get(),before);
  await page.locator('#hifi-btn-redo').click();await page.waitForFunction(({id,z})=>window.__viewerShell.getCadSession().document.getEntity(id).geometry.end.z===z,{id:target.id,z});assert.deepEqual(await get(),after);
  return {source:name,sha256:createHash('sha256').update(bytes).digest('hex'),id:target.id,before:before.end,after:after.end,undoRedo:true};
 });
 }finally{await persist();await page.close();}
 return {rows,errors,passed:rows.filter(r=>r.status==='PASS').length,failed:rows.filter(r=>r.status==='FAIL').length};
}
