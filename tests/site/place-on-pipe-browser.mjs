/**
 * Fittings that find the pipe, tools that remember, and Orbit, with real mouse and keys:
 * a pipe is drawn, a valve breaks it by click and by typed distance, every other fitting, turned views, pipes
 * that cover each other, no pipe, sizes by hand, a restart, and turning the view in Smart 2D and 3D Edit.
 *   node tests/site/place-on-pipe-browser.mjs --site reports/site [--only valve|fittings|views|remember|orbit] [--shots folder]
 */
import assert from 'node:assert/strict';
import {openBrowser,openEditor,option,serve} from './harness.mjs';
import {Person} from '../designer/person.mjs';
const only=process.argv.includes('--only')?process.argv[process.argv.indexOf('--only')+1]:null,shots=option('--shots',null),done=text=>console.log('ok - '+text);
const site=await serve(option('--site','_site')),browser=await openBrowser({plain:true}),SPEC={size:'150',schedule:'40',rating:'150'},VALVE=447.6,near=(a,b,tol,what)=>assert.ok(Math.abs(a-b)<=tol,what+': '+a+', wanted '+b);

async function start(context=null){
 const e=context?{context,page:await context.newPage(),errors:[]}:await openEditor(browser,site.url,{width:1440,height:900,deviceScaleFactor:shots?2:1}),{page,errors}=e;page.setDefaultTimeout(8000);
 if(context){page.on('pageerror',x=>errors.push(x.message));await page.goto(site.url);await page.waitForFunction(()=>Boolean(window.__viewerShell?.getRouteEngine?.()));}
 const me=new Person(page),strip=page.locator('.edit-strip'),field=name=>strip.getByLabel(name,{exact:true});
 const t={...e,me,strip,field,choose:(name,label)=>field(name).selectOption({label}),shown:name=>field(name).evaluate(c=>c.selectedOptions?c.selectedOptions[0].textContent:c.value),
  hint:()=>strip.getByRole('status').textContent(),tip:()=>page.evaluate(()=>[...document.querySelectorAll('.edit-tip:not([hidden])>*')].map(x=>x.textContent)),
  /** Pipe lengths and parts of every line. */
  lines:()=>page.evaluate(()=>window.__viewerShell.getRouteEngine().getRoutes().map(r=>{const at=id=>r.nodes.find(n=>n.id===id);return {id:r.id,size:r.spec?.size||'',rating:r.spec?.rating||'',pipes:r.segments.map(s=>{const a=at(s.from),b=at(s.to);return Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);}),parts:(r.engineering||[]).map(p=>p.type),names:(r.engineering||[]).map(p=>p.payload.supportName||'')};})),
  model:()=>page.evaluate(()=>JSON.stringify(window.__viewerShell.getRouteEngine().getState().model.routes)),
  typed:async text=>{const line=page.locator('#hifi-cad-cmdbar input').first();await line.fill(text);await line.press('Enter');await page.waitForTimeout(150);},
  async tool(word,name){await page.mouse.move(700,860);await page.locator('body').click({position:{x:700,y:20}});await page.keyboard.type(word);await page.keyboard.press('Enter');await strip.waitFor();await me.until(()=>t.hint(),h=>!/Loading/.test(h),name+' strip');},
  prepare:list=>page.evaluate(async list=>{const s=window.__viewerShell,e=s.getRouteEngine();for(const [routeId,points,spec] of list)await e.executeAsync(s.createEditorCommand('ROUTE_POLYLINE_CREATE',{routeId,points:points.map(([x,y,z])=>({x,y,z})),spec}));s.setView('plan');s.fitAll();},list),
  async view(name){await page.locator('#hifi-right-viewbar-toggle').click();await page.locator('#hifi-right-viewbar [data-view="'+name+'"]').click();await page.keyboard.press('Escape');await page.waitForTimeout(250);},
  shot:async name=>{if(shots)await page.screenshot({path:shots+'/place-'+name+'.png'});}};
 await page.locator('#hifi-btn-piping').click();await page.waitForFunction(()=>document.getElementById('hifi-shell').dataset.mode==='model');return t;
}
const undo=async t=>{const before=await t.model();await t.page.keyboard.press('Control+z');await t.me.until(()=>t.model(),m=>m!==before,'undo');};
const parts=async(t,n)=>(await t.me.until(()=>t.lines(),l=>l.reduce((s,r)=>s+r.parts.length,0)===n,n+' parts'));

