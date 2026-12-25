/**
 * The DWF export with real clicks: the whole model, single parts, disciplines, overlays, names, the way up, the
 * schema way with its report, and drawings. Every file is read back part by part, and once more in the ISO studio.
 *   node tests/site/dwf-export-browser.mjs --site reports/site [--only model|picked|schema|drawing|studio] [--shots folder]
 */
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {openBrowser,openEditor,openProject,option,repo,serve} from './harness.mjs';
import {lineAndFrame} from '../designer/files.mjs';
import {extractDwfArchive,parseDwfObjectProperties,parseW3dToScene} from '../../js/popups/iso/iso-dwf-reader.js';
const only=process.argv.includes('--only')?process.argv[process.argv.indexOf('--only')+1]:null,shots=option('--shots',null),done=text=>console.log('ok - '+text);
const site=await serve(option('--site','_site')),browser=await openBrowser(),sorted=l=>[...l].sort();

async function start(){
 const e=await openEditor(browser,site.url,{width:1440,height:900,deviceScaleFactor:shots?2:1}),{page}=e,got=[];page.setDefaultTimeout(8000);page.on('download',d=>got.push(d));
 const dialog=page.locator('.dwf-export-dialog'),field=name=>dialog.getByLabel(name,{exact:true}),status=()=>page.locator('#hifi-status-text').textContent();
 return {...e,dialog,field,status,open:async()=>{await page.locator('#hifi-btn-export-dwf').click();await dialog.waitFor();},
  more:()=>dialog.locator('summary').click(),shot:async name=>{if(shots)await page.screenshot({path:shots+'/dwf-'+name+'.png'});},
  async file(){await dialog.getByRole('button',{name:/^Export/}).click();for(let n=0;!got.length;n++){if(n>200)throw Error('no file: '+await dialog.getByRole('status').textContent());await page.waitForTimeout(100);}
   const d=got.shift(),bytes=readFileSync(await d.path()),a=await extractDwfArchive(new Uint8Array(bytes)),scene=parseW3dToScene(a.w3dBytes,a.xmlText);return {name:d.suggestedFilename(),bytes,xml:a.xmlText,entries:a.entryNames,scene,parts:scene.instances.map(x=>x.meta),objects:parseDwfObjectProperties(a.xmlText).comps};}};
}
const end=async({errors,context},text)=>{assert.deepEqual(errors,[]);await context.close();done(text);};
const box=parts=>parts.reduce((b,x)=>b.map((side,s)=>side.map((v,k)=>Math[s?'max':'min'](v,x[s?'bmax':'bmin'][k]))),[[Infinity,Infinity,Infinity],[-Infinity,-Infinity,-Infinity]]);
const count=(parts,type)=>parts.filter(p=>p.Type===type).length;
const withModel=async()=>{const t=await start(),{file,routes}=await lineAndFrame();await openProject(t.page,file,routes);return t;};

