import {discardUnsavedWork} from './unsaved-work-answer.mjs';
import {verifyPaletteMatrix} from './workspace-palette-matrix-browser.mjs';
import {verifyWorkspaceOverlays} from './workspace-overlay-browser.mjs';
import {verifyWorkspaceCommandLifecycle} from './workspace-command-lifecycle-browser.mjs';
import {verifyWorkspaceUiResponsive} from './workspace-ui-responsive-browser.mjs';
import assert from 'node:assert/strict';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {attachThreeEditEvidence} from './three-edit-browser-evidence.mjs';
import {findNativeLinePick} from './compact20-desktop-native-transforms.mjs';
const overlap=(a,b)=>Math.max(0,Math.min(a.x+a.width,b.x+b.width)-Math.max(a.x,b.x))*Math.max(0,Math.min(a.y+a.height,b.y+b.height)-Math.max(a.y,b.y));
export async function runWalkoutBatchTwo(context,address){
 const page=await context.newPage(),rows=[],errors=[],dir='artifacts/three-edit';
 await mkdir(dir,{recursive:true});const evidence=await attachThreeEditEvidence(page,'walkout-batch2');
 page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());await discardUnsavedWork(page);
 const frames=()=>page.evaluate(async()=>{await new Promise(requestAnimationFrame);await new Promise(requestAnimationFrame);});
 const read=()=>page.evaluate(()=>window.__viewerShell.getRouteEngine().getState().model);
 const persist=()=>writeFile(dir+'/W03-W04-browser.json',JSON.stringify({rows,errors},null,2));
 const run=async(name,fn)=>{try{const prior=errors.length;const observed=await fn();assert.equal(errors.length,prior);rows.push({name,status:'PASS',observed});}catch(e){rows.push({name,status:'FAIL',error:e.message,stack:e.stack});await evidence.capture('W03-W04-FAIL-'+name.replace(/[^a-z0-9_-]/gi,'-')).catch(()=>{});}finally{console.log('WALKOUT_BATCH2 '+JSON.stringify(rows.at(-1)));await persist();}};
 const click=selector=>page.locator(selector).click(),panel=page.locator('#hifi-panel-three-edit'),btn=label=>panel.getByRole('button',{name:label,exact:true});
 const switchTab=async selector=>{const l=page.locator(selector);if(!await l.evaluate(e=>e.classList.contains('active')))await l.click();},viewer=()=>switchTab('#hifi-mode-switch [data-source]'),three=()=>switchTab('#hifi-tab-three-edit'),visible=async loc=>{const b=await loc.boundingBox();assert.ok(b&&b.width>0&&b.height>0);return b;};
 const hit=async loc=>{assert.ok(await loc.evaluate(e=>{const r=e.getBoundingClientRect(),n=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return n===e||e.contains(n);}),'Control is not hit-testable');};
 try{
 await page.setViewportSize({width:1440,height:900});await page.goto(address.replace('/__engineering-test','/index.html'),{waitUntil:'domcontentloaded'});await page.waitForFunction(()=>!!window.__viewerShell&&!!window.__threeEdit&&!!window.__hudApi);
 await click('#hifi-btn-piping');await click('#hifi-btn-mode-draft2d');await frames();
 const matrix=async(native,loaded)=>{const path=dir+'/palette-matrix-'+(native?'native':'engineering')+'-'+(loaded?'loaded':'blank')+'.json';const persist=result=>writeFile(path,JSON.stringify(result,null,2));const result=await verifyPaletteMatrix(page,{native,loaded,onReceipt:persist});await persist(result);assert.equal(result.errors.length,0);assert.equal(result.failed,0,result.rows.filter(x=>x.status==='FAIL').map(x=>x.mode+'/'+x.command+': '+x.error).join('\n'));return {passed:result.passed,failed:result.failed,slowClicks:result.rows.filter(x=>x.clickMs>4000).map(({mode,command,clickMs})=>({mode,command,clickMs}))};};
 await run('U03-B engineering blank palette authority (82)',async()=>await matrix(false,false));
 await click('#hifi-btn-mode-draft2d');
 await run('F8 command-bar PLINE source transaction',async()=>{
  const before=await read(),cmd=page.locator('#hifi-cad-cmd-input');await cmd.fill('PLINE 0,0,0 1000,0,250 1000,2000,500 OD=100');await cmd.press('Enter');
  await page.waitForFunction(n=>window.__viewerShell.getRouteEngine().getState().model.routes.length===n,before.routes.length+1,{timeout:10000});const after=await read(),route=after.routes.find(r=>!before.routes.some(x=>x.id===r.id));assert.deepEqual(route.nodes.map(({x,y,z})=>({x,y,z})),[{x:0,y:0,z:0},{x:1000,y:0,z:250},{x:1000,y:2000,z:500}]);assert.equal(route.segments.length,2);return {route:route.id,nodes:3,segments:2};
 });
 await run('F7 actual 3D guide area and distance receipts; Escape in form',async()=>{
  await three();const before=await read();await btn('Create guide').click();const create=panel.getByLabel('Create construction guide',{exact:true});await create.getByLabel('Guide type').selectOption('RECTANGLE');await create.getByLabel('Guide XYZ points in mm').fill('100,200,300\n3100,1200,300');await create.getByRole('button',{name:'Apply construction guide',exact:true}).click();
  await page.waitForFunction(n=>(window.__viewerShell.getRouteEngine().getState().model.guides||[]).length===n,(before.guides||[]).length+1);const source=await read(),g=source.guides.at(-1);await page.waitForFunction(id=>window.__threeEdit.getComponents().some(c=>c.id===id),g.id);await page.evaluate(id=>window.__threeEdit.select(id),g.id);
  await btn('Guide area').click();const status=panel.locator('.three-edit-operation-status');await page.waitForFunction(()=>document.querySelector('.three-edit-operation-status')?.textContent?.includes('3000000'));const area=await status.textContent();assert.ok(Math.abs(parseFloat(area)-3000000)<1e-6,area);
  await btn('Create guide').click();await create.getByLabel('Guide type').selectOption('LINE');await create.getByLabel('Guide XYZ points in mm').fill('0,0,0\n3000,4000,12000');await create.getByRole('button',{name:'Apply construction guide',exact:true}).click();
  await page.waitForFunction(n=>(window.__viewerShell.getRouteEngine().getState().model.guides||[]).length===n,source.guides.length+1);const withLine=await read(),line=withLine.guides.at(-1);await page.waitForFunction(id=>window.__threeEdit.getComponents().some(c=>c.id===id),line.id);await page.evaluate(id=>window.__threeEdit.select(id),line.id);
  await btn('Guide dist').click();await page.waitForFunction(()=>document.querySelector('.three-edit-operation-status')?.textContent?.includes('13000'));const dist=await status.textContent();assert.ok(Math.abs(parseFloat(dist)-13000)<1e-6,dist);
  await btn('Rotate').click();const rotate=panel.getByLabel('rotate construction guide',{exact:true});await rotate.waitFor();const field=rotate.getByLabel('Guide rotation axis');await field.focus();await page.keyboard.press('Escape');await rotate.waitFor({state:'detached'});assert.deepEqual(await read(),withLine);await evidence.capture('W03-measurement-and-escape');return {area,distance:dist,pure:true};
 });
 await run('F6 twelve actual 3D draft retire and Escape journeys',async()=>{
  await three();const source=await read(),line=source.guides.find(g=>g.path?.kind==='LINE');assert.ok(line,'Actual spatial LINE needed');await page.evaluate(id=>window.__threeEdit.select(id),line.id);const out=[];
  for(const first of ['Rotate','Copy','Guide scale'])for(const next of ['Edit endpoint','Reroute pipe','Create guide','Escape']){
   await btn(first).click();const name=first==='Rotate'?'rotate construction guide':first==='Copy'?'copy construction guide':'scale construction guide',form=panel.getByLabel(name,{exact:true});await form.waitFor({state:'visible'});
   if(next==='Escape'){const input=form.locator('input,select').first();await input.focus();await page.keyboard.press('Escape');}
   else await btn(next).click();await form.waitFor({state:'detached'});
   if(next==='Create guide'){const create=panel.getByLabel('Create construction guide',{exact:true});await create.waitFor();await create.getByLabel('Guide type').focus();await page.keyboard.press('Escape');await create.waitFor({state:'detached'});}
   assert.deepEqual(await read(),source);out.push({first,next,sourceUnchanged:true});
  }await evidence.capture('W03-twelve-command-retire');return out;
 });
 for(const [width,height] of [[1440,900],[1920,1080],[1100,800]]){
  await page.setViewportSize({width,height});await frames();
  await run('F10 tool rail and command launcher '+width,async()=>{await three();const strip=panel.locator('.three-edit-toolbar .hifi-rail-content'),launcher=page.locator('#hifi-btn-find'),results=[];for(const fraction of [0,.5,1]){await strip.evaluate((e,f)=>{e.scrollTop=(e.scrollHeight-e.clientHeight)*f;},fraction);await frames();const a=await visible(launcher),b=await visible(strip);assert.equal(overlap(a,b),0);assert.equal(overlap(await visible(panel.locator('.three-edit-canvas')),b),0);await hit(launcher);results.push({fraction,scroll:await strip.evaluate(e=>e.scrollTop)});}await launcher.click();const search=panel.getByRole('dialog',{name:'3D Edit commands'});await search.waitFor();await page.keyboard.press('Escape');await search.waitFor({state:'hidden'});await evidence.capture('W04-command-strip-'+width);return results;});
  await run('F12 active tool and TopoFix '+width,async()=>{await viewer();await page.keyboard.press('Escape');const topo=page.getByRole('button',{name:'Open shared TopoFix',exact:true}),pill=page.locator('#hifi-canvas-active-pill');const results=[];for(const selector of ['#hifi-tool-rectangle','#hifi-tool-circle','#hifi-tool-line']){await click(selector);await frames();assert.equal(overlap(await visible(topo),await visible(pill)),0);await hit(topo);results.push(await pill.textContent());await page.keyboard.press('Escape');}await evidence.capture('W04-topofix-'+width);return results;});
  await run('F13 actual catalogue controls '+width,async()=>{
   await viewer();await click('#hifi-btn-masterdb');const d=page.getByRole('dialog',{name:'Component catalogue'});await d.waitFor();
   try{const results=[],family=d.getByLabel('Catalogue family');
    for(const [kind,labels] of [['VALVE',['Catalogue family','Catalogue nominal size','Catalogue type','Catalogue search','Catalogue Class']],['PIPE',['Catalogue Schedule']]]){
     await family.selectOption(kind);await page.waitForFunction(k=>{const d=document.querySelector('dialog.designer-catalogue');return d?.querySelector('[aria-label="Catalogue family"]')?.value===k&&d.querySelector('[aria-live="polite"]')?.textContent.includes('source rows loaded')&&d.querySelector('[data-record-id]');},kind);
     for(const label of labels){const l=d.getByLabel(label,{exact:true});await l.waitFor({state:'visible',timeout:5000});await l.scrollIntoViewIfNeeded();const b=await visible(l);assert.ok(b.width>=48,label+' compressed');await hit(l);results.push({family:kind,label,width:b.width});}
    }await evidence.capture('W04-catalogue-'+width);return results;
   }finally{if(await d.isVisible())await d.getByRole('button',{name:'Close',exact:true}).click();}
  });
  await run('F4 BM1 explicit reopen '+width,async()=>{await click('#hifi-btn-piping');const bm1=page.getByRole('button',{name:'BM1 benchmark',exact:true});const dash=page.locator('.hifi-bm1-dashboard-panel');if(!await dash.isVisible()||await dash.evaluate(e=>e.classList.contains('collapsed')))await bm1.click();await dash.waitFor({state:'visible'});await click('#hifi-tool-rectangle');await page.keyboard.press('Escape');assert.ok(await dash.evaluate(e=>e.classList.contains('collapsed')));await bm1.click();assert.equal(await dash.evaluate(e=>e.classList.contains('collapsed')),false);const action=dash.locator('[data-bm1-action]').first(),toggle=dash.locator('[data-bm1-panel-toggle]');await action.waitFor({state:'visible'});await hit(action);assert.equal(await toggle.getAttribute('aria-expanded'),'true');assert.ok(await page.locator('#hifi-btn-bm1-dashboard').evaluate(e=>e.classList.contains('active')));await toggle.click();assert.equal(await toggle.getAttribute('aria-expanded'),'false');await bm1.click();assert.equal(await toggle.getAttribute('aria-expanded'),'true');await bm1.click();await dash.waitFor({state:'hidden'});assert.equal(await page.locator('#hifi-btn-bm1-dashboard').evaluate(e=>e.classList.contains('active')),false);return {expanded:true,explicitCollapse:true,reopen:true,toolbarVisibility:true};});
 }
 // Reuse the already booted engineering workspace: a second full WebGL app
 // timed out on the D-drive runner before any U03 observations.
 await run('U03 engineering command lifecycle across piping and line diagram',async()=>await verifyWorkspaceCommandLifecycle(page));
 await run('U04 overlay retirement and theme link',async()=>await verifyWorkspaceOverlays(page));
 await run('U03-B engineering loaded palette authority (82)',async()=>await matrix(false,true));
 await run('F11 and F13 actual rack selection bar and XYZ fields',async()=>{
  await viewer();const name='benchmark-piping-rack.dxf',bytes=await readFile('test/'+name);await page.locator('#hifi-input-pcf').setInputFiles({name,mimeType:'application/dxf',buffer:bytes});await page.waitForFunction(n=>window.__viewerShell.getCadSession().hasDocument()&&window.__viewerShell.getCadSession().sourceName===n,name);await click('#hifi-btn-mode-draft2d');await click('[data-view="plan"]');await frames();
  const picked=await findNativeLinePick(page);assert.ok(picked);await page.mouse.click(picked.x,picked.y);await frames();assert.deepEqual(await page.evaluate(()=>window.__viewerShell.getCadSession().selectionManager.getIds()),[picked.id]);
  if(await page.locator('#hifi-inspector-shell').evaluate(e=>e.classList.contains('collapsed')))await click('#hifi-inspector-toggle');
  const badge=page.locator('#hifi-canvas-view-badge'),cube=page.locator('#hifi-view-cube-overlay'),host=page.locator('#hifi-viewer-stage .edit-bar'),results=[];
  for(const [width,height] of [[1440,900],[1920,1080],[1100,800]]){await page.setViewportSize({width,height});await frames();for(const show of [false,true]){if(await cube.isVisible()!==show)await click('#hifi-btn-view-cube');await frames();assert.equal(overlap(await visible(badge),await visible(host)),0);if(show)assert.equal(overlap(await visible(cube),await visible(host)),0);for(const name of ['Move selection','Rotate selection','Delete selection'])await hit(host.getByRole('button',{name,exact:true}));results.push({width,cube:show});}for(const key of ['start.x','start.y','start.z','end.x','end.y','end.z']){const loc=page.locator('[data-cad-field="'+key+'"]');const b=await visible(loc);assert.ok(b.width>=45,key+' width '+b.width);}await evidence.capture('W04-rack-'+width);}
  return {layouts:results,fields:18};
 });
 await run('U05 native selection survives twenty real workspace transfers',async()=>{
  await viewer();const before=await page.evaluate(()=>{const s=window.__viewerShell.getCadSession();return {revision:s.document.revision,ids:s.selectionManager.getIds(),count:s.document.entities.length};});
  assert.ok(before.ids.length,'Actual rack selection required');
  const observations=[];for(let i=0;i<10;i++){await three();await frames();assert.deepEqual(await page.evaluate(()=>window.__threeEdit.getSelection()),before.ids);await viewer();await frames();const after=await page.evaluate(()=>{const s=window.__viewerShell.getCadSession();return {revision:s.document.revision,ids:s.selectionManager.getIds(),count:s.document.entities.length};});assert.deepEqual(after,before);observations.push({cycle:i+1,transfers:2,selection:after.ids.length,sourceUnchanged:true});}
  return observations;
 });
 await run('U02 responsive palette, compact command inventory and catalogue (loaded)',async()=>await verifyWorkspaceUiResponsive(page));
 await run('U03-B native loaded palette authority (82)',async()=>await matrix(true,true));
 await click('#hifi-btn-new-dxf');await page.waitForFunction(()=>window.__viewerShell.getCadSession().hasDocument()&&window.__viewerShell.getCadSession().document.entities.length===0);
 await run('U02 responsive palette, compact command inventory and catalogue (blank)',async()=>await verifyWorkspaceUiResponsive(page));
 await run('U03-B native blank palette authority (82)',async()=>await matrix(true,false));

 }finally{await persist();await page.close();}
 return {rows,errors,passed:rows.filter(r=>r.status==='PASS').length,failed:rows.filter(r=>r.status==='FAIL').length};
}
