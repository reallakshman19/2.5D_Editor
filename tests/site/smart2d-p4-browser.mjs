import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdir,mkdtemp,readFile,writeFile,open} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createProject,parseProject,serializeProject} from '../../core/engineering/project-format.js';
import {uxmlToCeg} from '../../formats/uxml/ceg-uxml-bridge.js';
import {interferenceModel,p4ReducerFixture} from '../smart2d-qualification-fixtures.mjs';
import {openBrowser,ready,qualificationSite,qualificationRequest,option} from './harness.mjs';

const count=Number(process.argv.find(arg=>arg.startsWith('--count='))?.split('=')[1]??100000);
const only=process.argv.find(arg=>arg.startsWith('--only='))?.split('=')[1];
const auditsOnly=process.argv.includes('--audits-only');
if(auditsOnly)assert.ok(option('--wt01')&&option('--sketch')&&!only,'Provide both audit models for --audits-only');
assert.ok(Number.isSafeInteger(count)&&count>=10000&&count%1000===0);
const output=option('--receipts')||await mkdtemp(path.join(tmpdir(),'smart2d-p4-'));
await mkdir(output,{recursive:true});
const site=await qualificationSite(option('--site','reports/site')),browser=await openBrowser({plain:true,deployed:site.deployed,downloadsPath:output});
const evidence={browser:browser.version(),site:site.url,subpath:new URL(site.url).pathname,cases:{}};
const bytesHash=data=>createHash('sha256').update(data).digest('hex');
const click=(page,id)=>page.evaluate(id=>document.getElementById(id).click(),id);
const revision=page=>page.evaluate(()=>window.__viewerShell.getRouteEngine().getModelRevision());
const wizard=page=>page.getByRole('dialog',{name:'Equipment 3D modeller'});
const editor=page=>page.getByRole('region',{name:'Associative dimension',exact:true});
const xyz=['x','y','z'];
const name='P4-WITNESS-VESSEL';
const story=page=>page.evaluate(()=>{
 const engine=window.__viewerShell.getRouteEngine(),{components,guides,routes}=engine.getState().model;
 const drawings=guides.filter(g=>g.association),derived=engine.getDerivedComponents().filter(c=>drawings.some(g=>g.id===c.id));
 return {components:components.filter(c=>['NOZZLE','EQUIPMENT-SHELL'].includes(c.type)||c.metadata?.vesselMount)
  .map(c=>({id:c.id,tag:c.label,geometry:c.geometry,mount:c.metadata?.vesselMount,hardware:c.metadata?.saddleHardware,ports:c.metadata?.portRefs})),
  dimensions:drawings.map(g=>({id:g.id,association:g.association,annotation:derived.find(c=>c.id===g.id)?.geometry.annotation})),
  pipeCount:routes.reduce((n,r)=>n+r.segments.filter(s=>!s.kind||s.kind==='PIPE').length,0)};
});
async function launch(){
 const context=await browser.newContext({viewport:{width:1440,height:900},acceptDownloads:true,serviceWorkers:site.deployed?'block':'allow'}),page=await context.newPage();
 const errors=[],traffic=[];
 await context.route('**/*',route=>qualificationRequest(site,traffic,route));
 page.on('pageerror',e=>errors.push(e.message));
 page.on('dialog',d=>d.accept());
 await page.addInitScript(()=>{
  const create=URL.createObjectURL,click=HTMLAnchorElement.prototype.click;
  URL.createObjectURL=function(blob){const url=create.call(this,blob);window.p4Capture?.blobs.set(url,blob);return url;};
  HTMLAnchorElement.prototype.click=function(){
   const state=window.p4Capture;
   if(state&&this.download&&state.blobs.has(this.href))state.file={name:this.download,blob:state.blobs.get(this.href)};
   return click.call(this);
  };
 });
 page.setDefaultTimeout(25000);
 await page.goto(site.url);await ready(page);
 return {context,page,errors,traffic};
}
async function load(page,file,length){
 const prior=await revision(page);
 await page.setInputFiles('#hifi-input-project',file);
 await page.waitForFunction(({prior,length})=>{
  const dialog=document.querySelector('dialog.unsaved-work-dialog[open]');
  if(dialog){dialog.querySelector('[data-answer=discard]').click();return false;}
  const engine=window.__viewerShell.getRouteEngine();
  return engine.getModelRevision()>prior&&engine.getRoutes().length===length;
 },{prior,length},{timeout:120000});
}
async function downloadBuffer(page,id,folder){
 await page.evaluate(()=>{window.p4Capture={blobs:new Map(),file:null};});
 const event=page.waitForEvent('download',{timeout:15000}).catch(error=>({error:error.message}));
 await click(page,id);
 await page.waitForFunction(()=>window.p4Capture.file?.blob instanceof Blob,null,{timeout:180000});
 const data=await page.evaluate(()=>({name:window.p4Capture.file.name,size:window.p4Capture.file.blob.size}));
 const target=path.join(folder,data.name),file=await open(target,'w'),hash=createHash('sha256'),block=2*1024*1024;
 try{
  for(let offset=0;offset<data.size;offset+=block){
   const base=await page.evaluate(async ({offset,block})=>{
    const bytes=new Uint8Array(await window.p4Capture.file.blob.slice(offset,offset+block).arrayBuffer()),parts=[];
    for(let i=0;i<bytes.length;i+=32768)parts.push(String.fromCharCode(...bytes.subarray(i,i+32768)));
    return btoa(parts.join(''));
   },{offset,block});
   const bytes=Buffer.from(base,'base64');hash.update(bytes);await file.writeFile(bytes);
  }
 }finally{await file.close();await page.evaluate(()=>{window.p4Capture=null;});}
 const download=await event,error=download.error??await download.failure();
 return {...data,file:target,sha256:hash.digest('hex'),delivery:error?'captured emitted Blob':'browser download',diskError:error||null};
}
async function select(page,id){await page.evaluate(id=>window.__viewerShell.setSharedSelection(id?[id]:[],id),id);}
async function chooseEquipment(page,id){
 if(await wizard(page).count()===0){await select(page,id);await click(page,'hifi-btn-equipment-3d');}
 const w=wizard(page);await w.waitFor();
 await w.getByRole('combobox',{name:'Equipment in model'}).selectOption(id);
 await w.getByRole('button',{name:'Edit equipment',exact:true}).click();
 return w;
}
async function fill(w,key,v,type='spinbutton'){await w.getByRole(type,{name:key,exact:true}).fill(String(v));}
async function apply(w,page,label){
 await w.getByRole('button',{name:'Preview '+label,exact:true}).click();
 const action=w.getByRole('button',{name:'Apply '+label,exact:true}),before=await revision(page);
 await action.click({timeout:30000});
 await page.waitForFunction(r=>window.__viewerShell.getRouteEngine().getModelRevision()===r+1,before);
}
async function expand(w,title){
 const summary=w.locator('summary').filter({hasText:new RegExp('^'+title+'$')});
 await summary.evaluate(node=>{node.parentElement.open=true;});
}
async function createEquipment(page,sourceShell){
 let shell=sourceShell;
 if(!shell){
  await click(page,'hifi-btn-equipment-3d');const w=wizard(page);
  await w.getByRole('button',{name:'Create shell',exact:true}).click();
  await fill(w,'Shell equipment ID',name,'textbox');
  const start={x:-12000,y:-8500,z:1200},end={...start,x:start.x+2000};
  for(const axis of xyz){
   await fill(w,'Shell start '+axis.toUpperCase()+' (mm)',start[axis]);
   await fill(w,'Shell end '+axis.toUpperCase()+' (mm)',end[axis]);
  }
  await fill(w,'Shell actual OD (mm)',1000);await fill(w,'Shell actual wall (mm, optional)',12);
  await w.getByRole('button',{name:'Create equipment shell',exact:true}).click();
  await page.waitForFunction(tag=>window.__viewerShell.getRouteEngine().getState().model.components.some(c=>c.label===tag),name);
  shell=(await story(page)).components.find(c=>c.tag===name).id;
 }
 const w=await chooseEquipment(page,shell);
 await expand(w,'Vessel head profiles');
 if(!sourceShell){await w.getByRole('combobox',{name:'Start head profile'}).selectOption('FLAT');await fill(w,'Start head wall (mm)',16);}
 await w.getByRole('combobox',{name:'End head profile'}).selectOption('ELLIPSOIDAL');
 await fill(w,'End head depth (mm)',250);await fill(w,'End head wall (mm)',12);
 await apply(w,page,'vessel heads');
 await chooseEquipment(page,shell);await expand(w,'Mount axial nozzle');
 await w.getByRole('combobox',{name:'Nozzle head datum'}).selectOption('END');
 await fill(w,'Mounted nozzle tag','P4-AXIAL','textbox');await fill(w,'Axial projection beyond crown (mm)',150);
 await fill(w,'Axial nozzle outside diameter (mm)',114.3);await fill(w,'Axial nozzle wall (mm)',6.02);
 await apply(w,page,'axial nozzle');
 await chooseEquipment(page,shell);await expand(w,'Mount vessel saddle');
 await fill(w,'Saddle tag','P4-SADDLE','textbox');await fill(w,'Saddle station from start tangent (mm)',1100);
 await fill(w,'Saddle azimuth (deg)',sourceShell?90:-90);await fill(w,'Saddle hardware width (mm)',220);
 await fill(w,'Saddle plate thickness (mm)',18);await fill(w,'Saddle wrap (deg)',100);
 await fill(w,'Saddle hardware source','P4 qualification hardware drawing','textbox');
 await apply(w,page,'vessel saddle');
 await w.getByRole('button',{name:'Close',exact:true}).click();
 return shell;
}
async function addMatingPipe(page,nozzle){
 return page.evaluate(async n=>{
  const e=window.__viewerShell.getRouteEngine(),r=e.getState().model.components.find(c=>c.id===n),a=r.geometry.ep2,b=r.geometry.ep1;
  const keys=['x','y','z'],l=Math.hypot(...keys.map(k=>a[k]-b[k]));
  const far=Object.fromEntries(keys.map(k=>[k,a[k]+1600*(a[k]-b[k])/l])),routeId='p4-mate';
  await e.executeAsync({type:'ROUTE_POLYLINE_CREATE',payload:{routeId,points:[a,far],spec:{
   pipeline:'P4-MATE',size:'100',odMm:114.3,wallThicknessMm:6.02,schedule:'40',endType:'BW'}},meta:{source:'p4-browser-fixture'}});
  const pipe=e.getRoutes().find(row=>row.id===routeId);
  const result=await e.executeNetwork({type:'routeToPort',a:{routeId,nodeId:pipe.nodes[0].id},nozzleId:n,tolerance:1});
  if(!result.applied)throw Error(result.warnings.join(' · ')||'Nozzle face binding did not apply');
  const pickPoint=Object.fromEntries(keys.map(k=>[k,a[k]+0.93*(far[k]-a[k])]));
  return {routeId,near:pipe.nodes[0].id,far:pipe.nodes[1].id,segmentId:pipe.segments[0].id,pickPoint};
 },nozzle.id);
}
async function pointAt(page,point){
 return page.evaluate(p=>{
  const r=window.__viewerShell.renderer,T=r.getThree(),world=new T.Vector3(p.x/1000,p.z/1000,-p.y/1000);
  r.setView('plan');const radius=new T.Vector3(2,1.5,2);
  r.fitBox(new T.Box3(world.clone().sub(radius),world.clone().add(radius)),0.12,{preserveOrientation:true});
  r.renderNow();r._camera.updateMatrixWorld(true);
  const rect=r._renderer.domElement.getBoundingClientRect(),v=world.clone().project(r._camera);
  return {x:rect.left+(1+v.x)*rect.width/2,y:rect.top+(1-v.y)*rect.height/2};
 },point);
}
async function datum(page,index,label){
 const ref=editor(page).getByRole('combobox',{name:'Datum for reference '+index}),item=ref.locator('option').filter({hasText:label}).first();
 await ref.selectOption(await item.getAttribute('value'));
 await editor(page).getByRole('button',{name:'Set reference '+index,exact:true}).click();
}
async function dimensions(page,nozzle,saddle,mate){
 await click(page,'hifi-btn-piping');
 await select(page,nozzle.id);
 await click(page,'hifi-tool-dim-linear');
 let tool=editor(page);await tool.waitFor();
 await tool.getByRole('button',{name:'Use selected part for A',exact:true}).click();
 await datum(page,'A','Nozzle weld face');
 await tool.getByRole('button',{name:'Pick reference B in canvas',exact:true}).click();
 const p=await pointAt(page,mate.pickPoint);await page.mouse.click(p.x,p.y);
 await datum(page,'B',mate.far);
 await tool.getByRole('button',{name:'Preview associative dimension',exact:true}).click();
 await tool.getByText(/1600 mm.*ready to apply/).waitFor();
 await tool.getByRole('button',{name:'Apply associative dimension',exact:true}).click();
 await tool.waitFor({state:'detached'});
 await select(page,saddle.id);await click(page,'hifi-tool-dim-linear');
 tool=editor(page);await tool.getByRole('combobox',{name:'Dimension measurement'}).selectOption('ELEVATION');
 await tool.getByRole('button',{name:'Use project origin for A',exact:true}).click();
 await tool.getByRole('button',{name:'Use selected part for B',exact:true}).click();
 await datum(page,'B','Saddle contact station');
 await tool.getByRole('button',{name:'Preview associative dimension',exact:true}).click();
 await tool.getByText(/ΔEL .*ready to apply/).waitFor();
 await tool.getByRole('button',{name:'Apply associative dimension',exact:true}).click();
 await tool.waitFor({state:'detached'});
 return (await story(page)).dimensions;
}
async function moveHead(page,shell){
 const w=await chooseEquipment(page,shell);await expand(w,'Vessel head profiles');
 await fill(w,'End head depth (mm)',350);
 await apply(w,page,'vessel heads');
 await chooseEquipment(page,shell);await expand(w,'Vessel head profiles');
 const prior=await revision(page);
 await fill(w,'End head depth (mm)',2600);await w.getByRole('button',{name:'Preview vessel heads',exact:true}).click();
 await w.getByText(/would offset, reverse or consume/).waitFor();
 assert.equal(await w.getByRole('button',{name:'Apply vessel heads',exact:true}).isDisabled(),true);
 assert.equal(await revision(page),prior);
 await w.getByRole('button',{name:'Close',exact:true}).click();
 const edited=(await story(page)).dimensions;
 assert.equal(edited.find(d=>d.association.mode==='LINEAR').annotation.value,1500);
 return edited;
}
async function splitAndHistory(page,mate){
 return page.evaluate(async mate=>{
  const e=window.__viewerShell.getRouteEngine(),r=e.getRoutes().find(r=>r.id===mate.routeId),a=r.nodes.find(n=>n.id===mate.near),b=r.nodes.find(n=>n.id===mate.far);
  const point=Object.fromEntries(['x','y','z'].map(k=>[k,(a[k]+b[k])/2]));
  await e.executeAsync({type:'ROUTE_SPLIT_SEGMENT',payload:{routeId:r.id,segmentId:mate.segmentId,point},meta:{source:'p4-browser-fixture'}});
  const parts=()=>e.getRoutes().find(r=>r.id===mate.routeId).segments.length;
  const split=parts();await e.undoAsync();const undone=parts();await e.redoAsync();
  return [split,undone,parts()];
 },mate);
}
async function inspectClearance(page,expected,shortLeg){
 await click(page,'hifi-btn-engineering-diagnostics');const dialog=page.locator('dialog.engineering-dialog--diagnostics[open]');
 await dialog.locator('[data-phase=complete]').waitFor({timeout:120000});
 await dialog.getByText('PIPE_OVERLAP: '+expected,{exact:true}).waitFor();
 const coverage=await dialog.getByRole('progressbar',{name:'Pipe coverage'}).evaluate(node=>node.value);
 if(shortLeg)await dialog.getByText(/UNRESOLVED_ATTACHMENT: 1/).first().waitFor();
 let plantedPair=null;
 if(expected===1){
  const finding=dialog.getByRole('row').filter({hasText:'POSITIVE_PARALLEL_ENVELOPE_OVERLAP'});
  await finding.waitFor();
  assert.match(await finding.innerText(),/witness-200.*witness-240/s);
  await finding.getByRole('button',{name:'Zoom to pair',exact:true}).click();
  plantedPair=(await page.evaluate(()=>window.__viewerShell.getSharedSelection())).sort();
  assert.deepEqual(plantedPair,['route:witness-200:seg:s','route:witness-240:seg:s']);
 }
 if(await dialog.count())await dialog.getByRole('button',{name:'Close',exact:true}).click();
 return {coverage,overlaps:expected,plantedPair};
}

