/**
 * Typed commands with real keys and nothing else: letters go to the command line in 2D Draw and Smart 2D and to the list of
 * 3D Edit, short names start the same thing everywhere, numbers belong to the running tool, Esc goes back.
 *   node tests/site/commands-browser.mjs --site reports/site [--shots folder]
 */
import assert from 'node:assert/strict';
import {openBrowser,openEditor,openProject,option,serve} from './harness.mjs';
import {lineAndFrame} from '../designer/files.mjs';
import {Person} from '../designer/person.mjs';
const site=await serve(option('--site','_site')),browser=await openBrowser({plain:true}),shots=option('--shots',null),done=t=>console.log('ok - '+t),{file,routes}=await lineAndFrame();
const seen=page=>page.evaluate(()=>{const a=document.activeElement,strip=[...document.querySelectorAll('.pipe-strip,.tool-panel,.hifi-strip,[data-geometry-controls]')].filter(e=>e.checkVisibility());return {
 status:document.getElementById('hifi-status-text').textContent,line:document.getElementById('hifi-cad-cmd-input').value,typing:a?.id==='hifi-cad-cmd-input',mode:document.getElementById('hifi-shell').dataset.mode,
 tool:[...document.querySelectorAll('#hifi-left-palette button.active[id^=hifi-tool-]')].map(b=>b.getAttribute('aria-label')||b.textContent.trim()).join(),strips:strip.map(e=>e.getAttribute('aria-label')||'').filter(Boolean),dialogs:[...document.querySelectorAll('dialog[open]')].map(d=>d.getAttribute('aria-label')||d.querySelector('h1,h2,h3')?.textContent||d.id)};});
const entities=page=>page.evaluate(()=>window.__cadSession.document?.entities.map(e=>e.type)||[]);

