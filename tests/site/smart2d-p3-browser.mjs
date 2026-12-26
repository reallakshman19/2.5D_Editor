import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {mkdir,mkdtemp,open,readFile,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createInterface} from 'node:readline';
import {openBrowser,option,qualificationRequest,qualificationSite,ready} from './harness.mjs';
import {createProject,parseProject,serializeProject} from '../../core/engineering/project-format.js';
import {uxmlToCeg} from '../../formats/uxml/ceg-uxml-bridge.js';
import {auditBranches,interferenceModel,testQualification} from '../smart2d-qualification-fixtures.mjs';
import {indexedFixture} from '../smart2d-indexed-fixture.mjs';

const count=Number(process.argv.find(arg=>arg.startsWith('--count='))?.split('=')[1]??100000);
const only=process.argv.find(arg=>arg.startsWith('--only='))?.split('=')[1]||'';
const bareSpan=process.argv.includes('--bare-span');
const recoverTee=process.argv.includes('--recover-tee');
assert.ok(Number.isSafeInteger(count)&&count>=10000&&count%1000===0);
const output=option('--receipts')||await mkdtemp(path.join(tmpdir(),'smart2d-p3-'));
await mkdir(output,{recursive:true});
const site=await qualificationSite(option('--site','reports/site'));
const browser=await openBrowser({plain:true,deployed:site.deployed,downloadsPath:output});
const receipt={site:site.url,deployed:site.deployed??false,browser:browser.version(),staticBase:new URL(site.url).pathname,results:{}};
const sha=data=>createHash('sha256').update(data).digest('hex');
const teePanel=page=>page.getByRole('toolbar',{name:'Insert automatic tee'});
const branchPanel=page=>page.getByRole('toolbar',{name:'Connect branch'});
const reviewPanel=page=>page.getByRole('dialog',{name:'Pre-export review'});
const diagnosis=page=>page.locator('dialog.engineering-dialog--diagnostics[open]');
const clickId=(page,id)=>page.evaluate(id=>document.getElementById(id).click(),id);
const phase=(page,name)=>diagnosis(page).locator('[data-phase='+name+']').waitFor({timeout:120000});
const revision=page=>page.evaluate(()=>window.__viewerShell.getRouteEngine().getModelRevision());
const current=page=>page.evaluate(()=>{
 const {routes,connections,specifications}=window.__viewerShell.getRouteEngine().getState().model;
 return {routes:routes.length,spans:routes.reduce((n,r)=>n+r.segments.filter(s=>!s.kind||s.kind==='PIPE').length,0),
  connections:connections?.length||0,classes:(specifications||[]).map(r=>({id:r.id,revision:r.revision})),
  tees:routes.flatMap(r=>(r.engineering||[]).filter(e=>e.payload?.productionTee).map(e=>({id:e.id,routeId:r.id,ports:e.ports,
   row:e.payload.catalogueRecordId,sourceSpans:e.payload.productionTee.sourceSpans})))};
});