async function exportDxf(page,folder){
 await page.getByText('Runtime settings',{exact:true}).evaluate(button=>button.click());
 const settings=page.locator('dialog[open]').filter({hasText:'Engineering runtime settings'});
 await settings.getByRole('spinbutton',{name:/DXF export authored pipe wall meshes/}).fill('1');
 await settings.getByRole('spinbutton',{name:/DXF export authored fitting and support meshes/}).fill('1');
 await settings.getByRole('button',{name:'Apply',exact:true}).click();
 await settings.getByRole('button',{name:'Close',exact:true}).click();
 const file=await downloadBuffer(page,'hifi-btn-export-dxf',folder);
 const text=await readFile(file.file,'utf8'),meshes=(text.match(/^MESH\r?$/gm)||[]).length;
 assert.ok(meshes>=3);
 assert.match(text,/^1500 mm\r?$/m);
 return {...file,meshes,activeDimension:'1500 mm'};
}

async function fittingDimension(page,fitting,expected){
 await select(page,fitting);await click(page,'hifi-tool-dim-linear');
 const tool=editor(page);
 for(const [letter,role] of [['A','runIn'],['B','runOut']]){
  await tool.getByRole('button',{name:'Use selected part for '+letter,exact:true}).click();
  await datum(page,letter,'REDUCER '+role);
 }
 await tool.getByRole('button',{name:'Preview associative dimension',exact:true}).click();
 await tool.getByText(new RegExp('^'+expected+' mm.*ready to apply')).waitFor();
 await tool.getByRole('button',{name:'Apply associative dimension',exact:true}).click();
 await tool.waitFor({state:'detached'});
}

