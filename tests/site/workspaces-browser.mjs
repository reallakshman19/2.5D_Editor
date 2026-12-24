/**
 * Workspaces: Plant and General 3D offer different tools, catalogue, properties, checks and
 * exports over the same model; members are drawn with a catalogue section.
 *   node tests/site/workspaces-browser.mjs --site _site [--width 1100]
 */
import assert from 'node:assert/strict';
import {download,drawLine,openBrowser,openEditor,openProject,option,readGlb,ready,serve} from './harness.mjs';
const site=await serve(option('--site','_site')),browser=await openBrowser(),done=text=>console.log('ok - '+text),i=process.argv.indexOf('--width'),width=i<0?1440:Number(process.argv[i+1]);
const model=page=>page.evaluate(()=>JSON.stringify(window.__viewerShell.getRouteEngine().getState().model)),members=page=>page.evaluate(()=>window.__viewerShell.getRouteEngine().getRoutes().filter(r=>r.spec?.custom?.['STEEL-SECTION']).map(r=>[r.spec.custom['STEEL-SECTION'],...r.nodes.map(n=>[n.x,n.y,n.z].map(v=>Math.round(v)))]));
const tools=page=>page.evaluate(()=>[...document.querySelectorAll('#hifi-left-palette .hifi-rail-content>button')].filter(b=>b.checkVisibility()).map(b=>b.textContent.trim()));
const entries=async(page,name)=>{await page.click(`#hifi-menu-${name}-button`);const found=await page.evaluate(n=>[...document.querySelectorAll(`#hifi-menu-${n}>.hifi-btn`)].filter(b=>b.checkVisibility()).map(b=>b.textContent.trim()),name);await page.keyboard.press('Escape');return found;};
const choose=async(page,id)=>{await page.click('#hifi-workspace-button');await page.click(`[data-workspace="${id}"]`);await shows(page,id);},shows=(page,id)=>page.waitForFunction(id=>document.getElementById('hifi-shell').dataset.workspace===id,id);
const typed=async(page,text,count)=>{const line=page.locator('#hifi-cad-cmdbar input').first();await line.fill(text);await line.press('Enter');if(count!=null)await page.waitForFunction(n=>window.__viewerShell.getRouteEngine().getRoutes().length===n,count);};
const status=page=>page.evaluate(()=>document.getElementById('hifi-status-text').textContent),end=async(page,context,errors)=>{assert.deepEqual(errors,[]);await context.close();};

