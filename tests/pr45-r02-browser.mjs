import {discardUnsavedWork} from './unsaved-work-answer.mjs';
import assert from 'node:assert/strict';
import {readFile,rename,mkdtemp,rm,mkdir,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
const source=page=>page.evaluate(async()=>{const s=window.__viewerShell,e=s.getRouteEngine(),cad=s.getCadSession(),{nativeSourceWitness}=await import('/tests/native-source-witness.mjs');return {model:JSON.stringify(e.getState().model),revision:e.getModelRevision(),history:e.getState().history.undoStack.length,native:cad.hasDocument(),drawing:await nativeSourceWitness(cad)};});
const frame=page=>page.evaluate(()=>new Promise(requestAnimationFrame));
const active=page=>page.locator('#hifi-left-palette button.active[data-hifi-tool]').evaluateAll(nodes=>nodes.map(n=>n.dataset.hifiTool));
async function idle(page){await page.waitForFunction(()=>{const h=window.__hudApi.getState();return window.__viewerShell.getCadSession().hasDocument()?h.mode==='cad-tool'&&h.cadToolState?.family==='idle':h.mode==='idle';});assert.deepEqual(await active(page),[]);}
const click=(page,id)=>page.locator('#'+id).click();
async function boot(page,address){await page.goto(address.replace('/__engineering-test','/index.html'),{waitUntil:'domcontentloaded'});await page.waitForFunction(()=>Boolean(window.__viewerShell?.getRouteEngine?.()&&window.__hudApi));}
export async function runPr45R02(context,address){
 const rows=[],dir='artifacts/three-edit';await mkdir(dir,{recursive:true});
 const run=async(name,fn)=>{try{rows.push({name,status:'PASS',observed:await fn()});}catch(e){rows.push({name,status:'FAIL',error:e.stack||e.message});}console.log('PR45_R02_CASE '+JSON.stringify(rows.at(-1)));await writeFile(join(dir,'pr45-r02.json'),JSON.stringify(rows,null,2));};
 const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());await discardUnsavedWork(page);
 const snapshot=resolve('data/catalogue/snapshot'),temp=await mkdtemp(resolve('data/catalogue/.pr45-catalogue-')),backup=join(temp,'snapshot');let parked=false;
 try{
  // Use actual pinned prepared files, then temporarily remove them from the HTTP server's real filesystem.
  // No synthetic responses, request interception, substitute catalogue or changed production API.
  const manifest=JSON.parse(await readFile(join(snapshot,'manifest.json'),'utf8'));
  await rename(snapshot,backup);parked=true;
  await boot(page,address);
  await run('CF1 direct blank Line diagram startup, native-only refusal',async()=>{
   const before=await source(page);assert.equal(before.native,false);assert.equal(JSON.parse(before.model).routes.length,0);
   assert.equal(await page.locator('#hifi-btn-piping').getAttribute('aria-pressed'),'false');
   await click(page,'hifi-btn-toggle-stick');assert.ok(await page.locator('#hifi-btn-toggle-stick').evaluate(n=>n.classList.contains('active')));
   await click(page,'hifi-btn-piping');assert.ok(await page.locator('#hifi-btn-toggle-stick').evaluate(n=>n.classList.contains('active')));
   for(const id of ['hifi-tool-block','hifi-btn-convert-ocr'])assert.ok(await page.locator('#'+id).evaluate(n=>Boolean(n.closest('[hidden]'))),id+' is not offered for the model');
   await click(page,'hifi-tool-line');await page.waitForFunction(()=>window.__hudApi.getState().mode==='line-draw');assert.deepEqual(await active(page),['line']);await page.keyboard.press('Escape');await idle(page);assert.deepEqual(await source(page),before);return {refused:2,engineeringLine:true,sourceUnchanged:true};
  });
  await run('CF2 actual unavailable catalogue persists warning through filtering',async()=>{
   const before=await source(page),missing=page.waitForResponse(r=>r.url().endsWith('/data/catalogue/snapshot/manifest.json')&&r.status()===404);
   await click(page,'hifi-btn-masterdb');const dialog=page.getByRole('dialog',{name:'Component catalogue'});await missing;await page.waitForFunction(()=>document.querySelector('dialog.designer-catalogue')?.dataset.catalogueState==='unavailable');
   const retry=dialog.getByRole('button',{name:'Retry catalogue'});assert.equal(await retry.count(),1);
   await dialog.getByLabel('Catalogue search').fill('pipe');await dialog.getByRole('button',{name:'Clear filters'}).click();assert.equal(await retry.count(),1);assert.match(await dialog.innerText(),/prepare:runtime/);assert.equal(await dialog.locator('[data-record-id]').count(),0);assert.deepEqual(await source(page),before);return {actualHttpStatus:404,records:0,retryPreserved:true};
  });
  await rename(backup,snapshot);parked=false;
  await run('CF3 restore real pinned catalogue and retry without reload',async()=>{
   const d=page.getByRole('dialog',{name:'Component catalogue'});await d.getByRole('button',{name:'Retry catalogue'}).click();await page.waitForFunction(()=>document.querySelector('dialog.designer-catalogue')?.dataset.catalogueState==='ready');
   const count=manifest.families.find(f=>f.family==='PIPE').rowCount;assert.ok(count>0);assert.match(await d.innerText(),new RegExp(count+' source rows loaded'));assert.ok(await d.locator('[data-record-id]').count()>0);await d.getByRole('button',{name:'Close',exact:true}).click();return {revision:manifest.revision,count};
  });
  await run('CF4 direct FL to CH engineering pick transition (no intermediate Escape)',async()=>{
   const before=await source(page);await click(page,'hifi-tool-fillet');await page.waitForFunction(()=>window.__hudApi.getState().activeTool==='FILLET');assert.deepEqual(await active(page),['fillet']);await click(page,'hifi-tool-chamfer');await page.waitForFunction(()=>window.__hudApi.getState().activeTool==='CHAMFER');assert.deepEqual(await active(page),['chamfer']);await page.keyboard.press('Escape');await idle(page);assert.deepEqual(await source(page),before);return {transition:'FL→CH',sourceUnchanged:true};
  });
  await run('CF5 actual loaded rack view, macro and sync controls at three widths',async()=>{
   const name='benchmark-piping-rack.dxf',bytes=await readFile('test/'+name);await page.locator('#hifi-input-pcf').setInputFiles({name,mimeType:'application/dxf',buffer:bytes});await page.waitForFunction(n=>window.__viewerShell.getCadSession().hasDocument()&&window.__viewerShell.getCadSession().sourceName===n,name);const before=await source(page);assert.ok(before.drawing.count>0);
   const observations=[];for(const width of [1440,1100,390]){await page.setViewportSize({width,height:900});await frame(page);for(const id of ['hifi-btn-fit-main','hifi-btn-macro-toggle','hifi-btn-incremental-sync']){const b=page.locator('#'+id);await b.scrollIntoViewIfNeeded();const r=await b.boundingBox();assert.ok(r&&r.width>0&&r.x>=0&&r.x+r.width<=width&&r.y>=0&&r.y+r.height<=900,id+' '+JSON.stringify(r));assert.ok(await b.evaluate(n=>{const r=n.getBoundingClientRect(),hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return hit===n||n.contains(hit);}));}await page.keyboard.press('Escape');observations.push({width,controls:3,onScreen:true});}assert.deepEqual(await source(page),before);return observations;
  });
  await run('GF1 native FL to CH without stale highlight or source changes',async()=>{
   await page.setViewportSize({width:1440,height:900});const before=await source(page);assert.equal(before.native,true);
   await click(page,'hifi-tool-fillet');await page.waitForFunction(()=>String(window.__hudApi.getState().cadToolState?.tool).toLowerCase()==='fillet');assert.deepEqual(await active(page),['fillet']);
   await click(page,'hifi-tool-chamfer');await page.waitForFunction(()=>String(window.__hudApi.getState().cadToolState?.tool).toLowerCase()==='chamfer');assert.deepEqual(await active(page),['chamfer']);await page.keyboard.press('Escape');await idle(page);assert.deepEqual(await source(page),before);return {native:true,transition:'FL→CH'};
  });
  await run('GF2 prepared catalogue family browsing and no page exceptions',async()=>{
   await click(page,'hifi-btn-piping');const before=await source(page);await click(page,'hifi-btn-masterdb');const d=page.getByRole('dialog',{name:'Component catalogue'}),observations=[];
   for(const family of ['PIPE','VALVE','FLANGE']){await d.getByLabel('Catalogue family').selectOption(family);const layout=manifest.layoutReferences,count=manifest.families.find(f=>f.family===family).rowCount+(layout?.family===family?layout.rowCount:0);await page.waitForFunction(({family,count})=>{const d=document.querySelector('dialog.designer-catalogue');return d?.dataset.catalogueState==='ready'&&d.querySelector('[aria-label="Catalogue family"]').value===family&&d.querySelector('[aria-live="polite"]').textContent.includes(count+' source rows loaded');},{family,count});observations.push({family,count});}
   await d.getByRole('button',{name:'Close',exact:true}).click();assert.deepEqual(await source(page),before);assert.deepEqual(errors,[]);return observations;
  });
 }finally{if(parked)await rename(backup,snapshot);await rm(temp,{recursive:true,force:true});await page.close();}
 return {planned:7,passed:rows.filter(r=>r.status==='PASS').length,failed:rows.filter(r=>r.status==='FAIL').length,rows};
}