async function runReducer(){
 const folder=path.join(output,'Reducer');await mkdir(folder,{recursive:true});
 const {model,id,refs,replacement}=p4ReducerFixture(),file=path.join(folder,'Reducer witness.solidplan');
 await writeFile(file,serializeProject(createProject({model,selection:{ids:[]}},'Reducer witness')));
 const {page,context,errors,traffic}=await launch();
 try{
  await load(page,file,1);await click(page,'hifi-btn-piping');
  const part=await page.evaluate(owner=>window.__viewerShell.getRouteEngine().getDerivedComponents().find(c=>c.attributes.ENGINEERING_ATTACHMENT_ID===owner).id,id);
  await fittingDimension(page,part,200);
  const initial=(await story(page)).dimensions[0];
  assert.deepEqual(initial.association.refs,refs);
  const history=await page.evaluate(async command=>{
   const engine=window.__viewerShell.getRouteEngine(),measure=()=>engine.getDerivedComponents().find(c=>c.geometry.annotation?.kind==='DIM_ASSOCIATIVE').geometry.annotation.value;
   const {warnings}=await engine.previewNetwork(command),before=measure();
   if(warnings.length)throw new Error(warnings.join(' · '));
   const result=await engine.executeNetwork(command);
   if(!result.applied)throw new Error('The reducer replacement did not apply');
   const replaced=measure();await engine.undoAsync();const undone=measure();await engine.redoAsync();
   return [before,replaced,undone,measure()];
  },replacement);
  assert.deepEqual(history,[200,250,200,250]);
  await fittingDimension(page,part,250);
  const drawings=(await story(page)).dimensions;
  assert.deepEqual(drawings.map(d=>d.association.refs),[refs,refs]);
  const ids=drawings.map(g=>g.id);
  await select(page,null);await pointAt(page,{x:1100,y:200,z:0});
  const mounted=()=>page.evaluate(ids=>{
   const r=window.__viewerShell.renderer;r.renderNow();
   return ids.filter(id=>[...r._componentRoots.roots.get(id)].some(node=>node.userData.dimensionStatus&&node.parent===r._labelGroup));
  },ids);
  const visible=await mounted();assert.equal(visible.length,1);
  const pinned=ids.find(key=>key!==visible[0]);await select(page,pinned);
  assert.deepEqual(await mounted(),[pinned]);
  await page.getByRole('button',{name:'Edit dimension references',exact:true}).first().click();
  await editor(page).getByRole('spinbutton',{name:'Dimension offset (mm)',exact:true}).fill('650');
  await editor(page).getByRole('button',{name:'Preview associative dimension',exact:true}).click();
  await editor(page).getByText(/^250 mm.*ready to apply/).waitFor();
  await editor(page).getByRole('button',{name:'Apply associative dimension',exact:true}).click();
  await editor(page).waitFor({state:'detached'});
  await select(page,null);assert.deepEqual(await mounted(),ids);
  const final=(await story(page)).dimensions;
  assert.equal(final.find(g=>g.id===pinned).association.offsetMm,650);
  assert.deepEqual(errors,[]);assert.deepEqual(traffic,[]);
  evidence.cases.Reducer={history,refs,hiddenOnCollision:pinned,selectedLabelPinned:true,manualOffsetMm:650,visibleAfterOffset:2};
  await writeFile(path.join(output,'smart2d-p4-browser-receipt.json'),JSON.stringify(evidence,null,2));
  console.log('ok - Reducer · 200 → 250 mm · stable port roles, collision layout and manual offset');
 }catch(error){
  await page.screenshot({path:path.join(folder,'failure.png')}).catch(()=>{});
  console.error('Reducer',await page.locator('body').innerText().then(text=>text.slice(-2400)).catch(()=>''),errors);
  throw error;
 }finally{await context.close();}
}

