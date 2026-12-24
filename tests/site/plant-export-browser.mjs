/**
 * Plant: cable tray is drawn on the steel frame and made from drawing lines; the RVM and ATT files
 * of steel, piping and tray are read back part by part.
 *   node tests/site/plant-export-browser.mjs --site _site [--width 1100] [--only tray] [--shots folder]
 */
import assert from 'node:assert/strict';
import {mkdirSync,readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {createProject} from '../../core/engineering/project-format.js';
import {frame,openBrowser,openEditor,openProject,option,repo,serve} from './harness.mjs';
import {readAtt,readRvm} from '../rvm-read-back.mjs';
const site=await serve(option('--site','_site')),browser=await openBrowser(),done=text=>console.log('ok - '+text),i=process.argv.indexOf('--width'),width=i<0?1440:Number(process.argv[i+1]),shots=option('--shots');if(shots)mkdirSync(shots,{recursive:true});
const until=async(read,want,what)=>{for(let n=0;;n++){try{const v=await read();want(v);return v;}catch(e){if(n>=100)throw Error(what+': '+e.message);await new Promise(f=>setTimeout(f,100));}}};
const typed=async(page,text)=>{const line=page.locator('#hifi-cad-cmdbar input').first();await line.fill(text);await line.press('Enter');};
const routes=page=>page.evaluate(()=>window.__viewerShell.getRouteEngine().getRoutes().map(r=>[r.spec.custom?.['STEEL-SECTION']??'',...r.nodes.map(n=>[n.x,n.y,n.z].map(v=>Math.round(v)).join())]));
const trays=async(page,n)=>until(async()=>(await routes(page)).filter(r=>r[0].startsWith('TRAY')),v=>assert.equal(v.length,n),'number of trays');
const shot=async(page,name)=>{if(!shots)return;await page.waitForTimeout(500);await page.screenshot({path:`${shots}/${width}-${name}.png`});};
const start=async()=>{const e=await openEditor(browser,site.url,{width,...(shots?{deviceScaleFactor:2}:{})});e.page.setDefaultTimeout(8000);return e;};
const end=async({page,context,errors},text)=>{assert.deepEqual(errors,[]);await context.close();done(text);};
const T='TRAY 300x50x1.5',panel=page=>page.locator('.edit-profile');

async function tray(){
 const e=await start(),{page}=e;await openProject(page);await page.click('#hifi-tool-tray');await typed(page,'0,1000,4700');
 // The first point is typed while the tool is still being loaded. It belongs to the tray.
 const form=panel(page);await form.waitFor();await form.getByLabel('Size',{exact:true}).selectOption(T);assert.equal(await page.locator('#hifi-tool-tray').evaluate(b=>b.classList.contains('active')),true);assert.equal(await page.locator('#hifi-tool-profile').evaluate(b=>b.classList.contains('active')),false);
 await typed(page,'@6000,0,0');await trays(page,1);await shot(page,'tray-tool');await typed(page,'@0,3000,0');assert.deepEqual(await trays(page,2),[[T,'0,1000,4700','6000,1000,4700'],[T,'6000,1000,4700','6000,4000,4700']]);
 await form.getByRole('button',{name:'Browse sizes'}).click();const sizes=page.locator('.section-catalogue');await sizes.waitFor();assert.equal(await sizes.getByRole('option').count(),12);await shot(page,'tray-sizes');await sizes.getByRole('option',{name:/TRAY 450x50x2/}).click();await sizes.getByRole('button',{name:'Draw with this size'}).click();assert.equal(await form.getByLabel('Size',{exact:true}).inputValue(),'TRAY 450x50x2');
 await page.keyboard.press('Escape');await form.waitFor({state:'detached'});await page.keyboard.press('Control+z');await trays(page,1);await page.keyboard.press('Control+y');await trays(page,2);
 await page.evaluate(()=>{const r=window.__viewerShell.getRouteEngine().getRoutes().at(-1),id='route:'+r.id+':seg:'+r.segments[0].id;window.__viewerShell.setSharedSelection([id],id);});
 const edit=page.locator('.steel-editor');await edit.getByRole('heading',{name:'Cable tray'}).waitFor();await edit.getByLabel('Size',{exact:true}).selectOption('TRAY 600x100x2');await edit.getByRole('button',{name:'Apply cable tray'}).click();await until(()=>routes(page),v=>assert.equal(v.at(-1)[0],'TRAY 600x100x2'),'the new size');
 // The steel tool keeps its own section, grade and highlight.
 await page.keyboard.press('Escape');await page.click('#hifi-tool-profile');await form.waitFor();assert.equal(await form.getByLabel('Grade or material').inputValue(),'');assert.ok(!(await form.getByLabel('Section',{exact:true}).innerText()).includes('TRAY'));await page.keyboard.press('Escape');
 await page.click('#hifi-tab-three-edit');await page.locator('.three-edit-tree, .three-edit-row').first().waitFor();await shot(page,'tray-3d');
 await end(e,'cable tray is drawn on the frame, changed and undone; a point typed while the tool loads counts');
}
async function drawing(){
 const e=await start(),{page}=e,line=(a,b)=>['0','LINE','8','TRAYS','10',a[0],'20',a[1],'11',b[0],'21',b[1]].map(String),dxf=['0','SECTION','2','HEADER','9','$ACADVER','1','AC1015','9','$INSUNITS','70','4','0','ENDSEC','0','SECTION','2','ENTITIES',...line([0,0],[4000,0]),...line([4000,0],[4000,2500]),'0','ENDSEC','0','EOF'].join('\n');
 const input=await page.evaluate(()=>[...document.querySelectorAll('input[type=file]')].find(i=>/pcfx/.test(i.accept)).id);await page.setInputFiles('#'+input,{name:'trays.dxf',mimeType:'application/dxf',buffer:Buffer.from(dxf)});await page.waitForFunction(()=>window.__cadCoordinator.session.document?.entities.length===2);
 await page.evaluate(()=>{const s=window.__cadCoordinator.session;s.selectionManager.set(s.document.entities.map(x=>x.id));});await page.locator('.edit-bar:visible').getByRole('button',{name:'To model',exact:true}).click();
 const form=page.locator('.edit-to-model');await form.getByRole('button',{name:'Cable tray',exact:true}).click();await form.getByLabel('Level').first().fill('3000');await form.getByLabel('Size',{exact:true}).selectOption(T);assert.equal(await form.getByLabel('Size family').isVisible(),false);await shot(page,'tray-from-lines');await form.getByRole('button',{name:'Create trays'}).click();await form.getByText('2 cable trays created').waitFor();
 assert.deepEqual(await trays(page,2),[[T,'0,0,3000','4000,0,3000'],[T,'4000,0,3000','4000,2500,3000']]);await end(e,'drawing lines become cable tray');
}
/** The files of a ZIP archive without compression. */
function unzip(b){const out=new Map();for(let at=0;b.readUInt32LE(at)===0x04034b50;){const size=b.readUInt32LE(at+18),name=b.readUInt16LE(at+26),from=at+30+name;out.set(b.subarray(at+30,from).toString(),b.subarray(from,from+size));at=from+size;}return out;}
async function files(){
 const e=await start(),{page}=e,steel=JSON.parse(readFileSync(frame)).model,pipe=JSON.parse(gunzipSync(readFileSync(repo+'tests/fixtures/pr41-benchmark/R22-final.eng25d.gz'))).model;
 await openProject(page,{name:'Unit 12.eng25d',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(createProject({model:{...steel,routes:[...steel.routes,...pipe.routes]},selection:{ids:[]}},'Unit 12')))},12);
 await page.click('#hifi-tool-tray');const form=panel(page);await form.waitFor();await form.getByLabel('Size',{exact:true}).selectOption(T);await typed(page,'0,1000,4700');await typed(page,'@6000,0,0');await trays(page,1);await page.keyboard.press('Escape');
 const loaded=()=>page.evaluate(()=>[...new Set(performance.getEntriesByType('resource').map(e=>e.name).filter(n=>n.endsWith('.js')))]),before=await loaded(),got=[];page.on('download',d=>got.push(d));const dialog=page.locator('.rvm-export-dialog'),open=async()=>{await page.click('#hifi-btn-export-rvm');await dialog.waitFor();};
 const collect=async n=>{await until(async()=>got.length,v=>assert.equal(v,n),'downloads');const out=new Map();for(const d of got.splice(0))out.set(d.suggestedFilename(),readFileSync(await d.path()));return out;};
 await open();assert.ok((await loaded()).length>before.length,'its code is loaded on first use');assert.equal(await dialog.getByRole('checkbox').count(),4);await shot(page,'rvm-dialog');await dialog.getByRole('button',{name:'Export',exact:true}).click();const one=await collect(2);assert.deepEqual([...one.keys()].sort(),['Unit 12.att','Unit 12.rvm']);
 const rvm=readRvm(one.get('Unit 12.rvm')),att=readAtt(one.get('Unit 12.att').toString()),leaves=rvm.nodes.filter(n=>n.solids.length),tree=rvm.nodes.map(n=>n.path.join('/'));assert.deepEqual([...att.keys()],tree,'the ATT file has the same tree');
 assert.deepEqual(rvm.nodes.filter(n=>n.path.length===2).map(n=>n.name).sort(),['Cable tray','Piping','Steel','Supports']);
 const count=d=>leaves.filter(l=>l.path[1]===d).length;assert.equal(count('Steel'),11);assert.equal(count('Cable tray'),1);assert.equal(count('Supports'),2);assert.ok(count('Piping')>=16);
 // Steel weight from the shapes in the file against the catalogue weight of the members.
 const mass=leaves.filter(l=>l.path[1]==='Steel').reduce((s,l)=>s+l.solids[0].volume*7850/1e9,0),table=leaves.filter(l=>l.path[1]==='Steel').reduce((s,l)=>s+Number(att.get(l.path.join('/')).WEIGHT_KG),0);assert.ok(Math.abs(mass/table-1)<.005,mass+' / '+table);
 const [shelf]=leaves.filter(l=>l.path[1]==='Cable tray');assert.deepEqual([...shelf.solids[0].min,...shelf.solids[0].max].map(v=>Math.round(v)+0),[0,850,4700,6000,1150,4750]);
 assert.match(await page.locator('#hifi-status-text').innerText(),/^RVM download requested: \d+ parts/);await dialog.waitFor({state:'detached'});
 await open();await dialog.getByLabel('Files').selectOption('EACH');await dialog.getByRole('checkbox',{name:/Supports/}).uncheck();await dialog.getByRole('button',{name:'Export',exact:true}).click();const zip=await collect(1),inside=unzip(zip.get('Unit 12 RVM.zip'));
 assert.deepEqual([...inside.keys()],['Piping','Steel','Cable tray'].flatMap(d=>['Unit 12 '+d+'.rvm','Unit 12 '+d+'.att']));const parts=n=>readRvm(inside.get('Unit 12 '+n+'.rvm')).nodes.filter(x=>x.solids.length).length;assert.deepEqual([parts('Piping'),parts('Steel'),parts('Cable tray')],[count('Piping'),11,1]);
 // Nothing chosen gives no file; Esc leaves the model as it is.
 await open();for(const b of await dialog.getByRole('checkbox').all())await b.uncheck();assert.equal(await dialog.getByRole('button',{name:'Export',exact:true}).isDisabled(),true);await page.keyboard.press('Escape');await dialog.waitFor({state:'detached'});
 await page.click('#hifi-workspace-button');await page.click('[data-workspace="general-3d"]');await page.waitForFunction(()=>document.getElementById('hifi-shell').dataset.workspace==='general-3d');assert.equal(await page.evaluate(()=>['hifi-btn-export-rvm','hifi-tool-tray'].filter(id=>getComputedStyle(document.getElementById(id)).display!=='none'&&document.getElementById(id).checkVisibility()).length),0);
 await end(e,`${leaves.length} parts of steel, piping, supports and tray come back from the RVM and ATT files in place, with names and groups`);
}
const only=process.argv.indexOf('--only');
try{for(const run of [tray,drawing,files])if(only<0||process.argv[only+1]===run.name)await run();}finally{await browser.close();site.close();}
