import assert from 'node:assert/strict';
// Pick a source LINE whose projected visible mesh and planar selection
// agree. Real pointer events still have to select that precise owner.
export async function findNativeLinePick(page){
 return page.evaluate(()=>{const r=window.__viewerShell.renderer,s=window.__viewerShell.getCadSession(),b=r._renderer.domElement.getBoundingClientRect(),cam=r._camera,tol=Math.max(9*(cam.top-cam.bottom)/(cam.zoom||1)/b.height,1);
 for(const e of s.document.entities.filter(e=>e.type==='LINE'&&!e.state?.deleted)){
 const a=e.geometry.start,z=e.geometry.end;if(Math.hypot(z.x-a.x,z.y-a.y)<1e-6)continue;
 for(const f of [.5,.25,.75,.4,.6]){const p=r.projectWorldToNdc(a.x+(z.x-a.x)*f,a.y+(z.y-a.y)*f,(a.z||0)+((z.z||0)-(a.z||0))*f);if(!p||Math.abs(p.x)>.8||Math.abs(p.y)>.8)continue;
 const x=Math.round(b.x+(p.x+1)*b.width/2),y=Math.round(b.y+(1-p.y)*b.height/2),nx=(x-b.x)/b.width*2-1,ny=1-(y-b.y)/b.height*2,world=r.pickPlane(nx,ny,0),hit=r.pick(nx,ny),mesh=hit?.comp?.sourceEntityId||hit?.comp?.id;
 const candidates=world?s.spatialIndex.searchPoint(world.x,world.y,tol,{preferSmallest:true}):[];
 if(document.elementFromPoint(x,y)===r._renderer.domElement&&mesh===e.id&&candidates[0]===e.id)return {id:e.id,x,y,mesh,spatial:candidates[0],candidateCount:candidates.length};}}
 return null;});
}
// Capture the actual browser click in the capture phase, before any tool
// handles it. Independently unproject near/far points and intersect Z=0.
// Also retain the container and canvas layout for the RCA.
async function armClickWitness(page){
 await page.evaluate(()=>{const r=window.__viewerShell.renderer,T=r.getThree(),el=r._renderer.domElement;
 window.__pr41NativeClicks=[];if(window.__pr41NativeClickCleanup)window.__pr41NativeClickCleanup();
 const record=e=>{const top=document.elementFromPoint(e.clientX,e.clientY);const route=e.composedPath();if(top!==el||(!route.includes(el)&&!route.includes(r._container)))return;const b=el.getBoundingClientRect(),outer=r._container.getBoundingClientRect(),c=r._camera; c.updateMatrixWorld(true);
 const x=(e.clientX-b.x)*2/b.width-1,y=1-(e.clientY-b.y)*2/b.height;
 const a=new T.Vector3(x,y,-1).unproject(c),z=new T.Vector3(x,y,1).unproject(c),d=z.clone().sub(a);
 const p=Math.abs(d.z)>1e-12?a.addScaledVector(d,-a.z/d.z):null;
 const box=q=>({x:q.x,y:q.y,w:q.width,h:q.height});
 window.__pr41NativeClicks.push({target:e.target?.tagName,targetId:e.target?.id,hit:top.tagName,x:e.clientX,y:e.clientY,canvas:box(b),container:box(outer),point:p&&{x:p.x,y:p.y,z:p.z},camera:c.position.toArray(),target:r._controls.target.toArray(),zoom:c.zoom});};
 document.addEventListener('click',record,true);window.__pr41NativeClickCleanup=()=>document.removeEventListener('click',record,true);});
}
const clickWitness=page=>page.evaluate(()=>window.__pr41NativeClicks);
const pointKeys=['start','end'],coords=['x','y','z'];
const near=(a,b,tolerance)=>Math.hypot(...coords.map(k=>(a[k]||0)-(b[k]||0)))<=tolerance;
export async function auditNativeAppliedTransforms({page,run,frames,capture,read,esc,nativeLoad}){
 for(const tool of ['move','copy','rotate','scale','mirror'])await run('Native modify apply',tool,async()=>{
  await nativeLoad();await esc();const before=await read(),target=await findNativeLinePick(page);assert.ok(target,'No common visible LINE selection candidate');
  await page.mouse.move(target.x,target.y);await frames();await page.mouse.click(target.x,target.y);await frames();
  const selection=await page.evaluate(()=>window.__viewerShell.getCadSession().selectionManager.getIds());assert.deepEqual(selection,[target.id],'Actual pointer selection '+JSON.stringify({target,selection}));
  // Turn grid snap off via the real toolbar if active. Keep this isolated
  // from the engineering benchmark and verify the real controller state.
  const aids=()=>page.evaluate(()=>{const c=window.__viewerShell.getCadModifyController().transformController.snapController;return {snap:c.isSnapEnabled(),ortho:c.isOrthoEnabled(),polar:c.isPolarEnabled(),label:document.querySelector('#hifi-snap-mode')?.textContent};});const prior=await aids();for(const [key,id] of [['snap','hifi-snap-mode'],['ortho','hifi-ortho-mode'],['polar','hifi-polar-mode']])if((await aids())[key])await page.locator('#'+id).click();const off=await aids();assert.ok(!off.snap&&!off.ortho&&!off.polar,'Actual drafting aids not disabled '+JSON.stringify({prior,off}));console.log('PR41_NATIVE_AIDS '+JSON.stringify({tool,prior,off}));
  await page.locator('#hifi-tool-'+tool).click();await frames();const referenceLength=10000;if(tool==='scale'){const field=page.locator('.hud-overlay [data-field="scaleReferenceLength"]');await field.fill(String(referenceLength));await field.press('Tab');await frames();}await armClickWitness(page);
  const clicks=await page.evaluate(()=>{const r=window.__viewerShell.renderer,b=r._renderer.domElement.getBoundingClientRect();return [[.56,.42],[.72,.52]].map(([u,v])=>{const x=Math.round(b.x+b.width*u),y=Math.round(b.y+b.height*v),p=r.pickPlane((x-b.x)/b.width*2-1,1-(y-b.y)/b.height*2,0);return {x,y,p,visible:document.elementFromPoint(x,y)===r._renderer.domElement};});});assert.ok(clicks.every(p=>p.visible&&p.p));
  assert.ok(!(await aids()).snap&&!(await aids()).ortho&&!(await aids()).polar,'Tool activation changed drafting aids');await page.mouse.click(clicks[0].x,clicks[0].y);
  const state=await page.evaluate(()=>{const t=window.__viewerShell.getCadModifyController().transformController;return {step:t.step,base:t.basePoint,ids:t.targetEntityIds,active:t.activeTool};});assert.equal(state.step,2,'Base-point phase not reached');assert.deepEqual(state.ids,[target.id]);
  const baseWitness=(await clickWitness(page))[0];assert.ok(baseWitness?.point,'No actual canvas base click');const a=baseWitness.point;console.log('PR41_NATIVE_BASE '+JSON.stringify({tool,planned:clicks[0],actualClick:baseWitness,controller:state.base}));assert.ok(near(state.base,a,1e-4),'Base point differs from actual click '+JSON.stringify({actual:state.base,witness:baseWitness}));
  await page.mouse.move(clicks[1].x,clicks[1].y);await frames();assert.deepEqual(await read(),before,'Transform preview mutated source');
  const atCommit=await aids();assert.ok(!atCommit.snap&&!atCommit.ortho&&!atCommit.polar,'Drafting aids changed during preview');await page.mouse.click(clicks[1].x,clicks[1].y);await frames();const witnesses=await clickWitness(page);assert.equal(witnesses.length,2,'Unexpected actual canvas click count');const b=witnesses[1].point;assert.ok(b,'No actual target-plane intersection');console.log('PR41_NATIVE_TARGET '+JSON.stringify({tool,planned:clicks[1],actualClick:witnesses[1]}));const after=await read(),old=before.find(e=>e.id===target.id),others=before.filter(e=>e.id!==target.id);
  const dx=b.x-a.x,dy=b.y-a.y,dz=(b.z||0)-(a.z||0),angle=Math.atan2(dy,dx),factor=Math.hypot(dx,dy)/referenceLength,cos=Math.cos(angle),sin=Math.sin(angle);
  const apply=p=>{const x=p.x-a.x,y=p.y-a.y,z=(p.z||0)-(a.z||0);if(tool==='move'||tool==='copy')return {x:p.x+dx,y:p.y+dy,z:(p.z||0)+dz};if(tool==='rotate')return {x:a.x+cos*x-sin*y,y:a.y+sin*x+cos*y,z:p.z||0};if(tool==='scale')return {x:a.x+x*factor,y:a.y+y*factor,z:(a.z||0)+z*factor};const dot=x*cos+y*sin;return {x:a.x+2*dot*cos-x,y:a.y+2*dot*sin-y,z:p.z||0};};
  const ids=new Set(before.map(e=>e.id)),creates=['copy','mirror'].includes(tool),edited=creates?after.find(e=>!ids.has(e.id)):after.find(e=>e.id===target.id);
  assert.ok(edited,'No committed entity');assert.equal(after.length,before.length+(creates?1:0));assert.deepEqual(after.filter(e=>others.some(o=>o.id===e.id)),others,'Unrelated entities changed');
  if(creates)assert.deepEqual(after.find(e=>e.id===target.id),old,tool+' mutated original');
  for(const k of pointKeys)assert.ok(near(edited.geometry[k],apply(old.geometry[k]),1e-3),'Independent '+tool+' '+k+' mismatch '+JSON.stringify({actual:edited.geometry[k],expected:apply(old.geometry[k])}));
  await capture('native-applied-'+tool);await esc();await page.locator('#hifi-btn-undo').click();await frames();assert.deepEqual(await read(),before,'Exact undo failed');for(const [key,id] of [['ortho','hifi-ortho-mode'],['polar','hifi-polar-mode'],['snap','hifi-snap-mode']])if((await aids())[key]!==prior[key])await page.locator('#'+id).click();return {id:target.id,applied:true,previewPure:true,undo:true,geometry:edited.geometry,aids:{prior,off,atCommit},clicks:witnesses};
 });
}