async function run(testCase){
 const {page,context,errors,traffic}=await launch(),folder=path.join(output,testCase.key);
 await mkdir(folder,{recursive:true});
 try{
  const inputHash=bytesHash(await readFile(testCase.file));
  await load(page,testCase.file,testCase.routes);
  const initial=await story(page);
  const sourceShell=initial.components.find(c=>c.tag==='V-101')?.id;
  const shell=await createEquipment(page,sourceShell);
  const placed=await story(page),nozzle=placed.components.find(c=>c.tag==='P4-AXIAL'),saddle=placed.components.find(c=>c.tag==='P4-SADDLE');
  assert.equal(nozzle.mount.vesselId,shell);assert.equal(saddle.mount.stationMm,1100);
  const mate=await addMatingPipe(page,nozzle);
  const authored=await dimensions(page,nozzle,saddle,mate);
  assert.equal(authored.find(d=>d.association.mode==='ELEVATION').annotation.value,saddle.geometry.origin.z);
  const changed=await moveHead(page,shell);
  assert.equal(changed.find(d=>d.association.mode==='LINEAR').annotation.value,authored.find(d=>d.association.mode==='LINEAR').annotation.value-100);
  assert.deepEqual(await splitAndHistory(page,mate),[2,1,2]);
  const final=await story(page);
  assert.deepEqual(final.dimensions,changed);
  if(sourceShell)for(const c of initial.components.filter(item=>item.tag!=='V-101'))assert.deepEqual(final.components.find(item=>item.id===c.id).geometry,c.geometry);
  const clearance=await inspectClearance(page,testCase.overlaps,Boolean(sourceShell));
  assert.equal(clearance.coverage,final.pipeCount);
  await click(page,'hifi-btn-review-export');
  const review=page.getByRole('dialog',{name:'Pre-export review'});
  await review.getByText(/heads · 1 head nozzles · 1 vessel saddles · 2 associative dimensions · 0 unresolved references/).waitFor({timeout:120000});
  await review.getByText(/Use the native project to retain live head, saddle and dimension references/).waitFor();
  await review.getByRole('button',{name:'Close',exact:true}).click();
  let exchange=null,dxf=null;
  if(!testCase.scale){
   exchange=await downloadBuffer(page,'hifi-btn-export-uxml',folder);
   const graph=uxmlToCeg(await readFile(exchange.file,'utf8'),{deferGeometry:true}).ceg;
   assert.equal(graph.components[shell].derived.engineeringGeometry.vesselHeads.END.depthMm,350);
   assert.equal(graph.components[changed[0].id].derived.guideAnnotation.value,1500);
   assert.ok(graph.components[nozzle.id].attributes['ENGINEERING-VESSEL-REFERENCE-SNAPSHOT']);
   dxf=await exportDxf(page,folder);
  }
  const saved=await downloadBuffer(page,'hifi-btn-project-save',folder);
  const parsed=parseProject(await readFile(saved.file,'utf8')).project;
  assert.equal(parsed.model.components.find(c=>c.id===saddle.id).metadata.saddleHardware.sourceRef,'P4 qualification hardware drawing');
  await load(page,saved.file,testCase.routes+1);
  assert.deepEqual(await story(page),final);
  assert.equal(inputHash,bytesHash(await readFile(testCase.file)));
  assert.deepEqual(errors,[]);assert.deepEqual(traffic,[]);
  evidence.cases[testCase.key]={inputHash,sourcePipeCount:initial.pipeCount,sourceShell,shell,final,clearance,saved,exchange,dxf,reopened:true};
  await writeFile(path.join(output,'smart2d-p4-browser-receipt.json'),JSON.stringify(evidence,null,2));
  console.log('ok - '+testCase.key+' · '+final.pipeCount+' spans · heads, mounted nozzle and saddle, two dimensions, split undo and native reopen');
 }catch(error){
  await page.screenshot({path:path.join(folder,'failure.png')}).catch(()=>{});
  console.error(testCase.key,await page.locator('body').innerText().then(text=>text.slice(-4200)).catch(()=>''),errors);
  throw error;
 }finally{await context.close();}
}
try{
 if(!auditsOnly&&(!only||only==='Reducer'))await runReducer();
 for(const item of [{key:'WT01',file:option('--wt01'),routes:3,overlaps:0},{key:'Sketch',file:option('--sketch'),routes:7,overlaps:3}]){
  if(item.file&&(!only||only===item.key))await run(item);
 }
 if(!auditsOnly&&(!only||only==='Scale')){
  const model=interferenceModel(count,true),file=path.join(output,'P4 clearance '+count+'.solidplan');
  await writeFile(file,serializeProject(createProject({model,selection:{ids:[]}},'P4 clearance '+count)));
  await run({key:'Scale',file,routes:model.routes.length,overlaps:1,scale:true});
 }
}finally{await browser.close();site.close();}