/* ---- as it was asked for: a pipe is there, now a valve ---- */
async function valve(){
 const t=await start(),{page,me}=t;await t.tool('P','Pipe');await t.choose('Size','DN 150');await t.choose('Schedule','Sch 40');await t.choose('Class','CL150');
 await t.typed('0,0,0');await t.typed('@6000,0,0');await me.until(()=>t.lines(),l=>l.length===1&&l[0].size==='150'&&l[0].rating==='150','a pipe with its size');await page.keyboard.press('Escape');await page.locator('#hifi-btn-fit-main').click();await page.waitForTimeout(300);
 const start0=await t.model();await t.tool('VA','Valve');assert.equal(await t.shown('How'),'Break pipe and insert');
 // A little beside the pipe is enough. The preview shows where it goes; the click puts it exactly there.
 const p=await me.at([2000,0,0]);await me.move({x:p.x,y:p.y+9});await me.until(()=>t.tip(),x=>x.length===3,'the distances');await t.shot('valve');
 const [name,left,right]=await t.tip(),a=parseFloat(left),b=parseFloat(right);assert.match(name,/^Gate valve DN 150$/);near(a+b,6000,.2,'both distances together');near(a,2000,60,'the place of the pointer');
 await page.mouse.down();await page.mouse.up();let [line]=await parts(t,5);assert.deepEqual(line.parts,['FLANGE','GASKET','VALVE','GASKET','FLANGE']);assert.equal(line.pipes.length,2);near(line.pipes[0]+VALVE/2,a,.1,'the valve sits where the preview was');near(line.pipes[0]+line.pipes[1]+VALVE,6000,.1,'nothing is lost');
 await undo(t);assert.equal(await t.model(),start0,'one Ctrl+Z makes the pipe whole again');done('A valve breaks the pipe under the pointer and brings its flanges and gaskets; one undo takes it back');
 // The typed distance counts from the nearer end.
 await me.move(await me.at([5000,0,0]));await me.until(()=>t.tip(),x=>x.length===3,'the distances');await page.keyboard.type('1500');await me.until(()=>t.tip(),x=>/^1500 mm to/.test(x[2]),'the typed distance');await page.keyboard.press('Enter');
 [line]=await parts(t,5);near(line.pipes[1]+VALVE/2,1500,.01,'1500 from the end');assert.equal(await t.shown('Distance'),'','the next one starts without a distance');
 await me.move(await me.at([1000,0,0]));await me.until(()=>t.tip(),x=>x.length===3,'the next pipe');await page.keyboard.type('99999');await me.until(()=>t.hint(),h=>/not possible here/.test(h),'a distance beyond the pipe');await page.keyboard.press('Enter');await page.waitForTimeout(200);assert.equal((await t.lines())[0].parts.length,5);
 done('A typed distance is exact, and one beyond the pipe is refused with the possible range');
 // Esc in the field ends the tool.
 await page.keyboard.press('Escape');await t.strip.waitFor({state:'detached'});assert.deepEqual(t.errors,[]);await t.context.close();
}