async function editor(){
 const context=await browser.newContext({viewport:{width:1440,height:900},acceptDownloads:true,serviceWorkers:site.deployed?'block':'allow'});
 const page=await context.newPage(),errors=[],outside=[];
 await context.route('**/*',route=>qualificationRequest(site,outside,route));
 page.on('pageerror',error=>errors.push(error.message));
 page.on('dialog',dialog=>dialog.accept());
 await page.addInitScript(()=>{
  const create=URL.createObjectURL,click=HTMLAnchorElement.prototype.click;
  URL.createObjectURL=function(blob){
   const url=create.call(this,blob);
   if(window.captureP3)window.captureP3.urls.set(url,blob);
   return url;
  };
  HTMLAnchorElement.prototype.click=function(){
   const capture=window.captureP3;
   if(capture&&this.download&&capture.urls.has(this.href))capture.file={blob:capture.urls.get(this.href),name:this.download};
   return click.call(this);
  };
 });
 page.setDefaultTimeout(45000);
 await page.goto(site.url);await ready(page);
 return {page,context,errors,outside};
}
async function openFile(page,file,routes){
 const prior=await revision(page);
 await page.setInputFiles('#hifi-input-project',file);
 await page.waitForFunction(({prior,routes})=>{
  const prompt=document.querySelector('dialog.unsaved-work-dialog[open]');
  if(prompt){prompt.querySelector('[data-answer=discard]').click();return false;}
  const engine=window.__viewerShell.getRouteEngine();
  return engine.getModelRevision()>prior&&engine.getRoutes().length===routes;
 },{prior,routes},{timeout:120000});
}
async function recoverAppliedTee(page,expected,teeId){
 await page.locator('#hifi-project-state').filter({hasText:/Recovery (?:copy )?saved r\d+/}).waitFor({state:'attached',timeout:120000});
 await page.reload();await ready(page);
 await clickId(page,'hifi-btn-project-recover');
 const dialog=page.locator('dialog').filter({hasText:'Recover authored piping project'});
 await dialog.getByRole('button',{name:'Restore copy',exact:true}).click();
 await page.waitForFunction(id=>window.__viewerShell.getRouteEngine().getRoutes()
  .some(route=>route.engineering?.some(record=>record.id===id)),teeId,{timeout:120000});
 assert.deepEqual(await current(page),expected);
 return true;
}
async function moveCamera(page,p,mid=p){
 return page.evaluate(({p,mid})=>{
  const r=window.__viewerShell.renderer,T=r.getThree(),world=v=>new T.Vector3(v.x/1000,v.z/1000,-v.y/1000);
  r.setView('plan');
  const q=world(mid),radius=new T.Vector3(2,1.5,2);
  r.fitBox(new T.Box3(q.clone().sub(radius),q.clone().add(radius)),0.12,{preserveOrientation:true});
  r.renderNow();r._camera.updateMatrixWorld(true);
  const rect=r._renderer.domElement.getBoundingClientRect(),v=world(p).project(r._camera);
  return {x:rect.left+(1+v.x)*rect.width/2,y:rect.top+(1-v.y)*rect.height/2};
 },{p,mid});
}
async function selectPart(page,{routeId,segmentId,attachmentId},additional=[]){
 return page.evaluate(({routeId,segmentId,attachmentId,additional})=>{
  const shell=window.__viewerShell,rows=shell.getRouteEngine().getDerivedComponents();
  const find=(ref)=>rows.find(c=>c.attributes?.ROUTE_ID===ref.routeId&&
   (ref.segmentId?c.attributes?.SEGMENT_ID===ref.segmentId:c.attributes?.ENGINEERING_ATTACHMENT_ID===ref.attachmentId))?.id;
  const ids=[...additional.map(find),find({routeId,segmentId,attachmentId})];
  if(ids.some(id=>!id))throw Error('Selected occurrence is missing');
  shell.setSharedSelection(ids,ids.at(-1));
  const inspector=document.getElementById('hifi-inspector-shell');
  if(inspector.classList.contains('collapsed'))document.getElementById('hifi-inspector-toggle').click();
  return ids;
 },{routeId,segmentId,attachmentId,additional});
}
async function emit(page,trigger,folder,descriptor){
 await page.evaluate(()=>{window.captureP3={urls:new Map(),file:null};});
 const event=page.waitForEvent('download',{timeout:7000}).catch(error=>({error:error.message}));
 await trigger();
 await page.waitForFunction(()=>window.captureP3?.file?.blob instanceof Blob,null,{timeout:120000});
 const {name,size}=await page.evaluate(()=>{const {name,blob}=window.captureP3.file;return {name,size:blob.size};});
 const file=path.join(folder,name),target=await open(file,'w'),chunks=createHash('sha256'),entire=createHash('sha256');
 const block=descriptor?.digest.blockBytes??4*1024*1024;
 try{
  for(let offset=0;offset<size;offset+=block){
   const b64=await page.evaluate(async ({offset,block})=>{
    const bytes=new Uint8Array(await window.captureP3.file.blob.slice(offset,offset+block).arrayBuffer());
    const parts=[];for(let i=0;i<bytes.length;i+=32768)parts.push(String.fromCharCode(...bytes.subarray(i,i+32768)));
    return btoa(parts.join(''));
   },{offset,block});
   const bytes=Buffer.from(b64,'base64');
   chunks.update(createHash('sha256').update(bytes).digest());entire.update(bytes);
   await target.writeFile(bytes);
  }
 }finally{await target.close();await page.evaluate(()=>{window.captureP3=null;});}
 const outcome=await event;
 const diskError=outcome.error??await outcome.failure();
 const digest=chunks.digest('hex');
 if(descriptor){assert.equal(name,descriptor.name);assert.equal(size,descriptor.sizeBytes);assert.equal(digest,descriptor.digest.hex);}
 return {file,name,size,sha256:entire.digest('hex'),digest,delivery:diskError?'captured emitted Blob':'browser download',diskError:diskError||null};
}

