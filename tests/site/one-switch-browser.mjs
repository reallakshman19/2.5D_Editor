/**
 * One switch between the drawing and the model, tools per mode, and Save back into the same file.
 *   node tests/site/one-switch-browser.mjs --site _site
 */
import assert from 'node:assert/strict';
import {drawLine,openBrowser,openEditor,openProject,option,serve} from './harness.mjs';

const site=await serve(option('--site','_site')),browser=await openBrowser(),done=text=>console.log('ok - '+text);
const lines=page=>page.evaluate(()=>window.__cadCoordinator.session.document?.entities.length??null);
const lit=page=>page.evaluate(()=>[...document.querySelectorAll('#hifi-mode-switch button.active')].map(b=>b.textContent.trim()));
const view=page=>page.evaluate(()=>{const r=window.__viewerShell.renderer,c=r._camera;return [...c.position.toArray(),c.zoom,c.right].map(v=>Math.round(v*1000)/1000);});
const tools=page=>page.evaluate(()=>[...document.querySelectorAll('#hifi-left-palette .hifi-rail-content>button')].filter(b=>b.checkVisibility()).map(b=>b.textContent.trim()));
const DRAW='#hifi-mode-draw',MODEL='#hifi-btn-piping';
async function switching(){
 const {page,context,errors,dialogs}=await openEditor(browser,site.url);
 await page.click(DRAW);assert.deepEqual(await lit(page),['2D Draw']);
 await drawLine(page,'LINE 0,0 6000,0');await drawLine(page,'LINE 0,0 0,4000');await page.waitForTimeout(300);
 await page.mouse.move(600,400);await page.mouse.wheel(0,-240);await page.waitForTimeout(500);const drawing=await view(page),drawTools=await tools(page);
 await openProject(page);assert.deepEqual(await lit(page),['Smart 2D Model']);await page.mouse.move(600,400);await page.mouse.wheel(0,240);await page.waitForTimeout(500);const model=await view(page),modelTools=await tools(page);
 assert.equal(await lines(page),null,'the drawing is set aside, not on screen');
 for(let i=0;i<10;i++){
  await page.click(DRAW);assert.equal(await lines(page),2);assert.deepEqual(await view(page),drawing);assert.deepEqual(await lit(page),['2D Draw']);
  await page.click(MODEL);assert.deepEqual(await view(page),model);assert.deepEqual(await lit(page),['Smart 2D Model']);
 }
 assert.equal(await page.evaluate(()=>window.__viewerShell.getRouteEngine().getState().model.routes.length),11);assert.equal(await page.locator('dialog[open]').count(),0);
 done('Ten switches keep lines, model and both views, and ask nothing');
 await page.click('#hifi-tab-three-edit');assert.deepEqual(await lit(page),['3D Edit']);await page.click(DRAW);assert.deepEqual(await lit(page),['2D Draw']);assert.equal(await lines(page),2);
 await page.click('#hifi-btn-undo');await page.waitForFunction(()=>window.__cadCoordinator.session.document.entities.length===1);await page.click('#hifi-btn-redo');await page.waitForFunction(()=>window.__cadCoordinator.session.document.entities.length===2);
 done('One mode is lit at a time, and undo still works after switching');
 for(const t of ['Line','Shapes','Dimension','Insert'])assert.ok(drawTools.includes(t)&&!modelTools.includes(t)||t==='Insert',t+' '+modelTools);
 for(const t of ['Pipe','Fitting','Support','Equipment','Guide'])assert.ok(modelTools.includes(t)&&!drawTools.includes(t),t);done('Each mode shows only its own tools');
 const box=await page.locator('#hifi-viewer-canvas').boundingBox();assert.ok(box.width*box.height/(1440*900)>.64,'canvas share '+box.width*box.height/(1440*900));
 assert.deepEqual(dialogs,[]);assert.deepEqual(errors,[]);await context.close();
}
/** A file dialog that hands out private files of the browser, so that real writing is tested. */
const picker=()=>{
 window.asked=[];const dir=()=>navigator.storage.getDirectory();
 window.showSaveFilePicker=async o=>{window.asked.push(o.suggestedName);if(window.cancelPick)throw new DOMException('no','AbortError');return (await dir()).getFileHandle((window.pickAs||'')+o.suggestedName,{create:true});};
 window.showOpenFilePicker=async()=>{window.asked.push('open');return [await (await dir()).getFileHandle(window.toOpen)];};
 window.readBack=async name=>(await (await (await dir()).getFileHandle(name)).getFile()).text();
};
async function saving(){
 const {page,context,errors,dialogs}=await openEditor(browser,site.url,{filePickers:true});await page.evaluate(picker);
 const asked=()=>page.evaluate(()=>window.asked),file=name=>page.evaluate(n=>window.readBack(n),name),state=page.locator('#hifi-document-state'),saved=()=>state.waitFor({state:'hidden'}),count=text=>(text.match(/\r?\nLINE\r?\n/g)||[]).length;
 await page.click(DRAW);await drawLine(page,'LINE 0,0 6000,0');assert.equal(await state.innerText(),'Unsaved changes');
 await page.evaluate(()=>{window.cancelPick=true;});await page.click('#hifi-btn-save');await page.waitForTimeout(200);assert.ok(await state.isVisible(),'a cancelled dialog saves nothing');await page.evaluate(()=>{window.cancelPick=false;window.asked=[];});
 await page.click('#hifi-btn-save');await saved();assert.deepEqual(await asked(),['drawing-2d.dxf']);assert.equal(count(await file('drawing-2d.dxf')),1);
 await drawLine(page,'LINE 0,0 0,4000');await page.keyboard.press('Control+s');await saved();assert.equal((await asked()).length,1,'the second save asks for no file');assert.equal(count(await file('drawing-2d.dxf')),2);
 done('Save writes the drawing back into the same file');
 // A new drawing must never end up in the file of the previous one.
 await page.click('#hifi-btn-new-dxf');await page.waitForFunction(()=>window.__cadCoordinator.session.document.entities.length===0);await drawLine(page,'LINE 0,0 10,0');await page.evaluate(()=>{window.pickAs='second-';});await page.click('#hifi-btn-save');await saved();
 assert.equal((await asked()).length,2);assert.equal(count(await file('drawing-2d.dxf')),2);assert.equal(count(await file('second-drawing-2d.dxf')),1);done('A new drawing asks for its own file');
 // Open from disk, change, save: the same file, no second question. The drawing stays as it was.
 await openProject(page);await page.evaluate(()=>{window.pickAs='';window.asked=[];});await page.click('#hifi-btn-save-as');await page.waitForFunction(()=>window.asked.length===1);await page.waitForFunction(()=>/^Saved /.test(document.getElementById('hifi-status-text').textContent));
 await page.evaluate(()=>{window.toOpen=window.asked[0];window.asked=[];});await page.click('#hifi-btn-open-pcf');await page.waitForFunction(()=>window.asked[0]==='open');await page.waitForTimeout(600);
 await page.evaluate(()=>window.__viewerShell.getRouteEngine().executeAsync({type:'EDIT_STEEL_MEMBERS',payload:{operation:'move',routeIds:['C1'],delta:{x:100,y:0,z:0},joined:'FOLLOW',columns:'PLUMB'},meta:{source:'test'}}));
 await state.waitFor();await page.click('#hifi-btn-save');await saved();assert.deepEqual(await asked(),['open']);
 const project=JSON.parse(await file(await page.evaluate(()=>window.toOpen)));assert.equal(project.model.routes.find(r=>r.id==='C1').nodes[0].x,100);await page.click(DRAW);assert.equal(await lines(page),1);
 done('A project opened from disk is saved back into it');
 assert.deepEqual(dialogs,[]);assert.deepEqual(errors,[]);await context.close();
}
async function phone(){
 const {page,context,errors}=await openEditor(browser,site.url,{width:390,height:844});await openProject(page);
 for(const id of [DRAW,MODEL,'#hifi-tab-three-edit','#hifi-menu-file-button','#hifi-btn-save','#hifi-menu-export-button']){const b=await page.locator(id).boundingBox();assert.ok(b&&b.x>=0&&b.x+b.width<=390&&b.height>=32,id+' '+JSON.stringify(b));}
 await page.click('#hifi-menu-file-button');const m=await page.locator('#hifi-menu-file').boundingBox();assert.ok(m.x>=0&&m.x+m.width<=390);
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),390);done('The switch, File, Export and Save are reachable on a phone');assert.deepEqual(errors,[]);await context.close();
}
let failed=0;for(const [i,r] of (await Promise.allSettled([switching(),saving(),phone()])).entries())if(r.status==='rejected'){failed++;console.error('not ok',['switching','saving','phone'][i],r.reason);}
await browser.close();site.close();process.exitCode=failed?1:0;