/* ---- every other fitting ---- */
async function fittings(){
 const t=await start(),{page,me}=t;await t.prepare([['L-1',[[0,0,0],[6000,0,0],[6000,4000,0]],SPEC],['L-2',[[0,2000,0],[4000,2000,0]],{}],['L-3',[[0,3000,0],[300,3000,0]],SPEC]]);await page.waitForTimeout(300);
 const put=async(p,n)=>{await me.move(await me.at(p));await me.until(()=>t.tip(),x=>x.length>1,'a place on the pipe');await me.click(await me.at(p));return parts(t,n);};
 await t.tool('TE','Tee');const q=await me.at([2000,0,0]);await me.move({x:q.x,y:q.y-8});await me.until(()=>t.tip(),x=>x.length===3,'the pipe gives the size');await t.choose('Branch or small end','Branch DN 100');await me.move({x:q.x+1,y:q.y-8});await me.until(()=>t.tip(),x=>/^Tee DN 150 x 100$/.test(x[0]),'the tee');await page.mouse.down();await page.mouse.up();await parts(t,1);
 const branch=await page.evaluate(()=>{const r=window.__viewerShell.getRouteEngine().getRoutes().find(r=>r.id==='L-1'),e=r.engineering[0];return r.nodes.find(n=>n.id===e.ports.branch);});assert.ok(branch.y>100&&Math.abs(branch.z)<1,'the branch goes to the side of the mouse');assert.ok(!/elbow/i.test(await me.status()),'the open corner is not news: '+await me.status());
 await t.choose('Part','Reducer');await me.until(()=>t.shown('Part'),v=>v==='Reducer','the reducer');await me.until(()=>t.hint(),h=>!/Loading/.test(h),'its options');await t.choose('Branch or small end','to DN 100');await put([5000,0,0],2);
 assert.equal(await page.evaluate(()=>{const r=window.__viewerShell.getRouteEngine().getRoutes()[0],at=id=>r.nodes.find(n=>n.id===id);return r.segments.filter(s=>at(s.from).x>5000).map(s=>s.properties?.size).join();}),'100,100','the pipes behind it are smaller');await undo(t);await parts(t,1);
 await t.choose('Part','Flange');await me.until(()=>t.shown('Part'),v=>v==='Flange','the flange');await me.until(()=>t.hint(),h=>!/Loading/.test(h),'its options');await put([4000,0,0],4);await undo(t);await parts(t,1);
 await t.choose('Type','One, at the open end');await put([6000,3700,0],2);await undo(t);await t.choose('Type','Blind, at the open end');await put([6000,3700,0],2);
 await t.choose('Part','Support');await me.until(()=>t.shown('Part'),v=>v==='Support','the support');await me.until(()=>t.hint(),h=>!/Loading/.test(h),'its options');await t.choose('Type','Guide');await put([1000,0,0],3);const l=await put([4000,0,0],4);assert.deepEqual(l[0].names.filter(Boolean),['PS-1','PS-2']);
 await t.choose('Part','Elbow');await me.until(()=>t.shown('Part'),v=>v==='Elbow','the elbow');await me.click(await me.at([6000,0,0]));await me.until(()=>page.evaluate(()=>window.__viewerShell.getRouteEngine().getDerivedComponents().filter(c=>c.type==='ELBOW').length),n=>n===1,'the elbow');await page.keyboard.press('Escape');
 done('Tee, reducer, flanges, supports and elbow find the pipe');
 // A pipe without a size is asked for it once, and one that is too short says so and offers the valve alone.
 await t.tool('VA','Valve');const w=await me.at([1500,2000,0]);await me.move(w);await me.until(()=>t.hint(),h=>/no size yet/.test(h),'the missing size');await t.choose('Size','DN 100');await t.choose('Class','CL300');await me.move({x:w.x+3,y:w.y});await me.until(()=>t.tip(),x=>x.length===3,'the valve');await me.click(w);
 await me.until(()=>t.lines(),l=>l[1].size==='100'&&l[1].rating==='300'&&l[1].parts.length===5,'the size stays with the pipe');
 await me.move(await me.at([150,3000,0]));await me.until(()=>t.hint(),h=>/needs 447.6 mm, this pipe has 300 mm/.test(h),'no room');await t.shot('no-room');await t.strip.getByRole('button',{name:'Valve only',exact:true}).click();await me.until(()=>t.shown('Flanges and gaskets').catch(()=>''),()=>true,'the valve only');
 await me.move(await me.at([140,3000,0]));await me.until(()=>t.tip(),x=>x.length===3,'the valve only fits');await me.click(await me.at([150,3000,0]));await me.until(()=>t.lines(),l=>l[2].parts.join()==='VALVE','the valve only');
 done('A pipe without a size asks for it; a short pipe says why and offers a way out');
 // Without a pipe, and with sizes by hand.
 await t.choose('How','Free, without a pipe');await me.until(()=>t.hint(),h=>/not joined to a pipe/.test(h),'free placement');const free=()=>page.evaluate(()=>window.__viewerShell.getRouteEngine().getInlineComponents().filter(c=>c.type==='VALVE').map(c=>[c.geometry.ep1,c.geometry.ep2].map(p=>[p.x,p.y,p.z].map(Math.round))));
 await t.typed('9000,1000,500');const [ends]=await me.until(free,v=>v.length===1,'the free valve');assert.ok(ends[0][1]===1000&&ends[0][2]===500&&Math.abs((ends[0][0]+ends[1][0])/2-9000)<=1,JSON.stringify(ends));
 await t.choose('How','Enter sizes by hand…');await page.locator('.hud-overlay[data-hud-mode="insert-component"] [data-field="length"]').waitFor();await page.keyboard.press('Escape');await t.tool('VA','Valve');assert.equal(await t.shown('How'),'Free, without a pipe','the form by hand is not remembered');await page.keyboard.press('Escape');
 done('Free placement by a typed point; the form for sizes by hand is still there');assert.deepEqual(t.errors,[]);await t.context.close();
}

