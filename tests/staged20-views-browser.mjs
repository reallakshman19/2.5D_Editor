import {discardUnsavedWork} from './unsaved-work-answer.mjs';
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {attachThreeEditEvidence} from './three-edit-browser-evidence.mjs';
export async function replayStaged20Views(context,address,file){
 const page=await context.newPage(),evidence=await attachThreeEditEvidence(page,'R21-views'),receipt={views:[],errors:[]};page.on('pageerror',e=>receipt.errors.push(e.message));page.on('dialog',d=>d.accept());await discardUnsavedWork(page);
 const bytes=await readFile(file);receipt.sourceSha256=createHash('sha256').update(bytes).digest('hex');
 const persist=()=>writeFile('artifacts/three-edit/R21-views-receipt.json',JSON.stringify(receipt,null,2));
 try{
  await page.setViewportSize({width:1800,height:1100});await page.goto(address.replace('/__engineering-test','/index.html'),{waitUntil:'domcontentloaded'});await page.waitForFunction(()=>!!window.__viewerShell?.getRouteEngine?.(),null,{timeout:60000});await page.locator('#hifi-btn-piping').click();
  await page.locator('#hifi-input-project').setInputFiles({name:'R19-final.solidplan',mimeType:'application/json',buffer:bytes});await page.waitForFunction(()=>window.__viewerShell.getRouteEngine().getDerivedComponents().length===20,null,{timeout:30000});
  const original=await page.evaluate(()=>window.__viewerShell.getRouteEngine().getState().model);assert.equal(original.routes.length,1);
  const capture=async(name,three,preset,range=null)=>{
   const row=await page.evaluate(async({three,preset,range})=>{
    const s=window.__viewerShell,t=window.__threeEdit,r=three?t.renderer:s.renderer,T=r.getThree(),{toThree}=await import('/geometry/pipe-geometry.js'),{componentBounds}=await import('/js/ui/three-edit-view-tools.js'),cs=s.getRouteEngine().getDerivedComponents(),frame=()=>new Promise(requestAnimationFrame);
    s.setSharedSelection([],null);await frame();r.setView(preset);const allBox=componentBounds(r,cs,false);
    if(!allBox||allBox.isEmpty())throw Error('No model geometry bounds');
    if(range){const [x0,x1,z0,z1]=range,b=new T.Box3();for(const x of [x0,x1])for(const y of [-150,150])for(const z of [z0,z1])b.expandByPoint(toThree({x,y,z}));r._fitCameraToSphere(b.getBoundingSphere(new T.Sphere()),preset);}
    else if(three){r._fitCameraToSphere(allBox.getBoundingSphere(new T.Sphere()),preset);}
    else {r.fitAll();}
    r.renderNow();await frame();await frame();r.renderNow();
    const rect=r._renderer.domElement.getBoundingClientRect(),project=p=>{const v=toThree(p),q=r.projectWorldToNdc(v.x,v.y,v.z);return q&&{x:q.x,y:q.y};},a=project({x:0,y:0,z:0}),b=project({x:36000,y:0,z:0}),width=Math.hypot((a.x-b.x)*rect.width/2,(a.y-b.y)*rect.height/2);
    const owners=cs.map(c=>({id:c.id,type:c.type,batched:r._pipeBatches.entries.has(c.id),roots:[...(r._componentRoots.roots.get(c.id)||[])].filter(x=>x.parent).length}));
    return {name:preset,profile:r._visualProfile,preset:r._activeViewPreset,range,screenSpanPx:width,viewport:{width:rect.width,height:rect.height},owners,componentCount:cs.length,rendererCount:r._compIndex.size};
   },{three,preset,range});
   receipt.views.push({capture:name,...row});await persist();await evidence.capture(name);
   assert.equal(row.componentCount,20);assert.equal(row.preset,preset);assert.equal(row.owners.filter(x=>x.batched||x.roots>0).length,20);
   if(!range)assert.ok(row.screenSpanPx>250,'Model endpoints must have visible separation, not end-on');
   assert.deepEqual(await page.evaluate(()=>window.__viewerShell.getRouteEngine().getState().model),original,'Camera and workspace switching must not mutate model');
  };
  await page.locator('#hifi-btn-mode-draft2d').click();await capture('R21-01-2D-plan',false,'plan');await capture('R21-02-2D-elevation',false,'front');
  await page.locator('#hifi-btn-toggle-stick').click();await capture('R21-03-2p5D-ISO',false,'iso-ne');await capture('R21-04-2p5D-tee-detail',false,'iso-ne',[20500,21500,-150,3250]);
  await page.locator('#hifi-tab-three-edit').click();await page.waitForFunction(()=>window.__threeEdit.getComponents().length===20);await capture('R21-05-3D-overview',true,'iso-ne');
  for(const [name,x] of [['support-1',1000],['flange-1',3000],['valve',9000],['flange-2',15000],['tee',21000],['support-2',27000],['reducer',33000]])await capture('R21-3D-'+name,true,'iso-ne',[x-250,x+250,-160,160]);
  receipt.status='PASS';assert.deepEqual(receipt.errors,[]);return receipt;
 }catch(e){receipt.status='FAIL';receipt.failure=String(e);await evidence.failure(e);throw e;}finally{await persist();await page.close();}
}