async function switching(){
 const {page,context,errors,dialogs}=await openEditor(browser,site.url,{width});await openProject(page);await shows(page,'plant');
 const before=await model(page),plant=await tools(page),exports=await entries(page,'export'),checks=await entries(page,'check');assert.ok(plant.includes('Pipe')&&plant.includes('Steel')&&exports.includes('PCF')||exports.some(e=>/PCF/.test(e)));
 const asked=site.asked.length;await choose(page,'general-3d');assert.ok(site.asked.length>asked,'the settings are fetched on first use');
 assert.equal(await model(page),before);assert.deepEqual(await tools(page),['Select','Wall','Slab','Opening','Extrude','Profile','Object','Array','Material','Catalogue','Modify','Guide','Note','Measure']);
 const now=await entries(page,'export');assert.ok(now.some(e=>/GLB/.test(e)));assert.ok(!now.some(e=>/PCF|UXML|LFEA|LAFEA/i.test(e)),now.join());assert.deepEqual((await entries(page,'check')).sort(),['Contacts','Quantities']);
 await page.click('#hifi-mode-draw');const drawing=await tools(page);assert.ok(drawing.includes('Line')&&drawing.includes('Polyline'),drawing.join());await page.click('#hifi-btn-piping');
 await typed(page,'V');await page.waitForFunction(()=>/tool of the Plant workspace/.test(document.getElementById('hifi-status-text').textContent));
 await page.click('#hifi-tab-three-edit');await page.waitForSelector('[data-command-id="3d.move"]');assert.equal(await page.locator('[data-command-id="3d.reroute-pipe"]').evaluate(b=>b.checkVisibility()),false);await page.click('#hifi-btn-piping');
 await choose(page,'plant');assert.equal(await model(page),before);assert.deepEqual(await tools(page),plant);assert.deepEqual(await entries(page,'export'),exports);assert.deepEqual(await entries(page,'check'),checks);
 assert.deepEqual(dialogs,[]);assert.equal(await page.locator('dialog[open]').count(),0);await end(page,context,errors);done('switching changes tools, checks and exports, and leaves the model as it was');
}
async function remembering(){
 const {page,context,errors}=await openEditor(browser,site.url,{width});await openProject(page);
 const old=JSON.parse((await download(page,'hifi-btn-save')).bytes);assert.ok(!('workspace' in old));
 await choose(page,'general-3d');const saved=await download(page,'hifi-btn-save'),file=JSON.parse(saved.bytes);assert.equal(file.workspace,'general-3d');assert.deepEqual(file.model,old.model);
 const glb=readGlb((await download(page,'hifi-btn-export-glb')).bytes);assert.ok(glb.json.meshes.length>0);
 await openProject(page);await shows(page,'plant');done('an older project opens in Plant');
 const input=await page.evaluate(()=>[...document.querySelectorAll('input[type=file]')].find(i=>/eng25d/.test(i.accept)).id);await page.setInputFiles('#'+input,{name:'room.eng25d',mimeType:'application/json',buffer:saved.bytes});await shows(page,'general-3d');
 await page.waitForFunction(()=>/Recovery saved/.test(document.getElementById('hifi-document').textContent));await page.waitForTimeout(500);await page.evaluate(()=>localStorage.removeItem('editor.workspace'));await page.reload();await ready(page);await shows(page,'plant');
 await page.evaluate(()=>document.getElementById('hifi-btn-project-recover').click());await page.getByRole('button',{name:'Resume recovery'}).click();await shows(page,'general-3d');assert.equal((await members(page)).length,11);
 await end(page,context,errors);done('the project file and its recovery copy bring their workspace back');
}
async function firstChoice(){
 const {page,context,errors}=await openEditor(browser,site.url,{width});await page.click('#hifi-btn-piping');await choose(page,'general-3d');await page.reload();await ready(page);await shows(page,'general-3d');
 await openProject(page);await shows(page,'plant');await end(page,context,errors);done('an empty start opens in the workspace used last, a project in its own');
}
async function drawing(){
 const {page,context,errors}=await openEditor(browser,site.url,{width});await page.click('#hifi-btn-piping');await choose(page,'general-3d');await page.click('#hifi-btn-masterdb');
 const d=page.locator('.section-catalogue');await d.waitFor();await d.getByRole('button',{name:/SHS/}).click();await d.getByPlaceholder(/Search/).fill('SHS 100');const first=d.getByRole('option').first(),section=await first.getAttribute('data-section');await first.click();await d.getByRole('button',{name:'Draw with this section'}).click();
 const panel=page.locator('.edit-profile');await panel.waitFor();await typed(page,'0,0,0');await typed(page,'@3000,0,0');await panel.getByRole('alert').filter({hasText:/\S/}).waitFor();assert.equal((await members(page)).length,0,'nothing is made without a material');
 await page.keyboard.press('Escape');await panel.waitFor({state:'detached'});await page.click('#hifi-tool-profile');await panel.getByLabel('Grade or material').fill('Oak');
 await typed(page,'0,0,0');await typed(page,'@3000,0,0',1);await typed(page,'@0,2000,0',2);assert.deepEqual(await members(page),[[section,[0,0,0],[3000,0,0]],[section,[3000,0,0],[3000,2000,0]]]);
 await panel.getByLabel('Draw').selectOption('UPRIGHT');await panel.getByLabel('Height (mm)').fill('2400');await typed(page,'500,500,0',3);assert.deepEqual((await members(page))[2],[section,[500,500,0],[500,500,2400]]);
 await page.keyboard.press('Escape');await panel.waitFor({state:'detached'});await page.keyboard.press('Control+z');await page.waitForFunction(()=>window.__viewerShell.getRouteEngine().getRoutes().length===2);
 // With the mouse: two clicks make a member, a double-click ends the row.
 await page.click('#hifi-tool-profile');await panel.getByLabel('Draw').selectOption('SPAN');const c=await page.locator('#hifi-viewer-canvas').boundingBox(),at=(x,y)=>[c.x+c.width*x,c.y+c.height*y];await page.mouse.click(...at(.15,.7));await page.mouse.move(...at(.35,.8),{steps:3});await page.mouse.click(...at(.35,.8));await page.waitForFunction(()=>window.__viewerShell.getRouteEngine().getRoutes().length===3);
 await page.waitForTimeout(400);await page.mouse.dblclick(...at(.2,.9));await page.waitForTimeout(800);assert.equal((await members(page)).length,4);assert.match(await panel.innerText(),/Click the start/);
 await page.click('#hifi-mode-draw');await panel.waitFor({state:'detached'});await drawLine(page);await page.click('#hifi-btn-piping');assert.equal((await members(page)).length,4);
 await end(page,context,errors);done('members are drawn from the catalogue by typing and by mouse, one undo step each');
}
async function reassign(){
 const {page,context,errors}=await openEditor(browser,site.url,{width});await openProject(page);await choose(page,'general-3d');const id=await page.evaluate(()=>{const r=window.__viewerShell.getRouteEngine().getRoutes()[0],id='route:'+r.id+':seg:'+r.segments[0].id;window.__viewerShell.setSharedSelection([id],id);return id;});
 const hidden=await page.evaluate(()=>[...document.querySelectorAll('#hifi-viewer-inspector [data-section]')].filter(d=>/advanced|connections/.test(d.dataset.section)&&d.checkVisibility()).length);assert.equal(hidden,0);
 await page.click('#hifi-btn-masterdb');const d=page.locator('.section-catalogue');await d.waitFor();await d.getByPlaceholder(/Search/).fill('HEA');const o=d.getByRole('option').first(),section=await o.getAttribute('data-section');await o.click();await d.getByRole('button',{name:'Use for the selected member'}).click();
 await page.waitForFunction(s=>window.__viewerShell.getRouteEngine().getRoutes()[0].spec.custom['STEEL-SECTION']===s,section);assert.ok(id);await end(page,context,errors);done('a section from the catalogue is given to the selected member');
}
const only=process.argv.indexOf('--only');
try{for(const run of [switching,remembering,firstChoice,drawing,reassign])if(only<0||process.argv[only+1]===run.name)await run();}finally{await browser.close();site.close();}