/* ---- from any side ---- */
async function views(){
 const t=await start(),{page,me}=t;await t.prepare([['LOW',[[0,0,0],[6000,0,0]],SPEC],['HIGH',[[0,0,2500],[6000,0,2500]],SPEC],['UP',[[7000,1500,0],[7000,1500,3000]],SPEC]]);await page.waitForTimeout(300);await t.tool('VA','Valve');
 // Seen from above, the higher one covers the lower one. Tab goes to the next.
 await me.move(await me.at([2000,0,0]));await me.until(()=>t.hint(),h=>/^HIGH.*Tab: next pipe/.test(h),'the front pipe first');await page.keyboard.press('Tab');await me.until(()=>t.hint(),h=>/^LOW/.test(h),'the one behind');await page.mouse.down();await page.mouse.up();await me.until(()=>t.lines(),l=>l[0].parts.length===5&&!l[1].parts.length,'the valve in the lower pipe');await undo(t);
 // A pipe that points at you has no place under the pointer; the distance is typed.
 await me.move(await me.at([7000,1500,0]));await me.until(()=>t.tip(),x=>/end-on/.test(x[1]),'end-on');await page.keyboard.type('1000');await page.keyboard.press('Enter');const up=(await me.until(()=>t.lines(),l=>l[2].parts.length===5,'the valve in the riser'))[2];near(Math.min(...up.pipes)+VALVE/2,1000,.01,'1000 from its end');await undo(t);
 for(const [view,mode] of [['front',null],['iso-ne',null],['iso-ne','hifi-btn-mode-3d']]){
  if(mode){await page.locator('#hifi-menu-display-button').click();await page.locator('#'+mode).click();await page.keyboard.press('Escape');await page.waitForTimeout(600);if(!await t.strip.count())await t.tool('VA','Valve');}
  await t.view(view);if(!await t.strip.count())await t.tool('VA','Valve');const p=await me.at([7000,1500,1800]);await me.move(p);await me.until(()=>t.hint(),h=>/^UP/.test(h),view+': the riser');await t.shot(view+(mode?'-3d':''));const [,left]=await t.tip();near(parseFloat(left),1800,90,view+': its height');await page.mouse.down();await page.mouse.up();await me.until(()=>t.lines(),l=>l[2].parts.length===5,view+': placed');await undo(t);
 }
 done('Seen from above, from the front, in the isometric view and in solid 3D the pointer finds the same pipe');assert.deepEqual(t.errors,[]);await t.context.close();
}

