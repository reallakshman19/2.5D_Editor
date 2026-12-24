/**
 * A room for GLB: a 2D plan becomes walls, a floor, doors and windows; furniture comes from GLB
 * files; the exported GLB is read back and compared for size and names. The same room survives
 * saving, opening and recovery.
 *   node tests/site/room-browser.mjs --site _site [--width 1100] [--only plan] [--shots folder]
 */
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {download,openBrowser,openEditor,option,readGlb,ready,serve} from './harness.mjs';
import {FURNITURE} from './furniture.mjs';
const site=await serve(option('--site','_site')),browser=await openBrowser(),done=text=>console.log('ok - '+text),i=process.argv.indexOf('--width'),width=i<0?1440:Number(process.argv[i+1]),shots=option('--shots');if(shots)mkdirSync(shots,{recursive:true});
const until=async(read,want,what)=>{for(let n=0;;n++){try{const v=await read();want(v);return v;}catch(e){if(n>=60)throw Error(what+': '+e.message);await new Promise(f=>setTimeout(f,100));}}};
const parts=page=>page.evaluate(()=>window.__viewerShell.getRouteEngine().getState().model.components),named=async(page,name)=>(await parts(page)).find(c=>c.attributes.NAME===name),status=page=>page.evaluate(()=>document.getElementById('hifi-status-text').textContent);
const typed=async(page,text)=>{const line=page.locator('#hifi-cad-cmdbar input').first();await line.fill(text);await line.press('Enter');},panel=page=>page.locator('.edit-to-model');
const count=(page,n)=>until(()=>parts(page),v=>assert.equal(v.length,n),'number of parts'),undo=page=>page.keyboard.press('Control+z');
const at=(page,p,three=false)=>page.evaluate(([p,three])=>{const r=three?window.__threeEdit.renderer:window.__viewerShell.renderer,c=r._renderer.domElement.getBoundingClientRect(),q=window.__cadCoordinator.hasDocument()?p:[p[0]/1000,p[2]/1000,-p[1]/1000],n=r.projectWorldToNdc(...q);return [c.left+(n.x+1)*c.width/2,c.top+(1-n.y)*c.height/2];},[p,three]);
const shot=async(page,name)=>{if(!shots)return;await page.waitForTimeout(500);await page.screenshot({path:`${shots}/${width}-${name}.png`});};
const general=async page=>{await page.click('#hifi-workspace-button');await page.click('[data-workspace="general-3d"]');await page.waitForFunction(()=>document.getElementById('hifi-shell').dataset.workspace==='general-3d');};
const start=async(options={})=>{const e=await openEditor(browser,site.url,{width,...(shots?{deviceScaleFactor:2}:{}),...options});e.page.setDefaultTimeout(8000);return e;};
const pick=async(page,p,three=false)=>{await page.keyboard.press('Escape');await page.mouse.click(...await at(page,p,three));await page.locator('.edit-bar:visible').waitFor();};
const glbFile=name=>({name:name+'.glb',mimeType:'model/gltf-binary',buffer:FURNITURE[name].bytes});
/* ---- the plan ---- */
const rect=(layer,x,y,w,h)=>['0','LWPOLYLINE','8',layer,'90','4','70','1',...[[x,y],[x+w,y],[x+w,y+h],[x,y+h]].flatMap(([a,b])=>['10',String(a),'20',String(b)])],line=(layer,a,b)=>['0','LINE','8',layer,'10',String(a[0]),'20',String(a[1]),'11',String(b[0]),'21',String(b[1])];
const PLAN=['0','SECTION','2','HEADER','9','$ACADVER','1','AC1015','9','$INSUNITS','70','4','0','ENDSEC','0','SECTION','2','ENTITIES',...rect('WALLS',0,0,6000,4500),...line('WINDOWS',[1000,4500],[2500,4500]),...line('WINDOWS',[3500,4500],[5000,4500]),...line('DOORS',[0,600],[0,1500]),...rect('RUG',900,1200,2600,1800),...rect('TABLE',4200,1500,900,1400),'0','ENDSEC','0','EOF'].join('\n');
const select=(page,layer)=>page.evaluate(layer=>{const s=window.__cadCoordinator.session;s.selectionManager.set?.(s.document.entities.filter(e=>[e.layer,e.layerId,e.layerName,e.props?.layer,e.attributes?.layer].includes(layer)).map(e=>e.id));return s.selectionManager.getIds().length;},layer);
async function convert(page,layer,tab,values,button,result){
 assert.ok(await select(page,layer));await page.locator('.edit-bar:visible').getByRole('button',{name:'To model',exact:true}).click();const form=panel(page);await form.waitFor();await form.getByRole('button',{name:tab,exact:true}).click();
 for(const [label,value] of Object.entries(values)){const f=form.getByLabel(label,{exact:true});if(await f.evaluate(e=>e.tagName)==='SELECT')await f.selectOption(value);else await f.fill(value);}
 await form.getByRole('button',{name:button,exact:true}).click();await form.getByText(result).waitFor();
}
/** The size of every named node of a GLB, in model millimetres: [east, north, up]. */
function sizes(glb){
 const {nodes,meshes,accessors,scenes}=glb.json,out=new Map(),paths=new Map(),I=[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1];
 const times=(a,b)=>Array.from({length:16},(_,i)=>{const c=i>>2,r=i&3;return [0,1,2,3].reduce((s,k)=>s+a[k*4+r]*b[c*4+k],0);}),matrix=n=>{if(n.matrix)return n.matrix;const [x,y,z,w]=n.rotation||[0,0,0,1],s=n.scale||[1,1,1],t=n.translation||[0,0,0];return [(1-2*(y*y+z*z))*s[0],2*(x*y+z*w)*s[0],2*(x*z-y*w)*s[0],0,2*(x*y-z*w)*s[1],(1-2*(x*x+z*z))*s[1],2*(y*z+x*w)*s[1],0,2*(x*z+y*w)*s[2],2*(y*z-x*w)*s[2],(1-2*(x*x+y*y))*s[2],0,...t,1];};
 (function visit(ids,m,path){return ids.flatMap(id=>{
  const n=nodes[id],w=times(m,matrix(n)),points=[];if(n.mesh!==undefined)for(const p of meshes[n.mesh].primitives){const {min,max}=accessors[p.attributes.POSITION];for(let i=0;i<8;i++){const q=[i&1?max[0]:min[0],i&2?max[1]:min[1],i&4?max[2]:min[2]];points.push([0,1,2].map(k=>w[k]*q[0]+w[k+4]*q[1]+w[k+8]*q[2]+w[k+12]));}}
  const own=n.name?[...path,n.name]:path;points.push(...visit(n.children||[],w,own));if(n.name&&points.length){const lo=[0,1,2].map(k=>Math.min(...points.map(p=>p[k]))),hi=[0,1,2].map(k=>Math.max(...points.map(p=>p[k])));out.set(n.name,{size:[hi[0]-lo[0],hi[2]-lo[2],hi[1]-lo[1]].map(v=>Math.round(v*1000)),from:[lo[0],-hi[2],lo[1]].map(v=>Math.round(v*1000)+0)});paths.set(n.name,own.join('/'));}return points;});
 })(scenes[glb.json.scene||0].nodes,I,[]);return {out,paths};
}
const vertices=glb=>glb.json.meshes.reduce((n,m)=>n+m.primitives.reduce((k,p)=>k+glb.json.accessors[p.attributes.POSITION].count,0),0);