async function model(){
 const t=await withModel(),{page,dialog,field}=t;await t.open();
 assert.match(await dialog.getByRole('status').textContent(),/^99 parts and support symbols|^104 parts/);assert.equal(await field('What').isVisible(),false,'nothing is picked');await t.shot('window');
 const all=await t.file();await dialog.waitFor({state:'detached'});assert.equal(all.name,'line-and-frame.dwf');assert.match(await t.status(),/^DWF download requested: 104 parts$/);
 // Every part of the model: also the 32 beams with a section that the schema way does not know.
 assert.deepEqual(['PIPE','ELBOW','FLANGE','GASKET','VALVE','TEE','SUPPORT','STEEL-MEMBER'].map(x=>count(all.parts,x)),[13,7,4,4,2,1,5,68]);
 assert.equal(new Set(all.parts.map(p=>p.Name)).size,104,'a name for each part');for(const n of ['HV-07','HV-08','TEE-1','Pipe DN150 1','C1 UC 203x203x46'])assert.ok(all.parts.some(p=>p.Name.includes(n)),n);
 // Same place and size as the model: millimetres, Z up. The tallest column ends at 8000, a beam on top of it a little higher.
 const [lo,hi]=box(all.scene.instances),near=(a,b)=>assert.ok(Math.abs(a-b)<.5,a+' is not '+b);near(lo[0],-101.8);near(hi[0],24101.8);near(lo[2],0);near(hi[2],8125.7);assert.equal(all.scene.upAxisAuto,'Z');
 const c1=all.scene.instances.find(x=>x.meta.Name.startsWith('C1 '));near(c1.bmax[2]-c1.bmin[2],8000);near(c1.bmax[0]-c1.bmin[0],203.6);assert.equal(all.objects.find(o=>o.Name.startsWith('C1 ')).WEIGHT_KG,'368.8');
 assert.ok(all.entries.some(n=>n.endsWith('_thumbnail.png')));assert.ok(!all.entries.some(n=>n.endsWith('.w2d')));

 // One discipline, no overlay, Y up, names by size and line, with the sheet.
 await t.open();for(const label of [/^Steel/,/^Support symbols/])await dialog.getByRole('checkbox',{name:label}).uncheck();await dialog.getByRole('checkbox',{name:/^Supports/}).uncheck();assert.match(await dialog.getByRole('status').textContent(),/^31 parts in line-and-frame\.dwf$/);
 await t.more();await field('Names in the tree').selectOption({label:'Size and line, such as 150-L-101'});await field('Up is').selectOption('Y');await dialog.getByRole('checkbox',{name:/2D sheet/}).check();await t.shot('more');
 const pipes=await t.file();await dialog.waitFor({state:'detached'});assert.equal(pipes.parts.length,31);assert.ok(pipes.entries.some(n=>n.endsWith('.w2d')));assert.equal(pipes.scene.upAxisAuto,'Y');near(box(pipes.scene.instances)[1][1]-box(pipes.scene.instances)[0][1],box(all.scene.instances.filter(x=>!/STEEL|SUPPORT/.test(x.meta.Type)))[1][2]-box(all.scene.instances.filter(x=>!/STEEL|SUPPORT/.test(x.meta.Type)))[0][2]);
 // The tree shows size and line, each name once; the property Name stays that of the editor.
 const tree=[...pipes.xml.matchAll(/category="Display" name="Name" value="([^"]*)"/g)].map(m=>m[1]);for(const n of ['150-L-101','150-L-101 #2','100-L-118'])assert.ok(tree.includes(n),n);assert.ok(pipes.parts.some(p=>p.Name==='Pipe DN150 1'));

 // The choices are kept; angles are typed; a wrong angle is told and nothing is written.
 await t.open();await t.more();assert.equal(await field('Up is').inputValue(),'Y');await field('Up is').selectOption('TURN');await field('Turn about X, Y, Z in degrees').fill('0, 90');await dialog.getByRole('button',{name:'Export'}).click();assert.match(await dialog.getByRole('status').textContent(),/type three angles/);
 await field('Turn about X, Y, Z in degrees').fill('0, 0, 90');const turned=await t.file(),[a,b]=box(turned.scene.instances);near(b[1]-a[1],hi[0]-lo[0]);near(b[2],hi[2]);
 await page.keyboard.press('Escape');await end(t,'the whole model, one discipline, names, up and angles');
}

async function picked(){
 const t=await withModel(),{page,dialog,field}=t,ids=await page.evaluate(()=>{const e=window.__viewerShell.getRouteEngine(),all=[...e.getDerivedComponents(),...e.getInlineComponents()];return Object.fromEntries(['VALVE','ELBOW','STEEL-MEMBER','PIPE','SUPPORT'].map(x=>[x,all.find(c=>c.type===x).id]));});
 // In 128, one valve, one elbow or one beam gave the whole model, and one pipe the whole line.
 for(const [type,id] of Object.entries(ids)){
  await page.evaluate(id=>window.__viewerShell.setSharedSelection([id],id),id);await t.open();assert.equal(await field('What').inputValue(),'ALL','the whole model stays the first choice');await field('What').selectOption('PICKED');assert.match(await dialog.getByRole('status').textContent(),/^1 part/);
  if(type==='VALVE')await t.shot('picked');const one=await t.file();await dialog.waitFor({state:'detached'});assert.deepEqual(one.parts.map(p=>p.Type),[type]);assert.equal(one.objects[0].SOURCE_UID,id);
 }
 await page.evaluate(ids=>window.__viewerShell.setSharedSelection(ids,ids[0]),[ids.VALVE,ids['STEEL-MEMBER']]);await t.open();await field('What').selectOption('PICKED');assert.deepEqual(sorted((await t.file()).parts.map(p=>p.Type)),['STEEL-MEMBER','VALVE']);
 await end(t,'only what is picked: a valve, an elbow, a beam, a pipe, a support, two parts');
}