async function reconcileWt01(page){
 const previouslyAssigned=await page.evaluate(()=>window.__viewerShell.getRouteEngine().getRoutes()
  .flatMap(r=>r.segments.filter(s=>s.properties?.custom?.['CATALOGUE-RECORD-ID']).map(s=>s.id)));
 await clickId(page,'hifi-btn-review-export');const dialog=reviewPanel(page);
 await dialog.getByText('Reconcile missing pipe OD',{exact:true}).click();
 await dialog.getByRole('button',{name:'Find exact source sections'}).click();
 await dialog.getByText(/8 missing outside diameters/).waitFor();
 const selections=dialog.getByRole('combobox',{name:/Exact OD source/});
 assert.equal(await selections.count(),3);
 for(let i=0;i<3;i++)await selections.nth(i).selectOption({index:1});
 await dialog.getByRole('button',{name:'Preview selected OD assignments'}).click();
 await dialog.getByText(/8 exact assignments ready/).waitFor();
 const before=await revision(page);
 await dialog.getByRole('button',{name:'Apply selected OD assignments'}).click();
 await page.waitForFunction(prior=>window.__viewerShell.getRouteEngine().getModelRevision()===prior+1,before);
 const adopted=await page.evaluate(prior=>window.__viewerShell.getRouteEngine().getRoutes().flatMap(r=>r.segments
  .filter(s=>s.properties?.custom?.['CATALOGUE-RECORD-ID']&&!prior.includes(s.id)).map(s=>[s.id,s.properties.odMm,s.properties.custom['CATALOGUE-RECORD-ID']])),previouslyAssigned);
 assert.equal(adopted.length,8);
 await dialog.getByRole('button',{name:'Close',exact:true}).click();
 return adopted;
}
async function linkOriginal(page){
 const changes=[];
 for(const {line,outlet} of auditBranches){
  await clickId(page,'hifi-tool-connect-branch');
  await branchPanel(page).waitFor();
  const p=await moveCamera(page,outlet);
  await page.mouse.click(p.x,p.y);
  await branchPanel(page).getByRole('status').filter({hasText:line}).waitFor();
  const before=await revision(page);
  await branchPanel(page).getByRole('button',{name:'Apply branch connection'}).click();
  await page.waitForFunction(prior=>window.__viewerShell.getRouteEngine().getModelRevision()>prior,before);
  changes.push(line);await page.keyboard.press('Escape');
 }
 return changes;
}
async function snapRunOwner(page,witness){
 const run=witness.tool==='run';
 await clickId(page,run?'hifi-tool-polyline':'hifi-tool-line');
 const strip=page.getByRole('toolbar',{name:run?'Pipe run':'Pipe',exact:true});
 await strip.waitFor();
 const p=await moveCamera(page,witness.point);
 await page.mouse.click(p.x,p.y);
 const owner=strip.getByRole('combobox',{name:'Run owner and elevation',exact:true});
 await owner.waitFor();
 return {strip,owner};
}

async function openSnappedTee(page,witness,before){
 const {strip,owner}=await snapRunOwner(page,witness);
 const routeId=witness.routeId||await page.evaluate(id=>window.__viewerShell.getRouteEngine().getRoutes()
  .find(route=>route.segments.some(segment=>segment.id===id))?.id,witness.segmentId);
 const action=strip.getByRole('button',{name:'Open tee for selected run',exact:true});
 const base=await revision(page);
 assert.equal(await owner.inputValue(),'');
 await action.click();
 assert.equal(await teePanel(page).count(),0,'A snap requires a run owner even with one candidate');
 assert.equal(await revision(page),base);
 const candidates=await owner.locator('option:not([value=""])').count();
 if(witness.otherOwner) {
  const other=JSON.stringify([witness.otherOwner,witness.segmentId]);
  assert.ok((await owner.locator('option').evaluateAll(rows=>rows.map(row=>row.value))).includes(other));
 }
 await owner.selectOption(JSON.stringify([routeId,witness.segmentId]));
 await action.click();
 const tool=teePanel(page),station=tool.getByRole('textbox',{name:'Station from pipe start (mm)'});
 await station.waitFor();
 const stationMm=Number(await station.inputValue());
 assert.ok(stationMm>0&&Math.abs(stationMm-witness.station)<8,'The clicked station is carried into the tee tool');
 assert.match(await tool.getByRole('status').innerText(),new RegExp(witness.segmentId));
 assert.deepEqual(await current(page),before);
 assert.equal(await revision(page),base);
 return {tool,handoff:{routeId,segmentId:witness.segmentId,stationMm,candidates,confirmedOwnership:true}};
}

