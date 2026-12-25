/**
 * Plant: cable tray is drawn on the steel frame and made from drawing lines; the RVM and ATT files
 * of steel, piping and tray are read back part by part; overlays are switched on the canvas and exported;
 * a pipe corner without an elbow is a bend in every view and file, and stays a corner in the model.
 *   node tests/site/plant-export-browser.mjs --site _site [--width 1100] [--only tray] [--shots folder]
 */
import assert from 'node:assert/strict';
import {mkdirSync,readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {createProject} from '../../core/engineering/project-format.js';
import {supportRestraints} from '../../core/engineering/support-restraints.js';
import {download,frame,openBrowser,openEditor,openProject,option,readGlb,repo,serve} from './harness.mjs';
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
 const e=await start(),{page}=e,steel=JSON.parse(readFileSync(frame)).model,pipe=JSON.parse(gunzipSync(readFileSync(repo+'tests/fixtures/pr41-benchmark/R22-final.eng25d.gz'))).model,P=(x,y,z)=>({x,y,z});
 // Its large end has no outside diameter, so the canvas draws it from the nominal size.
 const loose={id:'RED-9',type:'REDUCER',geometry:{origin:P(9076,0,0),ep1:P(9000,0,0),ep2:P(9152,0,0),bore:200,reducerSmallOdMm:168.3},attributes:{NAME:'RED-9'}};
 await openProject(page,{name:'Unit 12.eng25d',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(createProject({model:{...steel,routes:[...steel.routes,...pipe.routes],components:[...(steel.components||[]),loose]},selection:{ids:[]}},'Unit 12')))},12);
 await page.click('#hifi-tool-tray');const form=panel(page);await form.waitFor();await form.getByLabel('Size',{exact:true}).selectOption(T);await typed(page,'0,1000,4700');await typed(page,'@6000,0,0');await trays(page,1);await page.keyboard.press('Escape');
 const loaded=()=>page.evaluate(()=>[...new Set(performance.getEntriesByType('resource').map(e=>e.name).filter(n=>n.endsWith('.js')))]),before=await loaded(),got=[];page.on('download',d=>got.push(d));const dialog=page.locator('.rvm-export-dialog'),open=async()=>{await page.click('#hifi-btn-export-rvm');await dialog.waitFor();};
 const collect=async n=>{await until(async()=>got.length,v=>assert.equal(v,n),'downloads');const out=new Map();for(const d of got.splice(0))out.set(d.suggestedFilename(),readFileSync(await d.path()));return out;};
 await open();assert.ok((await loaded()).length>before.length,'its code is loaded on first use');assert.equal(await dialog.getByRole('group',{name:'Disciplines'}).getByRole('checkbox').count(),4);assert.equal(await dialog.getByRole('group',{name:'Overlays'}).getByRole('checkbox',{name:'Support symbols (2)'}).isChecked(),true);await shot(page,'rvm-dialog');await dialog.getByRole('button',{name:'Export',exact:true}).click();const one=await collect(2);assert.deepEqual([...one.keys()].sort(),['Unit 12.att','Unit 12.rvm']);
 const rvm=readRvm(one.get('Unit 12.rvm')),att=readAtt(one.get('Unit 12.att').toString()),leaves=rvm.nodes.filter(n=>n.solids.length),tree=rvm.nodes.map(n=>n.path.join('/'));assert.deepEqual([...att.keys()],tree,'the ATT file has the same tree');
 assert.deepEqual(rvm.nodes.filter(n=>n.path.length===2).map(n=>n.name).sort(),['Cable tray','Overlays','Piping','Steel','Supports']);
 const count=d=>leaves.filter(l=>l.path[1]===d).length;assert.equal(count('Steel'),11);assert.equal(count('Cable tray'),1);assert.equal(count('Supports'),2);assert.ok(count('Overlays')>=2);assert.ok(leaves.filter(l=>l.path[1]==='Overlays').every(l=>att.get(l.path.join('/')).Type==='MARK'));assert.ok(count('Piping')>=16);
 const [cone,...others]=leaves.find(l=>att.get(l.path.join('/')).SOURCE_UID==='RED-9').solids;assert.equal(others.length,0);assert.deepEqual([cone.kind,cone.min[0],cone.max[0]].map(v=>typeof v==='number'?Math.round(v):v),['cone',9000,9152],'as on the canvas');
 // Steel weight from the shapes in the file against the catalogue weight of the members.
 const mass=leaves.filter(l=>l.path[1]==='Steel').reduce((s,l)=>s+l.solids[0].volume*7850/1e9,0),table=leaves.filter(l=>l.path[1]==='Steel').reduce((s,l)=>s+att.get(l.path.join('/')).WEIGHT_KG,0);assert.ok(Math.abs(mass/table-1)<.005,mass+' / '+table);
 const [shelf]=leaves.filter(l=>l.path[1]==='Cable tray');assert.deepEqual([...shelf.solids[0].min,...shelf.solids[0].max].map(v=>Math.round(v)+0),[0,850,4700,6000,1150,4750]);
 assert.match(await page.locator('#hifi-status-text').innerText(),/^RVM download requested: \d+ parts and \d+ marks/);await dialog.waitFor({state:'detached'});
 await open();await dialog.getByLabel('Files').selectOption('EACH');await dialog.getByRole('checkbox',{name:/^Supports/}).uncheck();await dialog.getByRole('button',{name:'Export',exact:true}).click();const zip=await collect(1),inside=unzip(zip.get('Unit 12 RVM.zip'));
 assert.deepEqual([...inside.keys()],['Piping','Steel','Cable tray','Support symbols'].flatMap(d=>['Unit 12 '+d+'.rvm','Unit 12 '+d+'.att']));const parts=n=>readRvm(inside.get('Unit 12 '+n+'.rvm')).nodes.filter(x=>x.solids.length).length;assert.deepEqual([parts('Piping'),parts('Steel'),parts('Cable tray'),parts('Support symbols')],[count('Piping'),11,1,count('Overlays')]);
 // Nothing chosen gives no file; Esc leaves the model as it is.
 await open();for(const b of await dialog.getByRole('checkbox').all())await b.uncheck();assert.equal(await dialog.getByRole('button',{name:'Export',exact:true}).isDisabled(),true);await page.keyboard.press('Escape');await dialog.waitFor({state:'detached'});
 await page.click('#hifi-workspace-button');await page.click('[data-workspace="general-3d"]');await page.waitForFunction(()=>document.getElementById('hifi-shell').dataset.workspace==='general-3d');assert.equal(await page.locator('#hifi-tool-tray').isVisible(),false);
 for(const s of ['#hifi-btn-export-rvm','#hifi-menu-display [data-overlay=support-symbols]'])assert.equal(await page.locator(s).evaluate(x=>getComputedStyle(x).display),'none',s);
 // The DXF has every member too: as a line with its mark and section, or with its solid when the settings ask for it.
 const members=async()=>{const l=(await download(page,'hifi-btn-export-dxf')).bytes.toString().split(/\r?\n/),n={};for(let i=l.indexOf('ENTITIES')+1;l[i+1]!=='ENDSEC';){const type=l[i+1];let layer;for(i+=2;l[i]!=='0';i+=2)if(l[i]==='8')layer=l[i+1];if(['STEEL','CABLE TRAY'].includes(layer)){const k=layer+' '+type;n[k]=(n[k]||0)+1;}}return n;};
 assert.deepEqual(await members(),{'STEEL LINE':11,'STEEL TEXT':11,'CABLE TRAY LINE':1,'CABLE TRAY TEXT':1});assert.match(await page.locator('#hifi-status-text').innerText(),/ 0 unsupported components omitted/);
 await page.evaluate(()=>[...document.querySelectorAll('button')].find(b=>b.textContent==='Runtime settings').click());await page.getByLabel(/^DXF export steel and cable tray solids/).fill('1');await page.getByRole('button',{name:'Apply',exact:true}).click();
 assert.deepEqual(await members(),{'STEEL MESH':11,'STEEL TEXT':11,'CABLE TRAY MESH':1,'CABLE TRAY TEXT':1});
 await end(e,`${leaves.length} parts of steel, piping, supports and tray come back from the RVM and ATT files in place, with names and groups`);
}
/** Supports without a body of their own: what a review file shows of them is the overlay. */
async function overlays(){
 const support=(id,kind,fraction)=>({id,type:'SUPPORT',anchor:{segmentId:'S',fraction},payload:{id,component:'SUPPORT',supportType:kind,supportName:id},restraints:supportRestraints(kind)}),kinds=['REST','GUIDE','LINESTOP','ANCHOR','SPRING'];
 const line={id:'L-7',spec:{pipeline:'L-7',size:150,odMm:168.3,wallThicknessMm:7.11},nodes:[{id:'A',x:0,y:0,z:3000},{id:'B',x:6000,y:0,z:3000}],segments:[{id:'S',from:'A',to:'B',kind:'PIPE'}],engineering:kinds.map((k,i)=>support('S-0'+(i+1),k,(i+1)/6))};
 const e=await start(),{page}=e;await openProject(page,{name:'Supports.eng25d',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(createProject({model:{routes:[line],components:[],guides:[]},selection:{ids:[]}},'Supports')))},1);
 // A symbol is a drawn object of its support; the name label stays whatever the switch says.
 const drawn=()=>page.evaluate(()=>{const r=window.__viewerShell.renderer,own=id=>[...(r._componentRoots.roots.get(id)||[])];return [1,2,3,4,5].map(n=>own('S-0'+n).filter(o=>o.parent!==r._labelGroup).length+'/'+own('S-0'+n).filter(o=>o.parent===r._labelGroup).length).join(' ');});
 const menu=page.locator('#hifi-menu-display'),flip=async on=>{await page.click('#hifi-menu-display-button');const box=menu.getByRole('checkbox',{name:'Support symbols'});assert.equal(await box.isChecked(),!on);await box.setChecked(on);assert.equal(await menu.isVisible(),true,'the menu stays open');await page.keyboard.press('Escape');};
 for(const id of ['hifi-btn-mode-draft2d','hifi-btn-toggle-stick','hifi-btn-mode-3d']){
  await page.click('#hifi-menu-display-button');await page.click('#'+id);const all='1/1 1/1 1/1 1/1 1/1',none='0/1 0/1 0/1 0/1 0/1';await until(drawn,v=>assert.equal(v,all),id+' with symbols');
  await flip(false);await until(drawn,v=>assert.equal(v,none),id+' without symbols');await flip(true);await until(drawn,v=>assert.equal(v,all),id+' with symbols again');
 }
 // 3D Edit has the same switch in its display menu, and both show the same state.
 await flip(false);await page.click('#hifi-tab-three-edit');await page.locator('.three-edit-row, .three-edit-tree').first().waitFor();await page.click('[popovertarget="three-edit-menu-display"]');const other=page.locator('#three-edit-menu-display').getByRole('checkbox',{name:'Support symbols'});assert.equal(await other.isChecked(),false);
 await other.check();await page.keyboard.press('Escape');await shot(page,'symbols-3d-edit');await page.click('#hifi-btn-piping');await until(drawn,v=>assert.equal(v,'1/1 1/1 1/1 1/1 1/1'),'symbols switched on in 3D Edit');
 // The files have their own choice: only the marks, then only the parts.
 const got=[];page.on('download',d=>got.push(d));const dialog=page.locator('.rvm-export-dialog'),save=async(on,off)=>{await page.click('#hifi-btn-export-rvm');await dialog.waitFor();await dialog.getByRole('checkbox',{name:on}).check();for(const name of off)await dialog.getByRole('checkbox',{name}).uncheck();await shot(page,'rvm-overlays');await dialog.getByRole('button',{name:'Export',exact:true}).click();await dialog.waitFor({state:'detached'});await until(async()=>got.length,v=>assert.equal(v,2),'downloads');const rvm=got.splice(0).find(d=>/rvm$/.test(d.suggestedFilename()));return readRvm(readFileSync(await rvm.path())).nodes.filter(n=>n.solids.length).map(n=>n.path.slice(1).join('/'));};
 assert.deepEqual(await save('Support symbols (5)',[/^Piping/,/^Supports/]),['Rest','Guide','Line stop','Anchor','Spring'].map((k,i)=>`Overlays/Support symbols/${k}/Support S-0${i+1} ${k.toLowerCase()}`));assert.equal(await page.locator('#hifi-status-text').innerText(),'RVM download requested: 5 marks');
 assert.deepEqual(await save(/^Piping/,['Support symbols (5)']),['Piping/L-7/Pipe L-7 S']);assert.match(await page.locator('#hifi-status-text').innerText(),/^RVM download requested: 1 part — 5 parts without a solid shape left out: Support S-01, Support S-02, Support S-03 and 2 more$/);
 await end(e,'support symbols are switched in every view and in the export');
}
/** Tools to look at a canvas: what the graphics card draws at points of the model, clicks there, and the views. */
function canvas(page){
 // The brightest pixel near each point, 0 to 765. The background has about 80, a selected pipe 255 and more.
 const seen=(points,owner='__viewerShell')=>page.evaluate(([points,owner])=>{const r=window[owner].renderer,w=r._renderer,c=w.domElement,gl=w.getContext(),px=new Uint8Array(100);w.render(r._scene,r._camera);
  return points.map(([x,y,z])=>{const n=r.projectWorldToNdc(x/1000,z/1000,-y/1000);gl.readPixels(Math.round((n.x+1)/2*c.width)-2,Math.round((n.y+1)/2*c.height)-2,5,5,gl.RGBA,gl.UNSIGNED_BYTE,px);let best=0;for(let i=0;i<100;i+=4)best=Math.max(best,px[i]+px[i+1]+px[i+2]);return best;});},[points,owner]);
 const at=(p,owner='__viewerShell')=>page.evaluate(([[x,y,z],owner])=>{const r=window[owner].renderer,n=r.projectWorldToNdc(x/1000,z/1000,-y/1000),b=r._renderer.domElement.getBoundingClientRect();return {x:b.x+(n.x+1)/2*b.width,y:b.y+(1-n.y)/2*b.height};},[p,owner]);
 const chosen=()=>page.evaluate(()=>window.__viewerShell.getSharedSelection().map(id=>window.__viewerShell.renderer._compIndex.get(id).type+' '+id).join());
 return {
  chosen,
  /** Esc belongs to the bar, which is loaded with the first selection. */
  lets:async()=>{await page.locator('.edit-bar:visible').first().waitFor();await page.keyboard.press('Escape');await until(chosen,v=>assert.equal(v,''),'Esc lets go');},
  drawn:(lit,dark,what,owner)=>until(()=>seen([...lit,...dark],owner),v=>assert.ok(v.slice(0,lit.length).every(x=>x>210)&&v.slice(lit.length).every(x=>x<170),v.join(' ')),what),
  click:async(p,owner)=>{const q=await at(p,owner);await page.mouse.click(q.x,q.y);},
  look:async(id,view)=>{await page.click('#hifi-menu-display-button');await page.click('#'+id);if(await page.locator('#hifi-menu-display:popover-open').count())await page.keyboard.press('Escape');if(!await page.locator(`[data-view="${view}"]`).first().isVisible())await page.click('#hifi-right-viewbar-toggle');await page.locator(`[data-view="${view}"]`).first().click();},
 };
}
const R=304.8,OD=219.1,half=OD/2;
/** On the bend at the corner (2500, 0) seen from above: `r` from its centre, half way round. A sharp corner has nothing there but its own corner point. */
const on=r=>[2500-R+r*Math.SQRT1_2,R-r*Math.SQRT1_2,0],sharp=[2500+half*.85,-half*.85,0];
/** Exports for review and gives the parts of the RVM file with their properties. */
async function review(page){
 const got=[],take=d=>got.push(d);page.on('download',take);await page.click('#hifi-btn-export-rvm');const dialog=page.locator('.rvm-export-dialog');await dialog.waitFor();await dialog.getByRole('button',{name:'Export',exact:true}).click();await until(async()=>got.length,v=>assert.equal(v,2),'downloads');page.off('download',take);
 const bytes=async end=>readFileSync(await got.find(d=>d.suggestedFilename().endsWith(end)).path()),att=readAtt((await bytes('.att')).toString());return readRvm(await bytes('.rvm')).nodes.filter(n=>n.solids.length).map(n=>({...n,attributes:att.get(n.path.join('/'))}));
}
/** A run that was drawn without elbows. */
/** The lines of a DXF file from above, rounded: LINE with both ends, ARC with its centre in its own plane and its radius. */
const entities=bytes=>{const l=bytes.toString().split(/\r?\n/),all=[],v=x=>Math.round(x*10)/10+0;for(let i=l.indexOf('ENTITIES')+1;l[i+1]!=='ENDSEC';){const type=l[i+1],g={};for(i+=2;l[i]!=='0';i+=2)g[l[i]]=l[i+1];if(type==='LINE')all.push([type,v(g[10])+','+v(g[20]),v(g[11])+','+v(g[21])]);if(type==='ARC')all.push([type,v(g[10])+','+v(g[20]),v(g[40])]);}return all;};
async function corners(){
 const P=[[0,0,0],[2500,0,0],[2500,2000,0],[2500,2000,1800]],line={id:'L-9',spec:{pipeline:'L-9',size:'NPS8',schedule:'40',odMm:OD,wallThicknessMm:8.18},nodes:P.map(([x,y,z],i)=>({id:'N'+i,x,y,z})),segments:[0,1,2].map(i=>({id:'S'+i,from:'N'+i,to:'N'+(i+1),kind:'PIPE'}))};
 const e=await start(),{page}=e;await openProject(page,{name:'Run.eng25d',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(createProject({model:{routes:[line],components:[],guides:[]},selection:{ids:[]}},'Run')))},1);
 const {drawn,click,look,chosen,lets}=canvas(page),first='ELBOW route:L-9:elbow:S0:S1';
 await look('hifi-btn-mode-draft2d','plan');await drawn([on(R+half),on(R-half),[1000,half,0],[1000,-half,0]],[on(R+half*.5),sharp],'Draft 2D shows a bend');await click(on(R));await until(chosen,v=>assert.equal(v,first),'a click on the bend');await shot(page,'corner-draft');
 // From the front the pipes are as wide as from above. The last one goes up, and the bend below it is seen from the side.
 await lets();await look('hifi-btn-mode-draft2d','front');await drawn([[1000,0,half],[1000,0,-half],[2500-half,2000,1200],[2500+half,2000,1200]],[[1000,0,half*.5],[2500-half*.5,2000,1200]],'the outline follows the view');
 await look('hifi-btn-toggle-stick','plan');await drawn([on(R),[1000,0,0]],[[2500,0,0]],'the line diagram shows a bend');await click(on(R));await until(chosen,v=>assert.equal(v,first),'a click on the line');
 await look('hifi-btn-mode-3d','plan');await drawn([on(R),on(R+half*.8),[1000,0,0]],[sharp],'Solid 3D shows a bend');await shot(page,'corner-solid');
 // The bar and the panel say what the model has. Delete leaves the pipes alone, and an elbow without dimensions is a bend as well.
 const count=()=>page.evaluate(()=>{const m=window.__viewerShell.getRouteEngine().getState().model;return m.routes[0].segments.length+' pipes, '+m.components.length+' parts';}),panel=page.locator('.designer-properties');
 await panel.getByRole('heading',{name:'CORNER WITHOUT ELBOW'}).waitFor();await panel.getByText('The views show a bend here. The model has no elbow yet.').waitFor();
 await page.keyboard.press('Delete');await until(()=>page.locator('#hifi-status-text').innerText(),v=>assert.equal(v,'There is no elbow here yet to delete. To remove a pipe, select the pipe.'),'the message');assert.equal(await count(),'3 pipes, 0 parts');
 const bar=page.getByRole('toolbar',{name:'Corner without elbow selected'}),status=()=>page.locator('#hifi-status-text').innerText(),undo=async()=>{await page.keyboard.press('Control+z');await until(count,v=>assert.equal(v,'3 pipes, 0 parts'),'undo');await drawn([on(R),on(R+half*.8)],[sharp],'the corner after undo');};
 await bar.getByText('The views show a bend here. The model has no elbow yet.').waitFor();assert.ok(await bar.getByRole('button',{name:'Place elbow',exact:true}).isVisible(),'Place elbow is in the bar itself, not behind its dots');
 await page.evaluate(()=>{const e=window.__viewerShell.getRouteEngine();return e.executeAsync({type:'AUTO_BEND',payload:{routeId:'L-9',nodeId:'N1',resolved:{}}});});await until(count,v=>assert.equal(v,'3 pipes, 1 parts'),'the elbow without dimensions');await drawn([on(R),on(R+half*.8)],[sharp],'an elbow without dimensions');await undo();
 // Place elbow takes the long radius elbow of the catalogue, and the picture stays the same. Its centre to end is 305 mm.
 await click(on(R));await until(chosen,v=>assert.equal(v,first),'the corner again');await bar.getByRole('button',{name:'Place elbow',exact:true}).click();
 const stocked=await page.evaluate(()=>fetch('data/catalogue/snapshot/fitting.json').then(r=>r.ok));
 if(stocked){
  await until(status,v=>assert.equal(v,'Placed a 90° elbow (LR, BW) for NPS 8 (DN 200), schedule 40'),'the message');assert.equal(await count(),'3 pipes, 1 parts');await drawn([on(R),on(R+half*.8)],[sharp],'an elbow from the catalogue');
  assert.deepEqual(await page.evaluate(()=>window.__viewerShell.getRouteEngine().getState().model.components.map(c=>[c.type,c.geometry.ep1.x,c.geometry.ep2.y])),[['ELBOW',2195,305]]);await undo();
 }else{await until(status,v=>assert.match(v,/^No elbow yet: the catalogue is not available/),'the message');assert.equal(await count(),'3 pipes, 0 parts');}
 // Files for review hold the bends, and lists and PCF still have a corner without an elbow.
 const leaves=await review(page),bends=leaves.filter(l=>l.solids[0].kind==='torus');assert.equal(leaves.length,5);
 assert.deepEqual(bends.map(l=>[Math.round(l.solids[0].bend*10)/10,Math.round(l.solids[0].angle*1800/Math.PI)/10,l.attributes.NOTE]),Array(2).fill([R,90,'Shown as a bend of 304.8 mm radius. The model has no elbow here yet.']));
 const glb=readGlb((await download(page,'hifi-btn-export-glb')).bytes).json,elbows=glb.nodes.filter(n=>/^Elbow/.test(n.name)&&n.mesh!==undefined).map(n=>glb.accessors[glb.meshes[n.mesh].primitives[0].attributes.POSITION]);
 assert.equal(elbows.length,2);assert.deepEqual([...elbows[0].min,...elbows[0].max].map(v=>Math.round(v*100)/100+0),[2.2,-.11,-.3,2.61,.11,.11],'the bend lies between its pipes');
 const pcf=(await download(page,'hifi-btn-export-pcf')).bytes.toString();assert.equal(pcf.split(/\r?\n/).filter(l=>l==='ELBOW').length,0);assert.equal(pcf.split(/\r?\n/).filter(l=>l==='PIPE').length,3);
 const dxf=entities((await download(page,'hifi-btn-export-dxf')).bytes);assert.deepEqual(dxf.map(x=>x.join(' ')),['LINE 0,0 2195.2,0','LINE 2500,304.8 2500,1695.2','LINE 2500,2000 2500,2000','ARC 2195.2,304.8 304.8','ARC 1695.2,304.8 304.8'],'the drawing has the bends as arcs');
 await page.keyboard.press('Escape');await until(chosen,v=>assert.equal(v,''),'nothing selected');await page.click('#hifi-tab-three-edit');await page.waitForFunction(()=>window.__threeEdit?.renderer?._compIndex.size>4);await page.locator('.three-edit-views').getByRole('button',{name:'Top',exact:true}).click();await drawn([on(R),on(R+half*.8)],[sharp],'3D Edit shows a bend','__threeEdit');await shot(page,'corner-3d-edit');
 // Place elbow works there as well. It goes by what is selected there, tells it there, and selects the new elbow.
 const picked=()=>page.evaluate(()=>window.__viewerShell.getSharedSelection().join());await click(on(R),'__threeEdit');await until(picked,v=>assert.equal(v,first.slice(6)),'a click on the bend in 3D Edit');await bar.getByRole('button',{name:'Place elbow',exact:true}).click();
 await until(()=>page.locator('.three-edit-operation-status').innerText(),v=>assert.match(v,stocked?/^Placed a 90° elbow/:/^No elbow yet: the catalogue is not available/),'the message in 3D Edit');await until(picked,v=>assert.equal(v,stocked?'route:L-9:auto-bend:N1':first.slice(6)),'the elbow in 3D Edit');assert.equal(await count(),'3 pipes, '+(stocked?1:0)+' parts');
 if(stocked)await page.locator('.edit-bar:visible').getByText('It is connected. Move the pipe it belongs to.').waitFor();
 await end(e,'a corner without an elbow is a bend in every view, in RVM and in GLB; the model and PCF keep the corner');
}
/** A branch from the middle of a pipe, with a run that has no point there. */
async function tees(){
 const run=(id,a,b)=>({id,spec:{pipeline:id,size:'NPS8',schedule:'40',odMm:OD,wallThicknessMm:8.18},nodes:[a,b].map(([x,y],i)=>({id:'N'+i,x,y,z:0})),segments:[{id:'S0',from:'N0',to:'N1',kind:'PIPE'}]});
 const e=await start(),{page}=e;await openProject(page,{name:'Tee.eng25d',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(createProject({model:{routes:[run('H',[0,0],[5000,0]),run('B',[2500,0],[2500,2000])],components:[],guides:[]},selection:{ids:[]}},'Tee')))},2);
 const {click,look,chosen,lets,drawn}=canvas(page),status=()=>page.locator('#hifi-status-text').innerText(),count=()=>page.evaluate(()=>{const {routes,components}=window.__viewerShell.getRouteEngine().getState().model;return routes.map(r=>r.segments.length).join('+')+' pipes, '+components.length+' parts';}),undo=async()=>{await page.keyboard.press('Control+z');await until(count,v=>assert.equal(v,'1+1 pipes, 0 parts'),'undo');};
 await look('hifi-btn-mode-3d','plan');const stocked=await page.evaluate(()=>fetch('data/catalogue/snapshot/fitting.json').then(r=>r.ok)),want=stocked?'Placed an equal tee (BW) for NPS 8 (DN 200), schedule 40':/^No tee yet: the catalogue is not available/,after=stocked?'2+1 pipes, 1 parts':'1+1 pipes, 0 parts';
 // The branch, the run, or nothing at all may be selected.
 for(const p of [[2500,1500,0],[500,0,0],null]){
  if(p){await click(p);await until(chosen,v=>assert.match(v,/^PIPE /),'a click on a pipe');}else if(await chosen())await lets();
  await page.click('#hifi-btn-convert-tee');await until(status,v=>stocked?assert.equal(v,want):assert.match(v,want),'the message');assert.equal(await count(),after);
  if(stocked){
   await until(chosen,v=>assert.match(v,/^TEE route:H:auto-tee:/),'the new tee is selected');await drawn([[2350,0,0],[2650,0,0],[2500,150,0]],[],'the tee');if(p?.[1])await shot(page,'tee-solid');
   assert.deepEqual(await page.evaluate(()=>window.__viewerShell.getRouteEngine().getState().model.components.map(c=>[c.geometry.ep1.x,c.geometry.ep2.x,c.geometry.bp.y])),[[2322,2678,178]]);
   if(!p)assert.deepEqual(entities((await download(page,'hifi-btn-export-dxf')).bytes).map(x=>x.join(' ')),['LINE 0,0 2322,0','LINE 2678,0 5000,0','LINE 2500,178 2500,2000','LINE 2322,0 2678,0','LINE 2500,0 2500,178']);
   await undo();
  }
 }
 // 3D Edit goes by its own selection and tells it there.
 if(await chosen())await lets();await page.click('#hifi-tab-three-edit');await page.waitForFunction(()=>window.__threeEdit?.renderer?._compIndex.size>1);await page.locator('.three-edit-views').getByRole('button',{name:'Top',exact:true}).click();
 await page.waitForTimeout(300);await click([2500,1500,0],'__threeEdit');await until(()=>page.evaluate(()=>window.__viewerShell.getSharedSelection().join()),v=>assert.match(v,/^route:B:/),'a click on the branch in 3D Edit');
 // There it is one of the commands that Find offers.
 await page.keyboard.press('Control+k');const find=page.getByRole('dialog').filter({has:page.getByRole('button',{name:/^auto tee/i})});await find.locator('input').fill('auto tee');await find.getByRole('button',{name:/^auto tee/i}).click();
 await until(()=>page.locator('.three-edit-operation-status').innerText(),v=>assert.match(v,stocked?/^Placed an equal tee/:want),'the message in 3D Edit');assert.equal(await count(),after);
 if(stocked)await until(()=>page.evaluate(()=>window.__viewerShell.getSharedSelection().join()),v=>assert.match(v,/^route:H:auto-tee:/),'the tee in 3D Edit');await shot(page,'tee-3d-edit');
 await end(e,'Auto tee joins a branch to the middle of a pipe with the tee of the catalogue, in 2.5D and in 3D Edit');
}
/** Each line of a drawing becomes a pipe of its own. Where two of them meet the model has no part at all. */
async function lines(){
 const e=await start(),{page}=e,line=(a,b)=>['0','LINE','8','PIPES','10',a[0],'20',a[1],'11',b[0],'21',b[1]].map(String),dxf=['0','SECTION','2','HEADER','9','$ACADVER','1','AC1015','9','$INSUNITS','70','4','0','ENDSEC','0','SECTION','2','ENTITIES',...line([0,0],[2500,0]),...line([2500,2000],[2500,0]),'0','ENDSEC','0','EOF'].join('\n');
 const input=await page.evaluate(()=>[...document.querySelectorAll('input[type=file]')].find(i=>/pcfx/.test(i.accept)).id);await page.setInputFiles('#'+input,{name:'pipes.dxf',mimeType:'application/dxf',buffer:Buffer.from(dxf)});await page.waitForFunction(()=>window.__cadCoordinator.session.document?.entities.length===2);
 await page.evaluate(()=>{const s=window.__cadCoordinator.session;s.selectionManager.set(s.document.entities.map(x=>x.id));});await page.locator('.edit-bar:visible').getByRole('button',{name:'To model',exact:true}).click();const form=page.locator('.edit-to-model');await form.waitFor();
 // Without the pipe table the page asks for the three values.
 if(await form.getByLabel('Nominal size',{exact:true}).count())await form.getByLabel('Nominal size',{exact:true}).selectOption('8');else for(const [name,value] of [['Nominal size (DN)','200'],['Outside diameter (mm)',String(OD)],['Wall (mm)','8.18']])await form.getByLabel(name).fill(value);
 const schedule=await form.getByLabel('Schedule',{exact:true}).count()?' SCH 40':'';await form.getByLabel('Line number (optional)').fill('CW-001');
 await form.getByLabel('Level of the drawing plane (mm)').fill('0');await form.getByRole('button',{name:'Create pipes'}).click();await form.getByText('2 pipes created').waitFor();await form.getByRole('button',{name:'Show in Smart 2D Model'}).click();
 const {drawn,click,look,chosen,lets}=canvas(page),lit=()=>page.evaluate(()=>{const {selected,entries}=window.__viewerShell.renderer._pipeBatches;return [...selected].map(id=>entries.get(id).comp.type).sort().join();});
 await look('hifi-btn-mode-draft2d','plan');await drawn([on(R+half),on(R-half),[1000,half,0]],[on(R+half*.5),sharp],'Draft 2D shows a bend');
 // Each pipe says what it is. The number is given to all selected lines at once, in the panel of one of them.
 const labels=()=>page.evaluate(()=>[...document.querySelectorAll('.line-label')].map(l=>l.innerText).sort().join(', ')),says=async(first,second=first)=>until(labels,v=>assert.equal(v,[first,second].map(l=>(l?l+' · ':'')+'NPS 8'+schedule).sort().join(', ')),'the labels');await says('CW-001');
 const number=async(value,hint)=>{const field=page.locator('.designer-properties').getByLabel('Line number',{exact:true});await until(()=>field.evaluate(i=>i.parentNode.innerText),v=>assert.ok(v.includes(hint),v),'the hint');await field.fill(value);await page.getByRole('button',{name:'Apply selected properties'}).click();},pick=n=>page.evaluate(n=>{const v=window.__viewerShell,ids=v.getRouteEngine().getRoutes().slice(0,n).flatMap(r=>r.segments.map(s=>'route:'+r.id+':seg:'+s.id));v.setSharedSelection(ids,ids[0]);},n);
 await pick(2);await number('CW-002','All 2 selected lines');await says('CW-002');await lets();await pick(1);await number('','The whole line');await says('','CW-002');await page.keyboard.press('Control+z');await says('CW-002');await shot(page,'lines-named');await lets();
 const text=(await download(page,'hifi-btn-export-dxf')).bytes.toString().split('\n'),texts=text.flatMap((v,k)=>v==='TEXT'&&text[k-1]==='0'?[text.slice(k,k+30)]:[]).map(t=>[t[t.findIndex((v,k)=>k%2===1&&v==='1')+1],t[t.findIndex((v,k)=>k%2===1&&v==='8')+1]].join(' on '));assert.deepEqual(texts,Array(2).fill('CW-002 NPS 8'+schedule+' on CW-002'));
 // A click on the bend means one of the two pipes, and both light up.
 await click(on(R));await until(chosen,v=>assert.match(v,/^PIPE [^,]+$/),'a click on the bend');assert.equal(await lit(),'ELBOW,PIPE');await shot(page,'lines-draft');await lets();assert.equal(await lit(),'');
 await look('hifi-btn-toggle-stick','plan');await drawn([on(R),[1000,0,0]],[[2500,0,0]],'the line diagram shows a bend');await look('hifi-btn-mode-3d','plan');await drawn([on(R),on(R+half*.8),[1000,0,0]],[sharp],'Solid 3D shows a bend');
 const leaves=await review(page),bend=leaves.find(l=>l.solids[0].kind==='torus');assert.equal(leaves.map(l=>l.solids[0].kind).sort().join(),'cylinder,cylinder,torus');assert.ok(Math.abs(bend.solids[0].bend-R)<.1);assert.match(bend.attributes.NOTE,/The model has no elbow here yet/);
 const glb=readGlb((await download(page,'hifi-btn-export-glb')).bytes).json;assert.equal(glb.nodes.filter(n=>/^Elbow/.test(n.name)&&n.mesh!==undefined).length,1);
 // The bend follows the pipes: gone when they no longer meet, back with undo.
 const bends=()=>page.evaluate(()=>window.__viewerShell.renderer._corners.extra().map(c=>[c.geometry.cp.x,c.geometry.cp.y].map(Math.round).join()).join(' '));assert.equal(await bends(),'2500,0');
 await page.evaluate(()=>{const e=window.__viewerShell.getRouteEngine(),r=e.getRoutes()[1];return e.executeAsync({type:'ROUTE_NODE_MOVE',payload:{routeId:r.id,nodeId:r.nodes.find(n=>Math.abs(n.y)<1).id,dx:0,dy:300,dz:0}});});await until(bends,v=>assert.equal(v,''),'the pipes no longer meet');await drawn([[2400,0,0],[2500,600,0]],[on(R-half*.8)],'the pipe ends at its own end again');
 await page.keyboard.press('Control+z');await until(bends,v=>assert.equal(v,'2500,0'),'undo');await drawn([on(R),on(R+half*.8)],[sharp],'the bend is back');
 await page.click('#hifi-tab-three-edit');await page.waitForFunction(()=>window.__threeEdit?.renderer?._compIndex.size>2);await page.locator('.three-edit-views').getByRole('button',{name:'Top',exact:true}).click();await drawn([on(R),on(R+half*.8)],[sharp],'3D Edit shows a bend','__threeEdit');
 await end(e,'two pipes from two lines of a drawing have a bend where they meet, in every view and file');
}
const only=process.argv.indexOf('--only');
try{for(const run of [tray,drawing,files,overlays,corners,tees,lines])if(only<0||process.argv[only+1]===run.name)await run();}finally{await browser.close();site.close();}