/* ---- the next time, also after a restart ---- */
async function remember(){
 let t=await start(),{page,me}=t;await t.tool('P','Pipe');for(const [n,v] of [['Size','DN 200'],['Schedule','Sch 80'],['Class','CL300'],['Corners','Long radius elbows']])await t.choose(n,v);
 await t.typed('0,0,0');await t.typed('@4000,0,0');await t.typed('@0,3000,0');await me.until(()=>page.evaluate(()=>window.__viewerShell.getRouteEngine().getDerivedComponents().filter(c=>c.type==='ELBOW').length),n=>n===1,'the elbow at the corner');
 // Another size in the middle of a line leaves that line as it is and starts a new one there.
 await t.choose('Size','DN 100');await me.until(()=>t.hint(),h=>/^A new line starts here/.test(h),'the new line');await t.typed('@2000,0,0');const l=await me.until(()=>t.lines(),l=>l.length===2,'two lines');assert.deepEqual(l.map(r=>r.size),['200','100']);await page.keyboard.press('Escape');
 await t.tool('VA','Valve');await t.choose('Type','Ball');await t.choose('Distance from','from end');await page.keyboard.press('Escape');await t.tool('VA','Valve');assert.equal(await t.shown('Type'),'Ball');await page.keyboard.press('Escape');
 await t.tool('SU','Support');await t.choose('Type','Line stop');await page.keyboard.press('Escape');
 const form=page.locator('.edit-to-model');await page.click('#hifi-tool-profile');await form.waitFor();await form.getByLabel('Section family').selectOption('UB');await form.getByLabel('Section',{exact:true}).selectOption('UB 254x146x31');await form.getByLabel('Grade or material').fill('S275');await form.getByLabel('Level of the first point (mm)').fill('4500');await page.keyboard.press('Escape');await form.waitFor({state:'detached'});
 await page.click('#hifi-tool-tray');await form.waitFor();await form.getByLabel('Grade or material').fill('Stainless');await page.keyboard.press('Escape');await form.waitFor({state:'detached'});
 await page.click('#hifi-workspace-button');await page.click('[data-workspace="general-3d"]');await page.waitForFunction(()=>document.getElementById('hifi-shell').dataset.workspace==='general-3d');await page.click('#hifi-tool-wall');await form.waitFor();await form.getByLabel('Height (mm)').fill('3300');await page.keyboard.press('Escape');await form.waitFor({state:'detached'});
 await page.click('#hifi-workspace-button');await page.click('[data-workspace="plant"]');
 const list=page=>page.getByRole('dialog',{name:'Component catalogue'}),rows=page=>page.waitForFunction(()=>document.querySelector('.designer-catalogue')?.dataset.catalogueState==='ready');await page.click('#hifi-btn-masterdb');await rows(page);await list(page).getByLabel('Catalogue family').selectOption('VALVE');await page.waitForTimeout(100);await rows(page);
 await list(page).getByLabel('Catalogue nominal size').fill('DN200');await list(page).getByLabel('Catalogue Class').selectOption('300');await list(page).getByRole('button',{name:'Close',exact:true}).click();
 assert.deepEqual(t.errors,[]);const {context}=t;await page.close();
 // A new start of the program in the same browser.
 t=await start(context);({page,me}=t);await page.click('#hifi-btn-masterdb');await rows(page);assert.deepEqual(await Promise.all(['Catalogue family','Catalogue nominal size','Catalogue Class'].map(n=>list(page).getByLabel(n).inputValue())),['VALVE','DN200','300']);await list(page).getByRole('button',{name:'Close',exact:true}).click();
 await t.tool('P','Pipe');assert.deepEqual([await t.shown('Size'),await t.shown('Schedule'),await t.shown('Class'),await t.shown('Corners')],['DN 100','Sch 80','CL300','Long radius elbows']);await page.keyboard.press('Escape');
 await t.tool('VA','Valve');assert.deepEqual([await t.shown('Type'),await t.shown('Distance from')],['Ball','from end']);await page.keyboard.press('Escape');await t.tool('SU','Support');assert.equal(await t.shown('Type'),'Line stop');await page.keyboard.press('Escape');
 const again=page.locator('.edit-to-model'),value=label=>again.getByLabel(label,{exact:true}).inputValue();await page.click('#hifi-tool-profile');await again.waitFor();assert.deepEqual([await value('Section'),await value('Grade or material'),await value('Level of the first point (mm)')],['UB 254x146x31','S275','4500']);await page.keyboard.press('Escape');
 await page.click('#hifi-tool-tray');await again.waitFor();assert.equal(await value('Grade or material'),'Stainless');await page.keyboard.press('Escape');
 await page.click('#hifi-workspace-button');await page.click('[data-workspace="general-3d"]');await page.click('#hifi-tool-wall');await again.waitFor();assert.equal(await value('Height (mm)'),'3300');
 done('Pipe, fittings, steel, tray, wall and the catalogue start with the last options, also after a restart');assert.deepEqual(t.errors,[]);await context.close();
}