async function insertTee(page,witness,{fromSnap=false}={}){
 const before=await current(page),baseRevision=await revision(page);
 let tool=teePanel(page),handoff=null;
 if(fromSnap)({tool,handoff}=await openSnappedTee(page,witness,before));
 else {
  await clickId(page,'hifi-tool-connect-branch');
  await branchPanel(page).getByRole('button',{name:'Insert automatic tee'}).click();
  await tool.waitFor();
  const p=await moveCamera(page,witness.point);
  await page.mouse.click(p.x,p.y);
  const choose=tool.getByRole('combobox',{name:'Pipe and elevation'}),station=tool.getByRole('textbox',{name:'Station from pipe start (mm)'});
  await Promise.race([choose.waitFor({timeout:12000}),station.waitFor({timeout:12000})]);
  if(await choose.count()){
   const option=choose.locator('option').filter({hasText:witness.segmentId});
   await choose.selectOption(await option.getAttribute('value'));
   await tool.getByRole('button',{name:'Use this pipe'}).click();
  }
  await station.fill(String(witness.station));
 }
 await tool.getByRole('textbox',{name:'New pipe length from weld face (mm)'}).fill('1000');
 await tool.getByRole('textbox',{name:'New line number'}).fill(witness.line);
 await tool.getByRole('combobox',{name:'Branch direction'}).selectOption(witness.blockedDirection??witness.direction);
 const start=performance.now();
 await tool.getByRole('button',{name:'Preview tee and branch'}).click();
 if(witness.blockedDirection!==undefined){
  await tool.getByRole('status').filter({hasText:'Pipe envelope conflict'}).waitFor();
  assert.deepEqual(await current(page),before);
  await tool.getByRole('combobox',{name:'Branch direction'}).selectOption(witness.direction);
  await tool.getByRole('button',{name:'Preview tee and branch'}).click();
 }
 const apply=tool.getByRole('button',{name:'Apply tee and branch'});
 await apply.waitFor();
 const text=await tool.getByRole('status').textContent();
 assert.match(text,/3 matching weld ends/);
 const checkedMs=performance.now()-start,oldRevision=await revision(page);
 assert.equal(oldRevision,baseRevision);
 assert.deepEqual(await current(page),before);
 await apply.click();
 await page.waitForFunction(prior=>window.__viewerShell.getRouteEngine().getModelRevision()===prior+1,oldRevision,{timeout:120000});
 await page.keyboard.press('Escape');
 const after=await current(page),tee=after.tees.at(-1);
 assert.equal(after.spans,before.spans+2);
 assert.equal(after.connections,before.connections+1);
 assert.equal(tee.sourceSpans[0].segmentId,witness.segmentId);
 if(handoff) {
  assert.equal(tee.routeId,handoff.routeId);
  const undoRev=await revision(page);
  await clickId(page,'hifi-btn-undo');
  await page.waitForFunction(rev=>window.__viewerShell.getRouteEngine().getModelRevision()>rev,undoRev,{timeout:120000});
  assert.deepEqual(await current(page),before);
  const redoRev=await revision(page);
  await clickId(page,'hifi-btn-redo');
  await page.waitForFunction(rev=>window.__viewerShell.getRouteEngine().getModelRevision()>rev,redoRev,{timeout:120000});
  assert.deepEqual(await current(page),after);
  handoff.undoRedo=true;
 }
 const branch=await page.evaluate(line=>{
  const r=window.__viewerShell.getRouteEngine().getRoutes().find(row=>row.spec.pipeline===line);
  return {routeId:r.id,segmentId:r.segments[0].id,size:r.spec.size,schedule:r.spec.schedule,nodes:r.nodes};
 },witness.line);
 assert.equal(Math.round(Math.hypot(...['x','y','z'].map(k=>branch.nodes[1][k]-branch.nodes[0][k]))),1000);
 return {tee,branch,text,checkedMs,blockedCollision:witness.blockedDirection!==undefined,...(handoff?{handoff}:{})};
}
async function classAndBatch(page,result,peer){
 const {branch}=result;
 await page.evaluate(async ({branch,values})=>{
  const e=window.__viewerShell.getRouteEngine();
  await e.executeNetwork({type:'saveSpecification',specId:'P3-FIXTURE',values});
  await e.executeNetwork({type:'assignSpecification',specId:'P3-FIXTURE',routeId:branch.routeId});
  await e.executeNetwork({type:'editLineProperties',routeId:branch.routeId,values:[
   {key:'temperature1C',value:40},{key:'pressure1KPa',value:250},{key:'pressure1Basis',value:'GAUGE'},
  ]});
 },{branch,values:{qualification:testQualification(branch.size,branch.schedule)}});
 await selectPart(page,branch,peer?[peer]:[]);
 const inspector=page.locator('#hifi-viewer-inspector');
 for(const name of ['Advanced engineering properties','Project piping specifications']){
  await inspector.locator('summary').filter({hasText:new RegExp('^'+name+'$')})
   .evaluate(node=>{node.parentElement.open=true;});
 }
 const verify=page.getByRole('button',{name:'Validate assigned piping class',exact:true});
 await verify.click();
 await page.getByText(/P3-FIXTURE r1.*PASS 1.*FAIL 0.*UNKNOWN 0/).waitFor();
 const change=page.getByRole('button',{name:'Change selection',exact:true});
 await change.click();
 const edit=page.getByRole('dialog',{name:'Change picked parts'}),schedule=edit.getByRole('combobox',{name:'Schedule',exact:true});
 await schedule.selectOption(branch.schedule==='80'?'40':'80');
 const apply=edit.getByRole('button',{name:'Apply',exact:true});
 await edit.getByText(/blocked or awaiting a choice/).waitFor();
 await edit.getByText(/outside the approved list/).first().waitFor();
 assert.equal(await apply.isDisabled(),true);
 const blockedAt=await revision(page);
 await schedule.selectOption('');
 const rating=edit.getByRole('combobox',{name:'Pressure class',exact:true});
 const available=await rating.locator('option').evaluateAll(options=>options.map(o=>o.value).filter(Boolean));
 await rating.selectOption(available.includes('600')?'600':available[0]);
 await page.waitForFunction(()=>document.querySelector('.change-panel footer button.is-main')?.disabled===false,null,{timeout:16000})
  .catch(async error=>{throw Error('Change preview after setting the line rating: '+await edit.innerText({timeout:2000}),{cause:error});});
 await apply.click();
 await edit.waitFor({state:'detached'});
 assert.equal(await revision(page),blockedAt+1);
 return {pass:true,blockedWithoutWrite:true,changedWithOneUndo:true,selectedParts:peer?2:1};
}
async function flipTee(page,result,blocked){
 await selectPart(page,{routeId:result.tee.routeId,attachmentId:result.tee.id});
 const inspector=page.locator('#hifi-viewer-inspector');
 await inspector.locator('summary').filter({hasText:/^Connections and component operations$/}).evaluate(node=>{node.parentElement.open=true;});
 const preview=inspector.getByRole('button',{name:'Preview flip tee branch 180°',exact:true});
 await preview.click();
 const action=inspector.getByRole('button',{name:'Apply flip tee branch 180°',exact:true}),before=await revision(page);
 if(blocked){
  await inspector.getByText(/Pipe envelope conflict against/).waitFor();
  assert.equal(await action.isDisabled(),true);assert.equal(await revision(page),before);
  return {blocked:true};
 }
 await page.waitForFunction(()=>[...document.querySelectorAll('#hifi-viewer-inspector button')]
  .some(button=>button.textContent==='Apply flip tee branch 180°'&&!button.disabled));
 await action.click();
 await page.waitForFunction(prior=>window.__viewerShell.getRouteEngine().getModelRevision()===prior+1,before);
 const next=(await current(page)).tees.find(record=>record.id===result.tee.id);
 assert.equal(next.ports.runIn,result.tee.ports.runOut);
 return {blocked:false,flipped:true};
}
async function clearance(page,{expected,pause=false,shortLeg=false}){
 await clickId(page,'hifi-btn-engineering-diagnostics');
 const panel=diagnosis(page);let pausedAt=null;
 if(pause){
  const bar=panel.getByRole('progressbar',{name:'Pipe coverage'});
  await page.waitForFunction(()=>{
   const d=document.querySelector('dialog.engineering-dialog--diagnostics[open]');
   const pause=d&&[...d.querySelectorAll('button')].find(b=>b.textContent==='Pause scan'&&!b.hidden);
   if(pause&&d.querySelector('progress')?.value>0){pause.click();return true;}
   return false;
  },null,{timeout:90000,polling:16});
  await phase(page,'paused');pausedAt=await bar.evaluate(node=>node.value);
  await panel.getByRole('button',{name:'Close',exact:true}).click();
  await clickId(page,'hifi-btn-engineering-diagnostics');await phase(page,'paused');
  assert.equal(await bar.evaluate(node=>node.value),pausedAt);
  await panel.getByRole('button',{name:'Resume scan',exact:true}).click();
 }
 const timer=performance.now();
 await phase(page,'complete');
 await panel.getByText('PIPE_OVERLAP: '+expected,{exact:true}).waitFor();
 if(shortLeg)await panel.getByText(/UNRESOLVED_ATTACHMENT: 1/).first().waitFor();
 const coverage=await panel.getByRole('progressbar',{name:'Pipe coverage'}).evaluate(node=>node.value);
 if(pause)await panel.getByText('witness-200',{exact:true}).first().waitFor();
 await panel.getByRole('button',{name:'Close',exact:true}).click();
 return {coverage,pausedAt,elapsedMs:performance.now()-timer,overlaps:expected};
}