/** A whole line typed on the empty page opens a drawing. In the model the same word draws a pipe. */
async function wholeLines(){
 const {page,context,errors}=await openEditor(browser,site.url);page.setDefaultTimeout(8000);const me=new Person(page,{seed:4}),pipes=()=>me.model().then(m=>m.routes.length);
 await me.type('REC 0,0 100,50');await me.until(()=>entities(page),e=>assert.deepEqual(e,['LWPOLYLINE']),'the rectangle');assert.equal(await pipes(),0);
 await me.key('Alt+2');await me.type('LINE 0,0 1000,0');await me.until(pipes,n=>assert.equal(n,1),'the pipe');assert.equal((await seen(page)).mode,'model');assert.deepEqual(errors,[]);await context.close();done('A whole line opens a drawing in 2D Draw and draws a pipe in the model');
}
async function drawing(){
 const {page,context,errors}=await openEditor(browser,site.url);page.setDefaultTimeout(8000);const me=new Person(page,{seed:5}),see=(want,what)=>me.until(()=>seen(page),want,what);
 await page.keyboard.type('l');await see(s=>assert.deepEqual([s.line,s.typing],['l',true]),'the letter stands in the line');await page.keyboard.press('Escape');await see(s=>assert.deepEqual([s.line,s.typing],['',false]),'Esc clears it');
 await me.type('L');await see(s=>assert.match(s.status,/LINE: Specify first point/),'the line tool');assert.equal((await seen(page)).typing,false,'the line lets go of the keyboard');
 await me.type('0,0');await me.type('@1000,0');await me.type('@0,500');await me.type('C');await me.until(()=>entities(page),e=>assert.ok(e.length>=2),'the lines');
 await me.type('REC');await see(s=>assert.match(s.status,/RECT/i),'another name ends the tool and starts its own');await me.type('0,0');await me.type('200,100');await me.until(()=>entities(page),e=>assert.equal(e.at(-1),'LWPOLYLINE'),'the rectangle');const n=(await entities(page)).length;
 await me.type('C');await see(s=>assert.match(s.status,/CIRCLE/),'C is a circle when no tool runs');await me.type('500,500');await me.type('50');await me.until(()=>entities(page),e=>assert.deepEqual([e.length,e.at(-1)],[n+1,'CIRCLE']),'the circle');
 await me.key('Escape');await me.key('Escape');done('2D Draw: letters type, names start tools, numbers are their points');
 await me.type('T');await see(s=>assert.equal(s.status,'TE (Tee) or TR (Trim)? Type one of them.'),'T is unclear');await me.type('P');await see(s=>assert.match(s.status,/^Pipe works in Smart 2D Model\. Alt\+2/),'P belongs to the model');
 await me.type('SELALL');await me.until(()=>page.evaluate(()=>window.__cadSession.selectionManager.getIds().length),c=>assert.ok(c>3),'everything picked');await me.type('E');await me.until(()=>entities(page),e=>assert.equal(e.length,0),'deleted');
 await me.type('U');await me.until(()=>entities(page),e=>assert.ok(e.length>3),'and back');done('2D Draw: unclear words ask, words of another mode say where they work, E and U delete and undo');
 await me.type('LINE 0,0 300,300');await me.until(()=>entities(page),e=>assert.equal(e.at(-1),'LINE'),'a macro line still works');
 await me.key('F8');const ortho=await page.evaluate(()=>window.__cadCoordinator?.isOrtho?.()??document.getElementById('hifi-btn-ortho')?.classList.contains('active')??null);assert.notEqual(ortho,undefined);await me.key('F8');
 assert.deepEqual(errors,[]);await context.close();done('2D Draw: macro lines run as before');
}
async function model(){
 const {page,context,errors}=await openEditor(browser,site.url);page.setDefaultTimeout(8000);await openProject(page,file,routes);const me=new Person(page,{seed:6}),see=(want,what)=>me.until(()=>seen(page),want,what),start=JSON.stringify(await me.model());
 await me.key('Alt+2');await see(s=>assert.equal(s.mode,'model'),'Alt+2');
 // Every word opens its own tool, straight after the one before, without Esc.
 for(const [word,strip] of [['P','Pipe'],['VA','Valve'],['VG','Valve'],['VC','Valve'],['FL','Flange'],['TE','Tee'],['EB','Elbow'],['RD','Reducer'],['SU','Support'],['BM','Beam'],['CM','Column'],['BC','Brace'],['CT','Cable tray']]){
  await me.type(word);await see(s=>assert.ok(s.strips.includes(strip),word+' shows '+s.strips.join()),word);
  if(word==='VC')await me.until(()=>page.evaluate(()=>[...document.querySelectorAll('select')].filter(e=>e.checkVisibility()).map(e=>e.selectedOptions[0]?.textContent).join('|')),t=>assert.match(t,/check/i),'the type of the word is chosen');
  assert.equal((await seen(page)).typing,false);
 }
 if(shots)await page.screenshot({path:shots+'/commands-tray.png'});
 await me.key('Escape');await me.key('Escape');await see(s=>{assert.equal(s.tool==='Select'||s.tool==='',true,s.tool);},'two Esc give an idle tool');assert.equal(JSON.stringify(await me.model()),start,'nothing was built');done('Smart 2D: 13 words, 13 tools, one after the other');
 // X, Y, Z belong to the running tool; numbers go to the line.
 await me.type('P');await see(s=>assert.ok(s.strips.includes('Pipe')),'pipe');await page.locator('.hifi-strip,.pipe-strip,[aria-label="Pipe"]').getByRole('combobox',{name:'Line'}).first().selectOption('NEW');await page.evaluate(()=>document.activeElement.blur());await me.type('0,20000,1000');await page.keyboard.press('x');assert.equal((await seen(page)).line,'','X locks and is not typed');await page.keyboard.press('x');await me.type('@2000,0');
 await me.until(()=>me.model(),m=>assert.equal(m.routes.length,routes+1),'one more pipe');await me.key('Escape');await me.key('Escape');await me.type('U');await me.until(()=>me.model(),m=>assert.equal(m.routes.length,routes),'undone by its name');done('Smart 2D: points are typed while the pipe is drawn');
 await me.type('CH');await see(s=>assert.match(s.status,/Pick a part first/),'Change without a pick');await me.click(await me.at([10200,3250,4500]));await me.until(()=>me.picked(),p=>assert.equal(p.length,1),'one part');
 await me.type('SL');await me.until(()=>me.picked(),p=>assert.equal(p.length,32),'the whole line');await me.type('CH');await me.until(()=>page.locator('.change-panel').count(),c=>c===1,'the panel');await me.key('Escape');await me.until(()=>page.locator('.change-panel').count(),c=>c===0,'closed');
 await me.key('Escape');await me.type('T');await see(s=>assert.match(s.status,/TE \(Tee\) or TR \(Trim\)/),'unclear');
 await me.key('F8');await me.until(()=>page.locator('#hifi-ortho-mode').getAttribute('class'),c=>assert.match(c,/active/),'ortho');await me.key('F8');done('Smart 2D: Change, whole line, unclear words, F8');
 // A window that covers the page keeps its keys. One that stands beside the drawing leaves them to it.
 await me.type('CHANGES');await see(s=>assert.equal(s.dialogs.length,1),'the change record');await page.locator('dialog:modal').waitFor();await page.keyboard.press('v');assert.deepEqual((({line,typing})=>[line,typing])(await seen(page)),['',false]);await me.key('Escape');await see(s=>assert.equal(s.dialogs.length,0),'closed');
 await me.type('EQ');await see(s=>assert.equal(s.dialogs.length,1),'the equipment window');await me.key('Escape');await see(s=>assert.equal(s.dialogs.length,0),'closed');await me.type('SU');await see(s=>assert.ok(s.strips.includes('Support')),'keys work again');await me.key('Escape');done('Smart 2D: a window keeps its keys and gives them back');
 // Find shows the same names.
 await me.key('Control+k');const find=page.locator('.hifi-find');await find.waitFor();await page.keyboard.type('vb');await me.until(()=>find.getByRole('option').first().innerText(),t=>assert.match(t,/^Ball valve/),'VB first');assert.equal(await find.getByRole('option').first().getAttribute('data-short'),'VB');if(shots)await page.screenshot({path:shots+'/commands-find.png'});
 await me.key('Enter');await see(s=>assert.ok(s.strips.includes('Valve')),'and it starts');await me.key('Escape');
 const tips=await page.evaluate(()=>Object.fromEntries(['hifi-tool-line','hifi-tool-valve','hifi-tool-support','hifi-tool-trim'].map(id=>[id,document.getElementById(id).title])));assert.match(tips['hifi-tool-line'],/^Pipe.* \(P\)$/);assert.match(tips['hifi-tool-valve'],/ \(VA\)$/);assert.match(tips['hifi-tool-support'],/ \(SU\)$/);assert.match(tips['hifi-tool-trim'],/ \(TR\)$/);
 assert.equal(JSON.stringify(await me.model()),start,'the model is as it was opened');assert.deepEqual(errors,[]);await context.close();done('Smart 2D: Find and the tips show the same short names');
}
async function three(){
 const {page,context,errors}=await openEditor(browser,site.url);page.setDefaultTimeout(8000);await openProject(page,file,routes);const me=new Person(page,{seed:7}),list=page.locator('.three-edit-command-palette'),first=()=>list.locator('div button').first().getAttribute('data-short'),panel=()=>page.locator('#hifi-panel-three-edit').innerText();
 await me.key('Alt+3');await page.waitForFunction(()=>window.__threeEdit?.renderer?._camera);await page.waitForTimeout(500);await page.evaluate(()=>window.__threeEdit.renderer.setView('plan'));await page.waitForTimeout(300);
 await page.keyboard.type('ch');await me.until(()=>list.locator('input').inputValue(),v=>assert.equal(v,'ch'),'both letters');assert.equal(await first(),'CH');if(shots)await page.screenshot({path:shots+'/commands-3d.png'});await me.key('Enter');await me.until(panel,t=>assert.match(t,/Pick a part first/),'Change says what it needs');assert.equal(await list.evaluate(d=>d.open),false);
 await me.click(await me.at([18000,7300,8000],true));await me.until(()=>me.picked(),p=>assert.equal(p.length,1),'one beam');await me.type('SS');await me.until(()=>me.picked(),p=>assert.ok(p.length>5),'all alike');
 await me.type('CH');await me.until(()=>page.locator('.change-panel').count(),c=>c===1,'the panel');await me.key('Escape');await me.until(()=>page.locator('.change-panel').count(),c=>c===0,'closed');done('3D Edit: letters open the list, short names pick and change');
 await page.keyboard.type('p');await page.keyboard.press('Enter');assert.equal(await list.evaluate(d=>d.open),true,'P starts nothing here');assert.match(await list.innerText(),/Pipe works in Smart 2D Model/);await me.key('Escape');await me.until(()=>list.locator('input').inputValue(),v=>v==='','Esc clears the word first');await me.key('Escape');await me.until(()=>list.evaluate(d=>d.open),o=>o===false,'closed');
 const before=JSON.stringify(await me.model());await me.type('E');await me.until(()=>me.model(),m=>assert.notEqual(JSON.stringify(m),before),'deleted');await me.key('Control+z');await me.until(()=>me.model(),m=>assert.equal(JSON.stringify(m),before),'one step back');
 await me.key('Control+k');await me.until(()=>list.evaluate(d=>d.open),o=>o,'Ctrl+K');await me.key('Control+k');await me.until(()=>list.evaluate(d=>d.open),o=>o===false,'and closed');
 await me.key('Alt+2');await me.until(()=>seen(page),s=>assert.equal(s.mode,'model'),'back');await me.key('Alt+1');await me.until(()=>seen(page),s=>assert.equal(s.mode,'draw'),'2D Draw');
 assert.deepEqual(errors,[]);await context.close();done('3D Edit: a word of another mode says so, E deletes, Alt+1 to 3 change the mode');
}
const jobs=await Promise.allSettled([wholeLines(),drawing(),model(),three()]);await browser.close();site.close();const bad=jobs.filter(j=>j.status==='rejected');for(const b of bad)console.error(b.reason);process.exit(bad.length?1:0);
