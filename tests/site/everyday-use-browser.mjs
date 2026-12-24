/**
 * Everyday faults that must stay fixed, checked on the packed site as a user meets them.
 *   node tests/site/everyday-use-browser.mjs --site _site
 */
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {frame,drawLine,download,openBrowser,openEditor,openProject,option,readGlb,serve} from './harness.mjs';

const site=await serve(option('--site','_site')),browser=await openBrowser(),done=text=>console.log('ok - '+text);
const model=page=>page.evaluate(()=>window.__viewerShell.getRouteEngine().getState().model);
async function steel(){
 const {page,context,errors}=await openEditor(browser,site.url);await openProject(page);
 // Auto Tee leaves the frame alone.
 const before=JSON.stringify(await model(page));await page.evaluate(()=>window.__viewerShell.getRouteEngine().getAutoTeeCandidate(null,null)).then(c=>assert.equal(c,null));
 await page.evaluate(()=>document.getElementById('hifi-btn-auto-tee')?.click());await page.waitForTimeout(400);assert.equal(JSON.stringify(await model(page)),before);done('Auto Tee does not touch steel');
 // The default view shows lines; the GLB still holds finished solids with names.
 const {name,bytes}=await download(page,'hifi-btn-export-glb'),{json}=readGlb(bytes);
 assert.equal(name,'Steel frame sample.glb');const named=json.nodes.filter(n=>n.mesh!==undefined),types=json.meshes.flatMap(m=>m.primitives.map(p=>p.mode??4));
 assert.equal(named.length,11);assert.ok(types.every(t=>t===4),'only solid faces');assert.ok(named.some(n=>n.name==='C1 UC 203x203x46'));assert.equal(new Set(named.map(n=>n.name)).size,11);
 const top=json.nodes[json.scenes[0].nodes[0]];assert.deepEqual([top.name,...top.children.map(i=>json.nodes[i].name)],['Steel frame sample','Steel']);assert.deepEqual(json.materials.map(m=>m.name),['Steel S355 UC','Steel S355 UB']);
 assert.equal(json.asset.extras.engineeringProject.model.routes.length,11);done('GLB from the line view has 11 named solids, one material per section family and the editable project');
 // Column C1 is 4.5 m tall and stands on the origin: metres, Y up.
 const c1=json.nodes.find(n=>/^C1 /.test(n.name)),box=json.accessors[json.meshes[c1.mesh].primitives[0].attributes.POSITION],at=c1.matrix.slice(12);
 assert.ok(Math.abs(box.max[1]+at[1]-4.5)<.02&&Math.abs(box.min[1]+at[1])<.02,'C1 keeps its height');
 assert.deepEqual(errors,[]);await context.close();
}
async function clash(){
 // One pipe goes straight through column C1. Nothing else clashes: members that meet are joints.
 const project=JSON.parse(readFileSync(frame,'utf8')),node=(id,x)=>({id,x,y:0,z:1000});
 project.model.routes.push({...project.model.routes[0],id:'P1',nodes:[node('a',-800),node('b',800)],segments:[{id:'s1',from:'a',to:'b',kind:'PIPE'}],spec:{size:'DN100',pipeline:'L-1',custom:{odMm:114.3,wallThicknessMm:6.02}}});
 const {page,context,errors}=await openEditor(browser,site.url);await openProject(page,{name:'pipe-through-column.eng25d',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(project))},12);
 await page.evaluate(()=>[...document.querySelectorAll('button')].find(b=>/^(Engineering )?diagnostics$/i.test(b.textContent.trim())).click());
 await page.getByRole('button',{name:'Detailed physical contacts'}).click();await page.waitForFunction(()=>document.querySelector('.engineering-contact-results')?.childElementCount>0,null,{timeout:30000});
 const report=await page.locator('dialog[open]').innerText();assert.match(report,/OPEN_END: 2\b/,'only the pipe has open ends');assert.match(report,/12 solids/);
 assert.match(report,/CONNECTED_SURFACE_CONTACT: 19 · MESH_SURFACE_CONTACT: 1\b/);assert.match(report,/\nMESH_SURFACE_CONTACT[^\n]*C1:[^\n]*P1:/);done('A pipe through a column is the only clash; 19 frame joints count as connected');
 assert.deepEqual(errors,[]);await context.close();
}
async function saving(){
 const {page,context,errors,dialogs}=await openEditor(browser,site.url);
 await page.evaluate(()=>document.getElementById('hifi-btn-new-dxf').click());await page.waitForFunction(()=>window.__cadCoordinator.session.hasDocument());await drawLine(page);
 const again=()=>page.evaluate(()=>{document.getElementById('hifi-btn-new-dxf').click();}),count=()=>page.evaluate(()=>window.__cadCoordinator.session.document.entities.length);
 const ask=page.locator('.unsaved-work-dialog');
 await again();await ask.getByRole('button',{name:'Cancel'}).click();assert.equal(await count(),1);
 await again();const [file]=await Promise.all([page.waitForEvent('download'),ask.getByRole('button',{name:'Save',exact:true}).click()]);assert.match(file.suggestedFilename(),/\.dxf$/);await page.waitForFunction(()=>window.__cadCoordinator.session.document.entities.length===0);
 await drawLine(page);await again();await ask.getByRole('button',{name:"Don't save"}).click();await page.waitForFunction(()=>window.__cadCoordinator.session.document.entities.length===0);
 await again();await page.waitForTimeout(300);assert.equal(await ask.count(),0);done('Save, Don\'t save and Cancel; no question when nothing changed');
 assert.deepEqual(dialogs,[]);assert.deepEqual(errors,[]);await context.close();
}
async function undo(){
 const {page,context,errors}=await openEditor(browser,site.url);await openProject(page);
 const z=()=>page.evaluate(()=>window.__viewerShell.getRouteEngine().getState().model.routes.find(r=>r.id==='C1').nodes[0].x),move=()=>page.evaluate(async()=>{const e=window.__viewerShell.getRouteEngine();await e.executeAsync({type:'EDIT_STEEL_MEMBERS',payload:{operation:'move',routeIds:['C1'],delta:{x:100,y:0,z:0},joined:'FOLLOW',columns:'PLUMB'},meta:{source:'test'}});});
 await move();assert.equal(await z(),100);await page.locator('body').press('Control+z');await page.waitForFunction(()=>window.__viewerShell.getRouteEngine().getState().model.routes.find(r=>r.id==='C1').nodes[0].x===0);
 await page.locator('body').press('Control+y');await page.waitForFunction(()=>window.__viewerShell.getRouteEngine().getState().model.routes.find(r=>r.id==='C1').nodes[0].x===100);
 await page.click('#hifi-tab-three-edit');await page.waitForSelector('#hifi-panel-three-edit.active canvas');await page.waitForTimeout(500);
 await page.evaluate(()=>document.activeElement?.blur());await page.keyboard.press('Control+z');await page.waitForFunction(()=>window.__viewerShell.getRouteEngine().getState().model.routes.find(r=>r.id==='C1').nodes[0].x===0);
 await page.keyboard.press('Control+Shift+z');await page.waitForFunction(()=>window.__viewerShell.getRouteEngine().getState().model.routes.find(r=>r.id==='C1').nodes[0].x===100);await page.waitForTimeout(300);assert.equal(await z(),100,'one key press is one step');await page.click('#hifi-mode-switch [data-source]');done('Ctrl+Z and Ctrl+Y in the 2.5D model and in 3D Edit');
 // The model is changed now: opening another project asks, an unchanged one does not.
 const input=await page.evaluate(()=>[...document.querySelectorAll('input[type=file]')].find(i=>/eng25d/.test(i.accept)).id);
 await page.setInputFiles('#'+input,frame);await page.locator('.unsaved-work-dialog').getByRole('button',{name:"Don't save"}).click();await page.waitForFunction(()=>window.__viewerShell.getRouteEngine().getState().model.routes.find(r=>r.id==='C1').nodes[0].x===0);
 await page.setInputFiles('#'+input,frame);await page.waitForTimeout(600);assert.equal(await page.locator('.unsaved-work-dialog').count(),0);done('Opening a project asks only when the model has changed');
assert.deepEqual(errors,[]);await context.close();
}
let failed=0;for(const [i,r] of (await Promise.allSettled([steel(),clash(),saving(),undo()])).entries())if(r.status==='rejected'){failed++;console.error('not ok',['steel','clash','saving','undo'][i],r.reason);}
await browser.close();site.close();process.exitCode=failed?1:0;