async function exportReviewed(page,format,folder,overlaps){
 await clickId(page,'hifi-btn-review-export');const dialog=reviewPanel(page);
 if(format!=='UXML')await dialog.getByRole('combobox',{name:'Review output format'}).selectOption(format);
 await dialog.getByText(/Clearance complete/).waitFor({timeout:120000});
 const issue=dialog.getByRole('button',{name:'Prepare reviewed issue'});
 await issue.click();
 await dialog.getByText('Enter a disposition for each listed exception before issuing.',{exact:true}).waitFor();
 const notes=dialog.getByRole('textbox',{name:/^Exception /});
 for(let i=0;i<await notes.count();i++)await notes.nth(i).fill('P3 qualification replay. Existing finding deliberately retained for evidence.');
 const t0=performance.now();
 await issue.click();
 await dialog.getByText(/Reviewed issue ready/).waitFor({timeout:240000});
 const manifest=await emit(page,()=>dialog.getByRole('button',{name:'Download issue receipt'}).click(),folder);
 const report=JSON.parse(await readFile(manifest.file,'utf8'));
 assert.equal(report.state,'REVIEWED_ISSUE');
 assert.equal(report.project.revision,await revision(page));
 assert.equal(report.clearance.overlapCount,overlaps);
 assert.equal(report.classValidation.PASS,1);
 assert.ok(report.classPins.find(pin=>pin.id==='P3-FIXTURE'&&pin.qualification.source.edition==='Test-only rev 1'));
 assert.ok(report.exceptions.every(row=>row.reason));
 if(format==='PROJECT')assert.ok(report.clearance.rows.some(row=>[row.routeId,row.otherRouteId].sort().join('/')==='witness-200/witness-240'));
 const artifact=await emit(page,()=>dialog.getByRole('button',{name:'Download reviewed '+format}).click(),folder,report.artifacts[0]);
 const mto=await emit(page,()=>dialog.getByRole('button',{name:'Download issue MTO CSV'}).click(),folder,report.artifacts[1]);
 assert.equal(report.artifacts[1].occurrences,report.quantities.occurrences);
 await dialog.getByRole('button',{name:'Close',exact:true}).click();
 const lines=createInterface({input:createReadStream(mto.file),crlfDelay:Infinity});
 let traced=false,productionTee=false,header=false;
 for await(const line of lines){
  if(line.includes('"Assigned class revision"')&&line.includes('"Missing quantity evidence"'))header=true;
  if(line.includes('P3-FIXTURE')&&line.includes('Fixture section row')&&line.includes('"PASS"'))traced=true;
  if(line.includes('sourceSpans')&&line.includes('FITTING|TEE_STRAIGHT|'))productionTee=true;
  if(header&&traced&&productionTee)break;
 }
 assert.ok(header&&traced&&productionTee);
 return {manifest,artifact,mto,preparedMs:performance.now()-t0,exceptions:report.exceptions.length,quantities:report.quantities};
}