async function schema(){
 const t=await withModel(),{page,dialog,field}=t;await t.open();await field('Shapes').selectOption('SCHEMA');assert.match(await dialog.textContent(),/A section that the schema does not know is left out/);await t.more();await field('Supports').selectOption('hybrid');
 const some=await t.file();await dialog.getByRole('button',{name:'Save list'}).waitFor();assert.match(await dialog.getByRole('status').textContent(),/^DWF download requested: 72 parts\.$/);assert.match(await dialog.textContent(),/Left out: S1 UB 203x133x25 \(the schema does not know its section\).* and 29 more/);assert.match(await t.status(),/32 parts left out/);await t.shot('schema');
 assert.equal(count(some.parts,'STEEL-MEMBER'),36);const names=some.objects.map(o=>o.Name);assert.ok(names.includes('C1'));
 const waiting=page.waitForEvent('download');await dialog.getByRole('button',{name:'Save list'}).click();const report=JSON.parse(readFileSync(await (await waiting).path()));assert.equal(report.leftOut.length,32);assert.equal(report.details.summary.exportedSourceCount,72);
 await field('Own schema (JSON)').setInputFiles({name:'x.json',mimeType:'application/json',buffer:Buffer.from('{ not json')});await page.waitForFunction(()=>/cannot be read/.test(document.querySelector('.dwf-export-dialog [role=status]').textContent));
 await dialog.getByRole('button',{name:'Close'}).click();await dialog.waitFor({state:'detached'});await end(t,'made from UXML by a schema: what is missing is said and can be saved');
}

async function drawing(){
 const t=await start(),{page,dialog,field}=t;await page.setInputFiles('#hifi-input-pcf',repo+'tests/fixtures/dxf/fid07-visual-fixture.dxf');await page.waitForFunction(()=>window.__cadCoordinator.session.document?.entities.length===6);
 await t.open();assert.equal(await field('Shapes').isVisible(),false);await t.shot('drawing');const all=await t.file();await dialog.getByRole('button',{name:'Close'}).waitFor();
 assert.equal(all.name,'fid07-visual-fixture.dwf');assert.equal(all.parts.length,5);assert.match(await dialog.textContent(),/Left out: 1 text\./);const [lo,hi]=box(all.scene.instances);assert.deepEqual([lo[0],hi[0],hi[1]].map(Math.round),[50,380,300]);
 await dialog.getByRole('button',{name:'Close'}).click();await page.evaluate(()=>{const s=window.__cadCoordinator.session;s.selectionManager.set([s.document.entities[0].id]);});await t.open();await field('What').selectOption('PICKED');assert.equal((await t.file()).parts.length,1);
 await end(t,'a drawing: its lines, one picked line, and what stays out');
}
async function studio(){
 const t=await withModel();await t.open();const {bytes}=await t.file();await t.dialog.waitFor({state:'detached'});
 const load=async(page,want)=>{
  if(!await page.locator('.iso-studio-dialog').count())await page.locator('#hifi-btn-iso-studio').click();const pill=()=>page.evaluate(()=>document.querySelector('.iso-studio-dialog iframe')?.contentDocument?.getElementById('statsPill')?.textContent||'');
  for(let n=0;!await pill();n++){if(n>100)throw Error('the studio did not open');await page.waitForTimeout(100);}if(want.before)assert.match(await pill(),want.before);
  await page.frameLocator('.iso-studio-dialog iframe').locator('#dwfFileInput').setInputFiles({name:'line-and-frame.dwf',mimeType:'model/vnd.dwf',buffer:bytes});let now='';for(let n=0;!want.after.test(now=await pill());n++){if(n>100)throw Error('the studio shows '+now);await page.waitForTimeout(100);}if(shots)await page.waitForTimeout(800);
 };
 // Beside the open model, the file gives its properties to all 99 solids. On its own, it is the whole model.
 await load(t.page,{before:/^99 Parts/,after:/99 Parts \| Enriched 99/});await t.shot('studio-model');assert.deepEqual(t.errors,[]);await t.context.close();
 const e=await start();await load(e.page,{after:/^104 Parts/});await e.shot('studio-file');await end(e,'the ISO studio opens the file');
}
const jobs={model,picked,schema,drawing,studio};
try{for(const [name,job] of Object.entries(jobs))if(!only||only===name)await job();}finally{await browser.close();site.close?.();}