async function plan(){
 const {page,context,errors,dialogs}=await start();await general(page);
 const input=await page.evaluate(()=>[...document.querySelectorAll('input[type=file]')].find(i=>/pcfx/.test(i.accept)).id);await page.setInputFiles('#'+input,{name:'room.dxf',mimeType:'application/dxf',buffer:Buffer.from(PLAN)});await page.waitForFunction(()=>window.__cadCoordinator.session.document?.entities.length===6);await page.click('#hifi-btn-fit-main');await page.waitForTimeout(300);
 await convert(page,'WALLS','Walls',{'Height (mm)':'2700','Thickness (mm)':'150'},'Create walls','4 walls created');await shot(page,'1-plan-to-walls');
 await convert(page,'WALLS','Slabs',{'Thickness (mm)':'200',Material:'Oak'},'Create slabs','1 slab created');
 await convert(page,'WINDOWS','Openings',{Make:'WINDOW'},'Create openings','2 openings made');await convert(page,'DOORS','Openings',{Make:'DOOR'},'Create openings','1 opening made');
 await convert(page,'RUG','Extrude',{'Height (mm)':'10',Material:'Carpet'},'Create parts','1 part created');await convert(page,'TABLE','Extrude',{'Height (mm)':'40','Level of the foot (mm)':'710',Material:'Walnut'},'Create parts','1 part created');
 // The same outline again is not doubled.
 await select(page,'WALLS');await page.locator('.edit-bar:visible').getByRole('button',{name:'To model',exact:true}).click();await panel(page).getByRole('button',{name:'Walls',exact:true}).click();await panel(page).getByRole('button',{name:'Create walls'}).click();await panel(page).getByText('4 already in the model').waitFor();
 assert.equal(await page.evaluate(()=>window.__cadCoordinator.session.document.entities.length),6);await page.click('#hifi-btn-piping');await count(page,7);done('a 2D plan becomes walls, a floor, two windows, a door, a rug and a table top');

 const label=async(old,name)=>{const c=await named(page,old);await page.evaluate(id=>window.__viewerShell.setSharedSelection([id],id),c.id);const f=page.locator('.shape-editor').getByLabel('Name',{exact:true});await until(()=>f.inputValue(),v=>assert.equal(v,old),'the properties of '+old);await f.fill(name);await f.press('Enter');await until(()=>named(page,name),c=>assert.ok(c),'the name '+name);};
 for(const [a,b] of [['Wall','South wall'],['Wall 2','East wall'],['Wall 3','North wall'],['Wall 4','West wall'],['Slab','Floor'],['Extrusion','Rug'],['Extrusion 2','Table top']])await label(a,b);
 await page.click('#hifi-btn-fit-main');await page.waitForTimeout(300);
 // Furniture: each file once, placed where it is clicked or typed.
 await page.click('#hifi-tool-object');const form=panel(page);await form.locator('input[type=file]').setInputFiles(['sofa','chair','plant'].map(glbFile));await form.getByRole('option',{name:/plant/}).waitFor();await form.getByLabel('Group').fill('Furniture');
 await form.getByRole('option',{name:/sofa/}).click();await form.getByLabel('Rotation (degrees)').fill('90');await typed(page,'600,2300');await count(page,8);await form.getByLabel('Rotation (degrees)').fill('0');
 await form.getByRole('option',{name:/plant/}).click();await page.mouse.move(...await at(page,[1500,3800,0]),{steps:3});await page.mouse.click(...await at(page,[1500,3800,0]));await count(page,9);const plant=await named(page,'plant');assert.ok(Math.hypot(plant.geometry.origin.x-1500,plant.geometry.origin.y-3800)<60,JSON.stringify(plant.geometry.origin));
 await form.getByRole('option',{name:/chair/}).click();await typed(page,'4400,1200');await count(page,10);await shot(page,'2-objects');await page.keyboard.press('Escape');await form.waitFor({state:'detached'});
 // One chair becomes four, in two columns and two rows.
 await pick(page,[4400,1200,0]);await page.locator('.edit-bar:visible').getByRole('button',{name:'Array selection'}).click();await form.getByLabel('Columns, to the east').fill('2');await form.getByLabel('Distance between columns (mm)').fill('500');await form.getByLabel('Rows, to the north').fill('2');await form.getByLabel('Distance between rows (mm)').fill('2000');await form.getByText('3 copies, shown in blue').waitFor();await shot(page,'3-array');await form.getByRole('button',{name:'Create copies'}).click();await count(page,13);
 assert.equal(await page.evaluate(()=>window.__viewerShell.getRouteEngine().getState().model.objectFiles.length),3);done('three files placed, one of them four times in an array');
 await page.keyboard.press('Escape');await page.evaluate(()=>document.querySelector('[data-view-preset="iso"],#hifi-btn-view-iso')?.click());

 const saved=await download(page,'hifi-btn-save'),glb=readGlb((await download(page,'hifi-btn-export-glb')).bytes),{out,paths}=sizes(glb);if(shots)writeFileSync(`${shots}/room.eng25d`,saved.bytes);
 const want={'South wall':[6150,150,2700],'North wall':[6150,150,2700],'West wall':[150,4650,2700],'East wall':[150,4650,2700],Floor:[6000,4500,200],Rug:[2600,1800,10],'Table top':[900,1400,40],sofa:[900,2100,800],plant:[500,500,1200],chair:[450,500,850],'chair 2':[450,500,850],'chair 3':[450,500,850],'chair 4':[450,500,850]};
 for(const [name,size] of Object.entries(want)){const got=out.get(name);assert.ok(got,'missing in the GLB: '+name+' of '+[...out.keys()]);got.size.forEach((v,k)=>assert.ok(Math.abs(v-size[k])<=1,name+' '+got.size+' instead of '+size));}
 assert.deepEqual(out.get('Floor').from,[0,0,-200]);assert.deepEqual(out.get('chair 4').from,[4675,2950,0]);assert.match(paths.get('South wall'),/Walls\/South wall$/);assert.match(paths.get('chair 3'),/Furniture\/chair 3$/);
 const materials=glb.json.materials.map(m=>m.name);for(const m of ['Plaster','Oak','Carpet','Walnut','Glass','Cloth','Wood','Leaf'])assert.ok(materials.includes(m),m+' in '+materials);// The files keep their own materials: three have wood and two have cloth.
 for(const m of new Set(materials))assert.equal(materials.filter(x=>x===m).length,{Wood:3,Cloth:2}[m]||1,m+' is stored once for each file');
 const north=glb.json.nodes.find(n=>n.name==='North wall');assert.ok(north);assert.ok(vertices(glb)<3000);
 // Four chairs, one set of triangles.
 const meshOf=name=>{const visit=n=>[n.mesh,...(n.children||[]).flatMap(k=>visit(glb.json.nodes[k]))].filter(v=>v!==undefined),geometry=glb.json.nodes.find(n=>n.name===name);return visit(geometry).flatMap(m=>glb.json.meshes[m].primitives.map(p=>p.attributes.POSITION));};assert.deepEqual(meshOf('chair 4'),meshOf('chair'));
 assert.deepEqual(errors,[]);assert.deepEqual(dialogs,[]);done('the exported GLB has every part with its name, group, material and size');

 // Saved, opened again and recovered: the same room, with its files.
 const before=await parts(page),reopen=await start(),again=reopen.page,project=await again.evaluate(()=>[...document.querySelectorAll('input[type=file]')].find(i=>/eng25d/.test(i.accept)).id);await again.setInputFiles('#'+project,{name:'room.eng25d',mimeType:'application/json',buffer:saved.bytes});await count(again,13);assert.deepEqual(await parts(again),before);
 const second=readGlb((await download(again,'hifi-btn-export-glb')).bytes);assert.deepEqual([...sizes(second).out],[...out]);
 await again.waitForFunction(()=>/Recovery saved/.test(document.getElementById('hifi-document').textContent));await again.waitForTimeout(500);await again.reload();await ready(again);await again.evaluate(()=>document.getElementById('hifi-btn-project-recover').click());await again.getByRole('button',{name:'Resume recovery'}).click();await count(again,13);assert.deepEqual(await parts(again),before);
 const third=readGlb((await download(again,'hifi-btn-export-glb')).bytes);assert.deepEqual([...sizes(third).out],[...out]);assert.deepEqual(reopen.errors,[]);done('saved, opened and recovered, the room and its GLB stay the same');
 await again.click('#hifi-tab-three-edit');await again.waitForTimeout(1200);await shot(again,'4-room-3d');await reopen.context.close();await context.close();
}
async function editing(){
 const {page,context,errors,dialogs}=await start();await page.click('#hifi-btn-piping');await general(page);await page.click('#hifi-tool-wall');for(const p of ['0,0','@5000,0','@0,4000','@-5000,0','@0,-4000'])await typed(page,p);await count(page,4);await until(()=>panel(page).innerText(),t=>assert.match(t,/4 walls made\. Click the start/),'the row ends where it began');
 await page.keyboard.press('Escape');await page.click('#hifi-btn-fit-main');await page.waitForTimeout(300);
 // A window by mouse; the same distance typed in the properties.
 await page.click('#hifi-tool-opening');await panel(page).getByLabel('Kind').selectOption('WINDOW');await page.mouse.move(...await at(page,[2500,0,0]),{steps:3});await until(()=>panel(page).innerText(),t=>assert.match(t,/from the start of the wall/),'the place is shown');await page.mouse.click(...await at(page,[2500,0,0]));await until(()=>named(page,'Wall'),w=>assert.equal(w.geometry.openings.length,1),'a window');
 await page.keyboard.press('Escape');await pick(page,[1000,0,0]);const props=page.locator('.shape-openings');await props.locator('summary').click();const along=props.getByLabel('From the start of the wall (mm)');await along.fill('1200');await along.press('Enter');await until(()=>named(page,'Wall'),w=>assert.equal(w.geometry.openings[0].alongMm,1200),'typed place');
 const wide=props.getByLabel('Width (mm)');await wide.fill('9000');await wide.press('Enter');await page.locator('.shape-problem').filter({hasText:/\S/}).waitFor();assert.equal((await named(page,'Wall')).geometry.openings[0].widthMm,1500);await shot(page,'5-wall-properties');
 // The wall moves and its neighbours follow; one undo brings all of them back.
 const old=await parts(page);await page.keyboard.press('Escape');await pick(page,[1000,0,0]);const a=await at(page,[4500,0,0]),b=await at(page,[4500,-1000,0]);await page.mouse.move(...a);await page.mouse.down();for(let k=1;k<=6;k++)await page.mouse.move(a[0]+(b[0]-a[0])*k/6,a[1]+(b[1]-a[1])*k/6);await page.mouse.up();
 const moved=await until(()=>parts(page),v=>assert.ok(v[0].geometry.origin.y<-900,'y '+v[0].geometry.origin.y),'the wall follows the pointer');assert.ok(Math.abs(moved[1].geometry.lengthMm-(4000-moved[0].geometry.origin.y))<1e-6);assert.equal(moved[0].geometry.openings.length,1);await undo(page);await until(()=>parts(page),v=>assert.deepEqual(v,old),'undo');
 // Height for all four at once, a material by swatch.
 await page.evaluate(()=>{const ids=window.__viewerShell.getRouteEngine().getState().model.components.map(c=>c.id);window.__viewerShell.setSharedSelection(ids,ids[0]);});const h=page.locator('.shape-editor').getByLabel('Height (mm)');await page.getByText('Changes apply to all 4 selected parts.').waitFor();await h.fill('3000');await h.press('Enter');await until(()=>parts(page),v=>assert.ok(v.every(c=>c.geometry.heightMm===3000)),'height of all');
 await page.click('#hifi-tool-material');await panel(page).getByRole('option',{name:'Brick'}).click();await until(()=>parts(page),v=>assert.ok(v.every(c=>c.attributes.MATERIAL==='Brick')),'material of all');await shot(page,'6-material');await page.keyboard.press('Escape');
 // An outline point by point, closed with Enter; a box by two clicks.
 await page.click('#hifi-tool-extrude');await panel(page).getByLabel('Draw').selectOption('POINTS');for(const p of ['1000,1000','@1000,0','@0,800'])await typed(page,p);const cmd=page.locator('#hifi-cad-cmdbar input').first();await cmd.fill('');await cmd.press('Enter');await count(page,5);assert.equal((await parts(page))[4].geometry.outline?.length??3,3);
 await panel(page).getByLabel('Draw').selectOption('BOX');await page.mouse.click(...await at(page,[1000,2200,0]));await page.mouse.move(...await at(page,[2000,3200,0]),{steps:3});await page.mouse.click(...await at(page,[2000,3200,0]));await count(page,6);await page.keyboard.press('Escape');
 // Scale from the bar's menu, by typing.
 await pick(page,[1500,2700,0]);await page.locator('.edit-bar:visible').getByRole('button',{name:'More'}).click();await page.getByRole('button',{name:'Scale',exact:true}).last().click();const box=page.locator('.edit-box');await box.getByLabel('Scale').fill('0.5');await box.press('Enter');await until(()=>parts(page),v=>assert.equal(v[5].geometry.heightMm,375),'half the size');
 // 3D Edit: the same wall, the same bar; delete and undo.
 await page.click('#hifi-tab-three-edit');await page.waitForTimeout(1000);await page.getByText('Walls (4)').click();await page.getByText(/^Wall 2 · 4000 mm/).click();const bar=page.locator('.edit-bar:visible');await bar.waitFor();await bar.getByRole('button',{name:'Move selection'}).click();await page.locator('.edit-box:visible').getByLabel('ΔX').fill('500');await page.keyboard.press('Enter');await until(()=>parts(page),v=>assert.equal(v[1].geometry.origin.x,5500),'moved in 3D');assert.equal((await parts(page))[0].geometry.lengthMm,5500);await shot(page,'7-three');
 await page.keyboard.press('Control+z');await until(()=>parts(page),v=>assert.equal(v[1].geometry.origin.x,5000),'undone in 3D');
 assert.deepEqual(errors,[]);assert.deepEqual(dialogs,[]);await context.close();done('walls, openings and outlines are drawn, changed, scaled, coloured and undone in 2.5D and 3D');
}
async function views(){
 const {page,context,errors}=await start();await page.click('#hifi-btn-piping');await general(page);await page.click('#hifi-tool-wall');for(const p of ['0,0','@5000,0','@0,4000','@-5000,0','@0,-4000'])await typed(page,p);await count(page,4);await page.keyboard.press('Escape');
 const press=q=>page.evaluate(q=>document.querySelector(q).click(),q);await press('#hifi-btn-mode-3d');
 for(const [view,x] of [['iso-sw',1000],['front',1000]]){
  await press(`[data-view="${view}"]`);await page.waitForTimeout(400);await page.click('#hifi-btn-fit-main');await page.waitForTimeout(300);await page.click('#hifi-tool-opening');await panel(page).getByLabel('Kind').selectOption('WINDOW');
  const p=await at(page,[x,0,1500]);await page.mouse.move(...p,{steps:3});await page.mouse.click(...p);const wall=await until(()=>named(page,'Wall'),w=>assert.equal(w.geometry.openings.length,1),'a window in view '+view);assert.ok(Math.abs(wall.geometry.openings.at(-1).alongMm+750-x)<=25,view+' '+wall.geometry.openings.at(-1).alongMm);await page.keyboard.press('Escape');
  await page.keyboard.press('Control+z');await until(()=>named(page,'Wall'),w=>assert.equal(w.geometry.openings?.length||0,0),'the window undone');
 }
 assert.deepEqual(errors,[]);await context.close();done('windows are placed where the wall is clicked, in a slanted and in a front view');
}
async function files(){
 const {page,context,errors}=await start();await page.click('#hifi-btn-piping');await general(page);await page.click('#hifi-tool-object');const form=panel(page),input=form.locator('input[type=file]');
 await input.setInputFiles({name:'broken.glb',mimeType:'model/gltf-binary',buffer:Buffer.from('not a model')});await form.getByRole('alert').filter({hasText:/broken\.glb: The file could not be read/}).waitFor();
 await input.setInputFiles({name:'chair.gltf',mimeType:'model/gltf+json',buffer:Buffer.from('{}')});await form.getByRole('alert').filter({hasText:/Choose a \.glb file/}).waitFor();
 await typed(page,'0,0');await form.getByRole('alert').filter({hasText:/Add a GLB file first/}).waitFor();await count(page,0);
 await input.setInputFiles(glbFile('chair'));await form.getByRole('option',{name:/chair/}).waitFor();await typed(page,'0,0');await typed(page,'1000,0');await count(page,2);await undo(page);await count(page,1);
 // A chair that was read before stays available, and a deleted one comes back with undo.
 await page.keyboard.press('Escape');await pick(page,[0,0,0]);await page.keyboard.press('Delete');await count(page,0);await undo(page);await count(page,1);const saved=JSON.parse((await download(page,'hifi-btn-save')).bytes);assert.equal(saved.model.objectFiles.length,1);
 assert.deepEqual(errors,[]);await context.close();done('unreadable files are refused with a reason; a file is stored once');
}
const only=process.argv.indexOf('--only');
try{for(const run of [plan,editing,views,files])if(only<0||process.argv[only+1]===run.name)await run();}finally{await browser.close();site.close();}