/* ---- Orbit ---- */
async function orbit(){
 const t=await start(),{page,me}=t;await t.prepare([['L-1',[[0,0,0],[6000,0,0],[6000,4000,0],[6000,4000,3000]],SPEC]]);await page.waitForTimeout(300);const before=await t.model();
 const look=three=>page.evaluate(three=>{const r=three?window.__threeEdit.renderer:window.__viewerShell.renderer,d=r._camera.position.clone().sub(r._controls.target).normalize();return [d.x,d.y,d.z];},three),turned=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]))>.2;
 for(const three of [false,true]){
  const where=three?'3D Edit':'Smart 2D',at=p=>me.at(p,three);if(three){await page.locator('#hifi-tab-three-edit').click();await page.waitForFunction(()=>window.__threeEdit?.renderer?._camera);await page.waitForTimeout(500);}
  const button=three?page.locator('.three-edit-views').getByRole('button',{name:'Orbit',exact:true}):page.locator('#hifi-btn-orbit'),was=await look(three);await button.click();assert.equal(await button.getAttribute('aria-pressed'),'true');
  await me.until(()=>me.picked(),ids=>!ids.length,where+': nothing picked at the start');const p=await at([3000,0,0]);await me.drag(p,{x:p.x+90,y:p.y-110});await page.waitForTimeout(300);assert.ok(turned(was,await look(three)),where+': the view turned');assert.deepEqual(await me.picked(),[],where+': the drag picked nothing');assert.equal(await t.model(),before,where+': and moved nothing');
  await me.click(await at([3000,0,0]));await me.until(()=>page.evaluate(three=>three?document.querySelector('.three-edit-properties,.three-edit-inspector dl')?.textContent||'':JSON.stringify(window.__viewerShell.getSharedSelection()),three),v=>/seg:|PIPE/.test(v),where+': a click still picks');
  await page.keyboard.press('Escape');assert.equal(await button.getAttribute('aria-pressed'),'false',where+': Esc ends it');await page.keyboard.press('Escape');if(!three)await me.until(()=>me.picked(),ids=>!ids.length,'the next Esc lets go of the pipe');
 }
 await page.locator('#hifi-btn-piping').click();await page.waitForTimeout(300);await t.view('plan');await t.tool('VA','Valve');await page.locator('#hifi-btn-orbit').click();
 const was=await look(false);await me.drag({x:650,y:500},{x:720,y:420});await page.waitForTimeout(300);assert.ok(turned(was,await look(false)));assert.equal(await t.model(),before,'a drag places no valve');await me.move(await me.at([3000,0,0]));await me.until(()=>t.tip(),x=>x.length===3,'the pipe in the turned view');await page.mouse.down();await page.mouse.up();await parts(t,5);
 await page.keyboard.press('Escape');assert.equal(await t.strip.count(),1,'the first Esc ends only Orbit');await page.keyboard.press('Escape');await t.strip.waitFor({state:'detached'});
 await page.locator('#hifi-btn-orbit').click();await page.locator('#hifi-mode-switch button').first().click();await page.waitForFunction(()=>document.getElementById('hifi-shell').dataset.mode==='draw');assert.equal(await page.evaluate(()=>Boolean(window.__viewerShell.renderer._orbitTool)),false,'2D Draw stays flat');
 done('Orbit turns the view with the left button in Smart 2D and 3D Edit; clicks still pick and place');assert.deepEqual(t.errors,[]);await t.context.close();
}
try{for(const [name,run] of Object.entries({valve,fittings,views,remember,orbit}))if(!only||only===name)await run();}finally{await browser.close();site.close();}
