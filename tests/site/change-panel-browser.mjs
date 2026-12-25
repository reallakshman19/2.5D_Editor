/**
 * The change panel with real mouse and keys, beyond the plain jobs of tests/designer/run.mjs: a value that is not in the
 * catalogue, Esc half-way, answers, other scopes, Match, Alt and an arrow, steel, the change record and the comparison.
 *   node tests/site/change-panel-browser.mjs --site reports/site [--shots folder]
 */
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {isDeepStrictEqual} from 'node:util';
import {openBrowser,openEditor,openProject,option,serve} from './harness.mjs';
import {lineAndFrame} from '../designer/files.mjs';
import {Person} from '../designer/person.mjs';
const site=await serve(option('--site','_site')),browser=await openBrowser({plain:true}),shots=option('--shots',null),done=t=>console.log('ok - '+t),{file,routes}=await lineAndFrame();
const line=m=>m.routes.find(r=>r.id==='L-101'),same=(a,b)=>isDeepStrictEqual(a,b);

async function journey(three,theme){
 const opened=await openEditor(browser,site.url,{width:1440,height:900,deviceScaleFactor:shots?2:1});
 try{await steps(opened,three,theme);}catch(e){if(shots)await opened.page.screenshot({path:shots+'/failed-'+(three?'3d':'2d')+'.png'});e.message=(three?'3D Edit':'Smart 2D')+': '+e.message;throw e;}
}
async function steps({page,context,errors},three,theme){
 page.setDefaultTimeout(8000);await page.evaluate(()=>{window.showSaveFilePicker=window.showOpenFilePicker=undefined;});await openProject(page,file,routes);
 const me=new Person(page,{seed:11}),name=three?'3D Edit':'Smart 2D',at=p=>me.at(p,three),panel=page.locator('.change-panel'),text=()=>panel.innerText(),shot=async n=>{if(shots)await page.screenshot({path:shots+'/panel-'+(three?'3d-':'2d-')+n+'.png'});};
 if(theme==='light')await page.evaluate(()=>document.getElementById('hifi-theme-toggle').click());
 if(three){await page.locator('#hifi-tab-three-edit').click();await page.waitForFunction(()=>window.__threeEdit?.renderer?._camera);await page.waitForTimeout(500);await page.evaluate(()=>window.__threeEdit.renderer.setView('plan'));}else{await page.keyboard.press('Escape');await page.locator('#hifi-btn-fit-main').click();}
 await page.waitForTimeout(500);const start=await me.model(),gone=()=>me.until(()=>panel.count(),n=>n===0,'the panel closes'),listed=want=>me.until(text,t=>{assert.match(t,want);},'the list '+want),field=n=>panel.getByLabel(n,{exact:true});
 const button=async n=>{const b=page.getByRole('button',{name:n+' selection',exact:true}).locator('visible=true');await me.until(()=>b.count(),c=>c===1,'the button '+n);await me.press(b,n);},open=async()=>{await button('Change');await me.until(()=>panel.locator('.change-fields input,.change-fields select').count(),n=>n>0,'the panel');};

 // A double click where one was enough, a size that does not exist, then Esc: nothing has changed.
 await me.double(await at([10200,3250,4500]));await me.until(()=>me.picked(),ids=>assert.equal(ids.length,32),'whole line');await open();await me.type(210);await listed(/Size DN 210 is not in the catalogue. Near: 200, 250/);
 await me.type(200);await listed(/Gate valve set\s+2/);await shot('list');await me.key('Escape');await gone();assert.ok(same(await me.model(),start),'Esc changes nothing');done(name+': a wrong size is named, Esc leaves everything as it was');

 // The bottom of the pipe stays, the supports suit the new size, an eccentric reducer.
 await open();await me.type(200);await listed(/Shortest pipe left/);await me.press(panel.getByLabel('bottom of pipe'),'bottom of pipe');await listed(/25.4 mm up/);
 await panel.getByRole('combobox',{name:/^Support/}).selectOption({label:'it suits DN 200'});await listed(/One undo step/);await panel.getByRole('combobox',{name:/^Reducer/}).selectOption({label:'eccentric'});await me.until(()=>panel.getByRole('combobox',{name:/^Reducer/}).inputValue(),v=>v==='ECCENTRIC','the answer stays');await listed(/One undo step/);
 await me.press(panel.getByRole('button',{name:'Apply'}),'Apply');await gone();let m=await me.until(()=>me.model(),m=>assert.ok(!same(m,start)),'the change');
 assert.ok(line(m).engineering.filter(e=>e.type==='SUPPORT').every(e=>e.payload.madeForSize==='200'));assert.match(line(m).engineering.find(e=>e.type==='REDUCER').payload.subtype,/ECC/);assert.equal(line(m).nodes.length>=line(start).nodes.length,true);
 await me.key('Control+z');await me.until(()=>me.model(),m=>assert.ok(same(m,start)),'undo');done(name+': bottom of pipe, answers for support and reducer, one undo step');

 // Match: click the thin branch, take its values over; the reducers are added.
 await me.key('Escape');await me.click(await at([20000,4250,4500]));await button('Match');await me.until(()=>me.status(),t=>assert.match(t,/Click the part to copy/),'what to do');
 // From above, a beam covers the branch in 3D: the click finds steel, which has nothing for a pipe.
 if(three){await me.click(await at([12000,5700,8000]));await me.until(()=>me.status(),t=>assert.match(t,/That is steel, and the picked parts are pipes/),'the wrong kind is named');await me.key('Escape');await me.key('Escape');await me.click(await at([18000,7300,8000]));await button('Match');await me.click(await at([20000,5333.3,8000]));await listed(/31.1 → 25.1 kg\/m/);}
 else{await me.click(await at([12000,5700,7000]));await listed(/DN 150 S40 → DN 100 S40/);}
 assert.equal(await panel.getByLabel(three?'this beam':'this part').isChecked(),true);assert.equal((await me.picked()).length,1,'the click on the source picks nothing');await shot('match');await me.key('Escape');await gone();
 // Alt and an arrow: the next size up, then one more.
 await me.key('Alt+ArrowUp');await listed(three?/→ UB 254x146x37/:/→ DN 200/);await me.key('Alt+ArrowUp');await listed(three?/→ UB 305x127x37/:/→ DN 250/);await me.key('Escape');await gone();assert.ok(same(await me.model(),start));done(name+': Match takes the values of another part, Alt and arrow the next size');

 // The Enter that ends a typed choice never applies it, also when the list was there first. The next one does.
 await me.key('Escape');await me.click(await at([3000,0,2500]));await button('Swap');await me.until(()=>field('Valve').isVisible(),v=>v,'the panel');await page.keyboard.type('Ball');await listed(/valve \d+ → \d+ mm/);await listed(/One undo step/);
 await me.key('Enter');await page.waitForTimeout(500);assert.equal(await panel.count(),1,'the panel is still open');assert.ok(same(await me.model(),start),'nothing applied yet');await me.key('Enter');await gone();await me.until(()=>me.status(),t=>assert.match(t,/ball valve/),'the change');
 await me.key('Control+z');await me.until(()=>me.model(),m=>assert.ok(same(m,start)),'undo');done(name+': the first Enter ends a typed choice, the second applies it');

 // Pipe and steel together: one after the other, each with its own fields.
 await me.key('Escape');const [a,b]=[await at([23400,3700,4500]),await at([22300,5000,4500])];await me.drag(a,b);await me.until(()=>me.picked(),ids=>assert.ok(ids.length>0),'something');
 await me.key('Escape');await me.double(await at([18000,7300,8000]));await me.until(()=>me.picked(),ids=>assert.equal(ids.length,26),'26 beams');await open();await me.press(panel.getByLabel('top of steel'),'top of steel');await me.type('UB 305x165x40');await listed(/31.1 → 40.3 kg\/m/);await shot('steel');
 await me.key('Enter');await gone();m=await me.model();for(const r of m.routes.filter(r=>/^B/.test(r.spec.custom?.['STEEL-MARK']||'')))assert.ok(Math.abs(r.nodes[0].z-start.routes.find(x=>x.id===r.id).nodes[0].z+26)<.01,'26 mm lower');done(name+': steel with the top kept');

 // The record, and what is different from the file on disk.
 await page.locator('#hifi-menu-check-button').click();await page.locator('#hifi-btn-change-record').click();const dialog=page.locator('dialog.change-record');await dialog.waitFor();
 assert.match(await dialog.innerText(),/Beams\s+UB 254x146x31 → UB 305x165x40\s+26/);await shot('record');
 const csvOf=async()=>{const [d]=await Promise.all([page.waitForEvent('download'),dialog.getByRole('button',{name:'Save as CSV'}).click()]);return {name:d.suggestedFilename(),text:readFileSync(await d.path(),'utf8')};};
 const one=await csvOf();assert.match(one.name,/change-record\.csv$/);assert.match(one.text,/"Beams","UB 254x146x31 → UB 305x165x40","26"/);
 const [chooser]=await Promise.all([page.waitForEvent('filechooser'),dialog.getByRole('button',{name:'Compare with an earlier project'}).click()]);await chooser.setFiles(file);
 await me.until(()=>dialog.innerText(),t=>{assert.match(t,/Compared with line-and-frame.solidplan/);assert.match(t,/Beam\s+26\s+UB 254x146x31 S355 → UB 305x165x40 S355/);assert.match(t,/Beam\s+26\s+moved Z -26 mm/);},'the comparison');await shot('compare');assert.match((await csvOf()).name,/differences\.csv$/);
 await page.keyboard.press('Escape');await dialog.waitFor({state:'detached'});await me.key('Control+z');await me.until(()=>me.model(),m=>assert.ok(same(m,start)),'undo');
 await page.locator('#hifi-menu-check-button').click();await page.locator('#hifi-btn-change-record').click();assert.match(await dialog.innerText(),/No changes yet/);done(name+': change record, CSV, comparison with the file');
 assert.deepEqual(errors,[]);await context.close();
}
try{await Promise.all([journey(false,'dark'),journey(true,'light')]);}finally{await browser.close();site.close();}
