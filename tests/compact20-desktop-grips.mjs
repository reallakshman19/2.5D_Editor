import assert from 'node:assert/strict';
const near=(a,b,t=1e-4)=>Math.hypot(a.x-b.x,a.y-b.y,(a.z??0)-(b.z??0))<t;
// Real rack plus an explicitly authored spatial LINE, then actual canvas events.
export async function auditNativeGripGestures({page,run,frames,capture,esc,nativeLoad,read}){
 const command=async text=>{const field=page.locator('#hifi-cad-cmd-input');await field.fill(text);await field.press('Enter');await frames();await esc();};
 const off=async()=>{for(const [method,id] of [['isSnapEnabled','hifi-snap-mode'],['isOrthoEnabled','hifi-ortho-mode'],['isPolarEnabled','hifi-polar-mode']])if(await page.evaluate(m=>window.__viewerShell.getCadModifyController().snapController[m](),method))await page.locator('#'+id).click();await frames();};
 for(const [mode,preset,kind] of [['hifi-btn-mode-draft2d','plan','click'],['hifi-btn-toggle-stick','iso-ne','cancel'],['hifi-btn-mode-3d','iso-ne','apply']])await run('Native actual grip',kind+' '+preset,async()=>{
  await nativeLoad();await esc();const original=await read(),known=new Set(original.map(e=>e.id));await command('LINE 10000,30000,500 20000,30000,2500');const before=await read(),added=before.filter(e=>!known.has(e.id));assert.equal(added.length,1,'Spatial fixture creation');const e=added[0];assert.equal(e.type,'LINE');assert.ok(near(e.geometry.start,{x:10000,y:30000,z:500})&&near(e.geometry.end,{x:20000,y:30000,z:2500}),'Actual spatial fixture coordinates');
  await page.locator('#'+mode).click();await page.locator('.hifi-view-btn[data-view="'+preset+'"]').click();await page.locator('#hifi-btn-fit-main').click();await off();await frames();
  // Bind selection to the actual authored source ID; subsequent grip acquisition is mouse-only.
  await page.evaluate(id=>window.__cadCoordinator.syncSelectionIds([id]),e.id);await frames();
  const witness=await page.evaluate(({id,kind})=>{const r=window.__viewerShell.renderer,s=window.__viewerShell.getCadSession(),g=window.__cadGripController,T=r.getThree(),a=s.getEntity(id).geometry.end,el=r._renderer.domElement,box=el.getBoundingClientRect(),cam=r._camera;cam.updateMatrixWorld(true);const p=r.projectWorldToNdc(a.x,a.y,a.z),x=box.left+(p.x+1)*box.width/2+2,y=box.top+(1-p.y)*box.height/2+2;
   const toWorld=(x,y)=>{const u=2*(x-box.left)/box.width-1,v=1-2*(y-box.top)/box.height;const start=new T.Vector3(u,v,-1).unproject(cam),end=new T.Vector3(u,v,1).unproject(cam),d=end.sub(start),normal=cam.getWorldDirection(new T.Vector3()),anchor=new T.Vector3(a.x,a.y,a.z),den=d.dot(normal);if(Math.abs(den)<1e-12)return null;return start.addScaledVector(d,anchor.clone().sub(start).dot(normal)/den);};
   const candidates=[[35,-24],[35,24],[-35,-24],[-35,24]],b=kind==='click'?{x,y}:candidates.map(([dx,dy])=>({x:x+dx,y:y+dy})).find(q=>document.elementFromPoint(q.x,q.y)===el),w0=toWorld(x,y),w1=b&&toWorld(b.x,b.y),target=w0&&w1?{x:a.x+w1.x-w0.x,y:a.y+w1.y-w0.y,z:a.z+w1.z-w0.z}:null;return {a:{x,y},b,target,visible:document.elementFromPoint(x,y)===el&&Boolean(b)&&document.elementFromPoint(b.x,b.y)===el,grips:g.getActiveGrips().map(q=>({id:q.id,role:q.role,entityId:q.entityId})),controls:r._controls.enabled};},{id:e.id,kind});
  assert.ok(witness.visible&&witness.target,'Actual grip visible '+JSON.stringify(witness));assert.ok(witness.grips.some(g=>g.entityId===e.id&&g.role==='END'),'Spatial END grip absent');
  await page.mouse.move(witness.a.x,witness.a.y);await page.mouse.down();assert.equal(await page.evaluate(()=>window.__cadGripController.hotGrip?.role),'END','Actual pointer did not activate END');
  if(kind!=='click'){await page.mouse.move(witness.b.x,witness.b.y,{steps:8});assert.deepEqual(await read(),before,'Drag preview mutated native source');}
  if(kind==='cancel'){await page.keyboard.press('Escape');await page.mouse.up();}else await page.mouse.up();await frames();
  assert.equal(await page.evaluate(()=>window.__cadGripController.isDragging),false);assert.equal(await page.evaluate(()=>window.__viewerShell.renderer._controls.enabled),witness.controls,'Controls not restored');
  if(kind==='apply'){const after=await read(),actual=after.find(v=>v.id===e.id);assert.ok(near(actual.geometry.start,e.geometry.start)&&near(actual.geometry.end,witness.target),'Independent ray intersection '+JSON.stringify({actual:actual.geometry.end,expected:witness.target}));assert.deepEqual(after.filter(v=>v.id!==e.id),before.filter(v=>v.id!==e.id));await capture('native-spatial-grip-applied');await page.locator('#hifi-btn-undo').click();await frames();}
  assert.deepEqual(await read(),before,'Click/cancel/undo changed source');await capture('native-grip-'+kind);return {mode,preset,kind,sourceId:e.id,expected:witness.target,actualPointer:true,undo:kind==='apply'};
 });
 await run('Native camera depth','Deep spatial drawing Fit',async()=>{
  await nativeLoad();await esc();const original=await read(),ids=new Set(original.map(e=>e.id));
  await command('LINE 10000,30000,-500000 20000,30000,500000');
  const before=await read(),added=before.filter(e=>!ids.has(e.id));assert.equal(added.length,1);assert.ok(near(added[0].geometry.start,{x:10000,y:30000,z:-500000})&&near(added[0].geometry.end,{x:20000,y:30000,z:500000}));
  const results=[];
  for(const [mode,preset] of [['hifi-btn-mode-draft2d','plan'],['hifi-btn-mode-3d','plan'],['hifi-btn-mode-3d','iso-ne']]){
   await page.locator('#'+mode).click();await page.locator('.hifi-view-btn[data-view="'+preset+'"]').click();await frames();
   const observe=()=>page.evaluate(()=>{const r=window.__viewerShell.renderer,T=r.getThree(),b=r._sceneBoundsBox(),camera=r._camera;camera.updateMatrixWorld(true);const rows=[];for(const x of [b.min.x,b.max.x])for(const y of [b.min.y,b.max.y])for(const z of [b.min.z,b.max.z])rows.push(new T.Vector3(x,y,z).project(camera).toArray());return {rows,near:camera.near,far:camera.far,orientation:camera.quaternion.toArray()};});
   const first=await observe();await page.locator('#hifi-btn-fit-main').click();await frames();const fit=await observe();
   for(const observation of [first,fit])assert.ok(observation.rows.every(row=>row.every(v=>Number.isFinite(v)&&Math.abs(v)<=1+1e-6)),JSON.stringify({mode,preset,observation}));
   assert.ok(first.orientation.every((v,i)=>Math.abs(v-fit.orientation[i])<1e-7));assert.deepEqual(await read(),before);results.push({mode,preset,first,fit});
  }
  await capture('native-deep-drawing-fit');return {sourceId:added[0].id,depth:1000000,results};
 });

}