const cases=[
 {name:'WT01',file:option('--wt01'),routes:3,overlaps:0,
  witness:{point:{x:6000,y:10493.5,z:8000},segmentId:'09339e3b-691a-45eb-bbf8-1363e603975c',station:1290.5,direction:'0',line:'P3-WT01-BRANCH'}},
 {name:'Sketch',file:option('--sketch'),routes:7,overlaps:3,
  witness:{point:{x:0,y:3400,z:2900},segmentId:'5e3eed2c-dc94-44ba-9887-fef5152d6ae7',station:943,direction:'1',blockedDirection:'0',line:'P3-SKETCH-BRANCH',tool:'run'}},
];
async function run(item){
 const {page,context,errors,outside}=await editor(),folder=path.join(output,item.name);
 await mkdir(folder,{recursive:true});
 try{
  const start=performance.now(),inputHash=sha(await readFile(item.file));
  await openFile(page,item.file,item.routes);const initial=await current(page),openMs=performance.now()-start;
  assert.equal(initial.routes,item.routes);
  const adopted=item.name==='WT01'?await reconcileWt01(page):null;
  const existingLinks=item.name==='WT01'?await linkOriginal(page):null;
  const tee=await insertTee(page,item.witness,{fromSnap:bareSpan||item.scale});
  const flip=item.scale?null:await flipTee(page,tee,item.name==='Sketch');
  const batch=await classAndBatch(page,tee,item.peer);
  await clickId(page,'hifi-btn-review-export');
  await reviewPanel(page).getByText(/Complete the pipe clearance scan/).waitFor({timeout:120000});
  assert.equal(await reviewPanel(page).getByRole('button',{name:'Prepare reviewed issue'}).isDisabled(),true);
  const extra=process.argv.includes('--interchange')&&item.name==='WT01';
  let draft=null;
  if(extra){
   draft=await emit(page,()=>reviewPanel(page).getByRole('button',{name:'Download draft review'}).click(),folder);
   const report=JSON.parse(await readFile(draft.file,'utf8'));
   assert.equal(report.state,'DRAFT_REVIEW');assert.equal(report.clearance.complete,false);assert.equal(report.artifacts.length,0);
  }
  await reviewPanel(page).getByRole('button',{name:'Close',exact:true}).click();
  const review=await clearance(page,{expected:item.overlaps,pause:item.scale,shortLeg:item.name==='Sketch'});
  const issued=await exportReviewed(page,item.scale?'PROJECT':'UXML',folder,item.overlaps);
  const saved=item.scale?issued.artifact:await emit(page,()=>clickId(page,'hifi-btn-project-save'),folder);
  if(!item.scale){
   const graph=uxmlToCeg(await readFile(issued.artifact.file,'utf8'),{deferGeometry:true}).ceg;
   assert.equal(graph.topologyLinks.filter(row=>row.metadata?.connectionId).length,item.name==='WT01'?3:1);
  }
  const interchange={};
  if(extra)for(const format of ['PCF','DXF']){
   const issue=await exportReviewed(page,format,folder,item.overlaps);
   const text=await readFile(issue.artifact.file,'utf8');
   if(format==='PCF'){
    assert.match(text,/PIPELINE-REFERENCE\s+P3-WT01-BRANCH/);assert.match(text,/END-POINT/);
   }else{
    assert.match(text,/SECTION\s+2\s+ENTITIES/);assert.match(text,/\bEOF\s*$/);
   }
   interchange[format]=issue;
  }
  const before=await current(page);
  const {project}=parseProject(await readFile(saved.file,'utf8'));
  assert.equal(project.model.routes.length,before.routes);
  assert.equal(project.model.specifications.find(row=>row.id==='P3-FIXTURE').values.qualification.source.edition,'Test-only rev 1');
  const recovered=recoverTee?await recoverAppliedTee(page,before,tee.tee.id):null;
  await openFile(page,saved.file,before.routes);
  assert.deepEqual(await current(page),before);
  assert.equal(sha(await readFile(item.file)),inputHash);
  assert.deepEqual(errors,[]);assert.deepEqual(outside,[]);
  receipt.results[item.name]={inputHash,initial,final:before,openMs,adopted,existingLinks,tee,flip,batch,review,issued,saved,reopened:true,recovered,...(extra?{draft,interchange}:{})};
  await writeFile(path.join(output,'smart2d-p3-browser-receipt.json'),JSON.stringify(receipt,null,2));
  console.log('ok - '+item.name+' · '+before.spans+' spans · '+review.overlaps+' overlaps · reviewed issue and native reopen');
 }catch(error){
  const screenshot=path.join(folder,'failure.png');
  await page.screenshot({path:screenshot}).catch(()=>{});
  console.error(item.name+' browser state',await page.locator('body').innerText().then(text=>text.slice(-5000)).catch(()=>''),errors);
  throw error;
 }finally{await context.close();}
}
async function runBareSpanScale(){
 const {project}=indexedFixture({routes:count/500,spans:500,detail:114});
 const owner=project.model.routes.find(route=>route.id==='line-1'),stacked=project.model.routes.find(route=>route.id==='line-2');
 // Keep the 150k topology and give two stacked runs room for takeout.
 for(const node of stacked.nodes){node.y=owner.nodes[0].y;node.z=2500;}
 for(const route of [owner,stacked])route.nodes.at(-1).x=route.nodes.at(-2).x+3000;
 const point={...owner.nodes.at(-2),x:owner.nodes.at(-2).x+1500};
 const witness={point,routeId:owner.id,otherOwner:stacked.id,segmentId:owner.segments.at(-1).id,
  station:1500,direction:'0',line:'Bare span tee witness',tool:'run'};
 const folder=path.join(output,'Scale');await mkdir(folder,{recursive:true});
 const file=path.join(folder,'Bare span '+count+' fixture.solidplan');
 const original=Buffer.from(serializeProject(project));await writeFile(file,original);
 const {page,context,errors,outside}=await editor();
 try {
  await openFile(page,file,project.model.routes.length);
  const before=await current(page);
  assert.equal(before.spans,count);
  const {strip,owner:picker}=await snapRunOwner(page,witness);
  await picker.selectOption(JSON.stringify([stacked.id,witness.segmentId]));
  await strip.getByRole('button',{name:'Place point only',exact:true}).click();
  await page.waitForFunction(()=>window.__viewerShell.getHudState()?.draftPoints.length===1);
  assert.deepEqual(await current(page),before);
  await page.keyboard.press('Escape');
  const tee=await insertTee(page,witness,{fromSnap:true}),after=await current(page);
  assert.equal(after.spans,count+2);
  const saved=await emit(page,()=>clickId(page,'hifi-btn-project-save'),folder);
  const result=parseProject(await readFile(saved.file,'utf8')).project.model;
  assert.deepEqual(result.routes.find(route=>route.id===stacked.id),stacked);
  assert.ok(result.connections.some(link=>link.id==='across-page-link'));
  const recovered=recoverTee?await recoverAppliedTee(page,after,tee.tee.id):null;
  await openFile(page,saved.file,after.routes);
  assert.deepEqual(await current(page),after);
  assert.equal(sha(await readFile(file)),sha(original));
  assert.deepEqual(errors,[]);assert.deepEqual(outside,[]);
  receipt.results.Scale={initial:before,final:after,tee,saved,reopened:true,geometryOnly:true,recovered};
  await writeFile(path.join(output,'smart2d-p3-browser-receipt.json'),JSON.stringify(receipt,null,2));
  console.log('ok - '+count+' spans · explicit stacked run owner, staged tee, undo/redo and native reopen');
 }finally{await context.close();}
}
try{
 for(const item of cases)if(item.file&&(!only||only===item.name))await run(item);
 if(bareSpan&&(!only||only==='Scale'))await runBareSpanScale();
 else if(!only||only==='Scale'){
  const model=interferenceModel(count,true),file=path.join(output,'Clearance witness '+count+'.solidplan');
  await writeFile(file,serializeProject(createProject({model,selection:{ids:[]}},'P3 clearance witness '+count)));
  await run({name:'Scale',file,routes:model.routes.length,overlaps:1,scale:true,peer:{routeId:'existing-branch',segmentId:'pipe'},
   witness:{point:{x:-4850,y:-4000,z:600},station:650,segmentId:'before',direction:'0',line:'P3-SCALE-BRANCH'}});
 }
}finally{await browser.close();site.close();}
