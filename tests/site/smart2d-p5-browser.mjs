import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {mkdir,mkdtemp,open,readFile,writeFile} from 'node:fs/promises';
import {createInterface} from 'node:readline';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {openBrowser,option,ready,qualificationSite,qualificationRequest} from './harness.mjs';
import {indexedFixture,indexedTeeFixture} from '../smart2d-indexed-fixture.mjs';
import {openIndexedPackage} from '../../formats/engineering/indexed-project-package.js';
import {writeIndexedProject} from '../../formats/engineering/indexed-project-layout.js';
import {serializeProject} from '../../core/engineering/project-format.js';
import {sampleChromiumProcesses} from '../engineering-ir19-process-memory.mjs';

const count=Number(process.argv.find(a=>a.startsWith('--count='))?.split('=')[1]??150000);
const workingMiB=Number(process.argv.find(a=>a.startsWith('--working-mib='))?.split('=')[1]??4);
const teeReplay=process.argv.includes('--tee');
assert.ok(Number.isSafeInteger(count)&&count>=10000&&count%500===0);
assert.ok(Number.isSafeInteger(workingMiB)&&workingMiB>=2&&workingMiB<=16);
const MiB=1024*1024,folder=option('--receipts')||await mkdtemp(path.join(tmpdir(),'smart2d-p5-'));
await mkdir(folder,{recursive:true});
const input=path.join(folder,'P5 input '+count+'.solidplan');
const fixture=(teeReplay?indexedTeeFixture:indexedFixture)({routes:count/500,spans:500,detail:114}),{project}=fixture;
const baseWriter=await open(input,'w');
let inputInfo;
try{
 inputInfo=await writeIndexedProject(project,{async write(chunk){
  const data=chunk instanceof Blob?new Uint8Array(await chunk.arrayBuffer()):chunk;
  await baseWriter.writeFile(data);
 }});
}finally{await baseWriter.close();}
const original=await readFile(input),source=await openIndexedPackage(new Blob([original]));
const checksum=bytes=>createHash('sha256').update(bytes).digest('hex');
const decoded=Object.values(source.manifest.pages).reduce((n,p)=>n+p.raw,0);
assert.ok(decoded>workingMiB*MiB);
if(count>=100000)assert.ok(original.length>workingMiB*MiB);

const site=await qualificationSite(option('--site','reports/site')),browser=await openBrowser({plain:true,downloadsPath:folder,deployed:site.deployed});
const context=await browser.newContext({viewport:{width:1440,height:940},acceptDownloads:true,serviceWorkers:site.deployed?'block':'allow'});
const page=await context.newPage(),errors=[],external=[];
const cdp=process.argv.includes('--sample-memory')?await browser.newBrowserCDPSession():null;
const memory=[];
let sampling=null,timer=null,phase='initial';
function sample(){
 if(!cdp||sampling)return;
 const at=phase;
 sampling=sampleChromiumProcesses(cdp).then(result=>{memory.push({phase:at,...result});}).finally(()=>{sampling=null;});
}
page.on('pageerror',e=>errors.push(e.message));
await context.route('**/*',route=>qualificationRequest(site,external,route));
await context.addInitScript(()=>{
 // Choose a test destination without native picker interaction. The actual
 // FileSystemFileHandle, writable, close and reopen are exercised by the app.
 Object.defineProperty(window,'showSaveFilePicker',{configurable:true,value:async()=>{
  const root=await navigator.storage.getDirectory(),dir=await root.getDirectoryHandle('p5-browser-test',{create:true});
  return dir.getFileHandle('retained-project.solidplan',{create:true});
 }});
 const create=URL.createObjectURL,click=HTMLAnchorElement.prototype.click;
 URL.createObjectURL=function(blob){const url=create.call(this,blob);if(window.p5Capture)window.p5Capture.blobs.set(url,blob);return url;};
 HTMLAnchorElement.prototype.click=function(){
  const state=window.p5Capture;
  if(state&&this.download&&state.blobs.has(this.href))state.file={name:this.download,blob:state.blobs.get(this.href)};
  return click.call(this);
 };
});
page.setDefaultTimeout(30000);
const panel=()=>page.getByRole('dialog',{name:'Indexed project workspace'});
const btn=name=>panel().getByRole('button',{name,exact:true});
const statusText=hasText=>panel().locator('.indexed-project-status').filter({hasText});
const metric=name=>panel().locator('dt').filter({hasText:new RegExp('^'+name+'$')}).locator('xpath=following-sibling::dd[1]');
const waitRevision=revision=>page.waitForFunction(rev=>[...document.querySelectorAll('.indexed-project-dialog dt')].some(n=>
 n.textContent==='Live revision'&&n.nextElementSibling.textContent===String(rev)),revision,{timeout:120000});

async function launch(){await page.goto(site.url);await ready(page);}
async function indexedPanel(){
 await page.locator('#hifi-menu-file-button').click();
 await page.getByRole('button',{name:'Indexed projects…',exact:true}).click();await panel().waitFor();
 await panel().getByRole('spinbutton',{name:'Working set (MiB)',exact:true}).fill(String(workingMiB));
}
async function selectRoute(id){
 const search=panel().getByRole('searchbox',{name:'Find a route or line'});
 await search.fill(id);await search.press('Enter');
 await panel().locator('[data-route-id="'+id+'"]').click();
 await statusText(/^Route details loaded\.$/).waitFor();
}
async function coordinate(id){
 await selectRoute(id);await panel().getByRole('combobox',{name:'Edit operation'}).selectOption('node');
 return Number(await panel().getByRole('spinbutton',{name:'X (mm)',exact:true}).inputValue());
}
async function translate(){
 await panel().getByRole('combobox',{name:'Edit operation'}).selectOption('translate');
 await panel().getByRole('spinbutton',{name:'X (mm)',exact:true}).fill('125');
 await panel().getByRole('spinbutton',{name:'Y (mm)',exact:true}).fill('-40');
 await panel().getByRole('spinbutton',{name:'Z (mm)',exact:true}).fill('25');
 await btn('Preview edit').click();
 await statusText(/Translate connected routes ready/).waitFor();
 await panel().getByText(/2 routes · [2-9][0-9]* changed pages|2 routes · 1[0-9]+ changed pages/).waitFor();
}

async function readCaptured(alias){
 const meta=await page.evaluate(()=>({size:window.p5Capture.file.blob.size,name:window.p5Capture.file.name}));
 const output=path.join(folder,alias||meta.name),writer=await open(output,'w'),hash=createHash('sha256'),block=2*MiB;
 try{
  for(let at=0;at<meta.size;at+=block){
   const data=await page.evaluate(async ({at,block})=>{
    const bytes=new Uint8Array(await window.p5Capture.file.blob.slice(at,at+block).arrayBuffer()),parts=[];
    for(let i=0;i<bytes.length;i+=32768)parts.push(String.fromCharCode(...bytes.subarray(i,i+32768)));
    return btoa(parts.join(''));
   },{at,block});
   const bytes=Buffer.from(data,'base64');hash.update(bytes);await writer.writeFile(bytes);
  }
 }finally{await writer.close();await page.evaluate(()=>{window.p5Capture=null;});}
 return {...meta,file:output,sha256:hash.digest('hex')};
}

async function capture(name){
 await page.evaluate(()=>{window.p5Capture={blobs:new Map(),file:null};});
 const pending=page.waitForEvent('download',{timeout:30000}).catch(()=>null);
 await btn(name).click();await page.waitForFunction(()=>window.p5Capture?.file?.blob instanceof Blob,null,{timeout:180000});
 const copy=await readCaptured();
 const download=await pending,failure=download?await download.failure():'No download event';
 const status=await panel().getByRole('status').textContent();
 assert.match(status,/Verified output handed to the browser/);
 return {...copy,status,diskDelivery:failure||'download succeeded'};
}

async function retainedFile(alias){
 await page.evaluate(async()=>{
  const root=await navigator.storage.getDirectory(),dir=await root.getDirectoryHandle('p5-browser-test');
  const handle=await dir.getFileHandle('retained-project.solidplan'),blob=await handle.getFile();
  window.p5Capture={file:{name:handle.name,blob},blobs:new Map()};
 });
 return readCaptured(alias);
}

const receipt={browser:browser.version(),site:site.url,path:new URL(site.url).pathname,fixture:{...inputInfo,decoded,spans:count,workingBytes:workingMiB*MiB,sha256:checksum(original)}};

async function runTee(knownGood){
 const {runId,stackId,segmentId,stationMm,point}=fixture,run=project.model.routes.find(r=>r.id===runId);
 phase='tee ownership';await selectRoute(runId);await btn('Insert automatic tee').click();
 const tool=panel().getByRole('toolbar',{name:'Insert automatic tee'});
 const canvas=panel().getByLabel('Indexed route plan');
 const range=[run.nodes[0].x,run.nodes.at(-1).x];
 const position=await canvas.evaluate((el,{point,range})=>{
  const w=el.clientWidth,h=el.clientHeight,scale=Math.min((w-44)/(range[1]-range[0]),h-44);
  return {x:w/2+(point.x-(range[0]+range[1])/2)*scale,y:h/2};
 },{point,range});
 await canvas.click({position});
 const owner=tool.getByRole('combobox',{name:'Run owner and elevation'});
 const selected=owner.getByRole('option').filter({hasText:runId+' / '+segmentId+' · EL 500 mm'});
 const alternate=owner.getByRole('option').filter({hasText:stackId+' / '+segmentId+' · EL 2500 mm'});
 await selected.waitFor({state:'attached'});await alternate.waitFor({state:'attached'});
 assert.equal(await owner.inputValue(),'');
 await tool.getByRole('button',{name:'Use this pipe'}).click();
 assert.equal(await tool.getByRole('button',{name:'Preview tee and branch'}).count(),0);
 await owner.selectOption(await selected.getAttribute('value'));await tool.getByRole('button',{name:'Use this pipe'}).click();
 const station=tool.getByRole('textbox',{name:'Station from pipe start (mm)'});
 assert.ok(Math.abs(Number(await station.inputValue())-stationMm)<160);
 await station.fill(String(stationMm));
 await tool.getByRole('textbox',{name:'New line number'}).fill('Indexed tee branch');
 const preview=()=>tool.getByRole('button',{name:'Preview tee and branch'}).click();
 phase='tee clearance';await preview();
 await tool.getByRole('status').filter({hasText:/Pipe envelope conflict against line-2/}).waitFor({timeout:120000});
 await waitRevision(0);
 await tool.getByRole('combobox',{name:'Branch direction'}).selectOption('1');await preview();
 await tool.getByRole('status').filter({hasText:/2 hosted attachments retained.*3 matching weld ends/}).waitFor({timeout:120000});
 await statusText(/[1-9]\d* changed pages · Tee ready at revision 0/).waitFor();
 assert.equal(await metric('Pipe spans').textContent(),count.toLocaleString('en-US'));
 phase='tee commit';await tool.getByRole('button',{name:'Apply tee and branch'}).click();await waitRevision(1);
 await statusText(/Tee and branch applied · revision 1/).waitFor();
 assert.equal(await metric('Pipe spans').textContent(),(count+2).toLocaleString('en-US'));
 receipt.editPeak=await metric('Peak page work').textContent();assert.ok(parseFloat(receipt.editPeak)<=workingMiB);

 phase='tee interrupted save';await btn('Save to a file').click();
 await statusText(/Processed [\d,]+ of [\d,]+ pages/).waitFor({timeout:120000});
 await page.reload();await ready(page);
 const unchanged=await retainedFile('after-interruption.solidplan');assert.equal(unchanged.sha256,knownGood.sha256);
 phase='tee recovery';await indexedPanel();
 const recovery=panel().getByRole('combobox',{name:'Indexed recovery project'});
 const revision=recovery.getByRole('option').filter({hasText:project.name+' · r1'}).first();
 await revision.waitFor({state:'attached'});
 await recovery.selectOption(await revision.getAttribute('value'));
 await btn('Resume recovery').click();await waitRevision(1);
 assert.equal(await metric('Saved file revision').textContent(),'0');
 assert.equal(await metric('Pipe spans').textContent(),(count+2).toLocaleString('en-US'));
 const search=panel().getByRole('searchbox',{name:'Find a route or line'});
 await search.fill('Indexed tee branch');await search.press('Enter');
 await panel().locator('[data-route-id]').filter({hasText:'Indexed tee branch'}).click();
 await statusText(/^Route details loaded\.$/).waitFor();
 await btn('Undo').click();await waitRevision(2);assert.equal(await metric('Pipe spans').textContent(),count.toLocaleString('en-US'));
 await panel().getByRole('heading',{name:'Select a route',exact:true}).waitFor();
 await btn('Redo').click();await waitRevision(3);assert.equal(await metric('Pipe spans').textContent(),(count+2).toLocaleString('en-US'));

 phase='tee native reopen';receipt.native=await capture('Save indexed project');
 const saved=await openIndexedPackage(new Blob([await readFile(receipt.native.file)]));
 const step=saved.manifest.history.undo.at(-1),layout=step.layout.routes.find(row=>row.before?.id===runId);
 const oldSupports=layout.before.fields.find(f=>f.key==='engineering').blocks.flatMap(b=>b.pages);
 const changedSupportPages=step.pages.filter(row=>oldSupports.includes(row.key)&&row.after===null);
 assert.ok(changedSupportPages.length>=2,'the two remapped attachments occupied different pages');
 const oldSegments=new Set(layout.before.fields.find(f=>f.key==='segments').blocks.flatMap(b=>b.pages));
 const stable=layout.after.fields.find(f=>f.key==='segments').blocks.flatMap(b=>b.pages).filter(key=>oldSegments.has(key));
 assert.ok(stable.length>=1,'unchanged segment blocks must retain their page keys');
 for(const key of stable)assert.equal(saved.manifest.pages[key].sha,source.manifest.pages[key].sha);
 assert.equal(saved.manifest.revision,3);
 assert.equal(saved.manifest.routes.reduce((n,r)=>n+r.pipes,0),count+2);
 assert.equal(step.layout.fields[0].after.key,'connections');
 await btn('Close').click();await panel().waitFor({state:'detached'});
 await page.setInputFiles('#hifi-input-project',receipt.native.file);await waitRevision(3);
 assert.equal(await metric('Working set').textContent(),workingMiB+' MiB');
 await btn('Undo').click();await waitRevision(4);assert.equal(await metric('Pipe spans').textContent(),count.toLocaleString('en-US'));
 await btn('Redo').click();await waitRevision(5);assert.equal(await metric('Pipe spans').textContent(),(count+2).toLocaleString('en-US'));

 phase='tee streamed model';receipt.json=await capture('Export model JSON');
 const edited=JSON.parse(await readFile(receipt.json.file,'utf8')).model,host=edited.routes.find(r=>r.id===runId);
 const tee=host.engineering.find(row=>row.type==='TEE'),legs=host.segments.filter(s=>s.sourceSegmentId===segmentId);
 const branch=edited.routes.find(r=>r.id===tee.id+'/branch');
 assert.equal(tee.lastPoint.x,point.x);
 assert.equal(branch.spec.pipeline,'Indexed tee branch');
 const supports=host.engineering.filter(row=>row.id.startsWith('tee-shoe'));
 assert.deepEqual(supports.map(row=>row.anchor.segmentId),legs.map(s=>s.id));
 const nodes=new Map(host.nodes.map(n=>[n.id,n]));
 const sourceSpan=run.segments.find(row=>row.id===segmentId);
 const sourceEnds=[sourceSpan.from,sourceSpan.to].map(id=>run.nodes.find(n=>n.id===id).x);
 for(const [i,support] of supports.entries()){
  const a=nodes.get(legs[i].from),b=nodes.get(legs[i].to),sourceSupport=run.engineering.find(row=>row.id===support.id);
  const originalX=sourceEnds[0]+(sourceEnds[1]-sourceEnds[0])*sourceSupport.anchor.fraction;
  assert.ok(Math.abs(a.x+(b.x-a.x)*support.anchor.fraction-originalX)<1e-6,'retained support station');
 }
 assert.deepEqual(edited.routes.find(r=>r.id===stackId),project.model.routes.find(r=>r.id===stackId));
 assert.deepEqual(edited.connections[0],project.model.connections[0]);
 assert.deepEqual(edited.connections[1],{id:tee.id+'/link/branch',a:{routeId:runId,nodeId:tee.ports.branch},
  b:{routeId:branch.id,nodeId:branch.nodes[0].id},gapAtLink:0});
 phase='tee streamed MTO';receipt.csv=await capture('Export occurrence CSV');
 let rows=0,traced=false;
 for await(const line of createInterface({input:createReadStream(receipt.csv.file),crlfDelay:Infinity})){
  if(rows===0)assert.match(line,/^"Owner","Occurrence ID","Route ID"/);
  if(line.includes(tee.id)&&line.includes(tee.payload.catalogueRecordId))traced=true;
  rows++;
 }
 assert.ok(traced);assert.equal(rows-1,count+2+host.engineering.length+edited.components.length);
 receipt.csv.occurrences=rows-1;
 receipt.tee={owner:runId,alternate:stackId,segmentId,stationMm,id:tee.id,remappedAttachmentPages:changedSupportPages.length,
  changedPages:step.pages.length,reusedSegmentPages:stable.length,collisionBlocked:true,nativeHistoryReplayed:true};
 receipt.recovery={knownGood,unchangedTargetSha256:unchanged.sha256,recoveredRevision:1,undoRevision:2,redoRevision:3};
 receipt.reopened=true;
}

try{
 await launch();phase='blank';sample();await sampling;
 if(cdp)timer=setInterval(sample,3200);
 if(count<=20000&&!teeReplay){
  const file=path.join(folder,'Resident conversion witness.solidplan'),witness=indexedFixture().project;
  await writeFile(file,serializeProject({...witness,name:'Resident conversion witness'}));
  await page.setInputFiles('#hifi-input-project',file);
  await page.waitForFunction(()=>window.__viewerShell.getRouteEngine().getRoutes().length===8);
  await indexedPanel();await btn('Index current model').click();await panel().getByRole('heading',{name:'Resident conversion witness'}).waitFor();
  assert.equal(await metric('Pipe spans').textContent(),'96');assert.equal(await metric('Saved file revision').textContent(),'No saved file');
  await btn('Close').click();await panel().waitFor({state:'detached'});receipt.residentConversion=true;
 }
 phase='indexed open';await indexedPanel();
 await panel().locator('input[aria-label="Indexed project file"]').setInputFiles(input);
 await panel().getByRole('heading',{name:project.name,exact:true}).waitFor({timeout:120000});
 assert.equal(await metric('Pipe spans').textContent(),count.toLocaleString('en-US'));
 assert.ok(await panel().locator('[data-route-id]').count()<=60);
 phase='verified direct save';await btn('Save to a file').click();await statusText(/Saved and reopened file · revision 0/).waitFor({timeout:120000});
 const knownGood=await retainedFile('before-interruption.solidplan');
 assert.equal((await openIndexedPackage(new Blob([await readFile(knownGood.file)]))).manifest.revision,0);
 if(teeReplay)await runTee(knownGood);
 else {
 phase='page edit';assert.equal(await coordinate('feed-A'),0);
 await translate();await waitRevision(0);await btn('Apply edit').click();await waitRevision(1);
 await statusText(/^Route details loaded\.$/).waitFor();
 assert.equal(await coordinate('feed-A'),125);

 phase='interrupted save';await btn('Save to a file').click();
 await statusText(/Processed [\d,]+ of [\d,]+ pages/).waitFor({timeout:120000});
 phase='recovery';await page.reload();await ready(page);
 const unchanged=await retainedFile('after-interruption.solidplan');
 assert.equal(unchanged.sha256,knownGood.sha256);

 await indexedPanel();const picker=panel().getByRole('combobox',{name:'Indexed recovery project'});
 const option=picker.locator('option').filter({hasText:/P5 Indexed Witness · r1/}).first();
 await picker.selectOption(await option.getAttribute('value'));
 await btn('Resume recovery').click();await waitRevision(1);
 assert.equal(await metric('Recoverable revision').textContent(),'1');assert.equal(await metric('Saved file revision').textContent(),'0');
 assert.equal(await coordinate('feed-B'),50125);
 await btn('Undo').click();await waitRevision(2);
 await statusText(/^Route details loaded\.$/).waitFor();
 assert.equal(await coordinate('feed-B'),50000);
 await btn('Redo').click();await waitRevision(3);
 await statusText(/^Route details loaded\.$/).waitFor();
 assert.equal(await coordinate('feed-B'),50125);
 receipt.recovery={interrupted:'indexed file staging before publication',knownGood,unchangedTargetSha256:unchanged.sha256,
  recoveredRevision:1,undoRevision:2,redoRevision:3,linkedEndpointX:50125};

 await panel().getByRole('combobox',{name:'Edit operation'}).selectOption('line');
 await panel().getByRole('combobox',{name:'Line property'}).selectOption('material');
 await panel().getByRole('textbox',{name:'Property value'}).fill('P5 UPDATED GRADE');
 await panel().getByRole('textbox',{name:'Additional route IDs'}).fill('feed-A');
 await btn('Preview edit').click();await statusText(/Edit line properties ready/).waitFor();
 await btn('Apply edit').click();await waitRevision(4);
 await statusText(/^Route details loaded\.$/).waitFor();
 phase='indexed save';receipt.native=await capture('Save indexed project');
 assert.match(receipt.native.status,/OPFS/);
 receipt.editPeak=await metric('Peak page work').textContent();
 const saved=await openIndexedPackage(new Blob([await readFile(receipt.native.file)]));
 assert.equal(saved.manifest.revision,4);assert.equal(saved.manifest.history.undo.length,2);
 assert.equal(saved.manifest.routes.reduce((n,r)=>n+r.pipes,0),count);

 await btn('Close').click();await panel().waitFor({state:'detached'});
 await page.setInputFiles('#hifi-input-project',receipt.native.file);await waitRevision(4);
 assert.equal(await metric('Working set').textContent(),workingMiB+' MiB');
 assert.equal(await coordinate('feed-A'),125);assert.equal(await coordinate('feed-B'),50125);
 assert.equal(await btn('Undo').isEnabled(),true);
 phase='streamed JSON';receipt.json=await capture('Export model JSON');
 const exported=JSON.parse(await readFile(receipt.json.file,'utf8'));
 const {routes,connections,components,guides,userSource}=exported.model;
 assert.equal(routes.reduce((n,r)=>n+r.segments.length,0),count);assert.deepEqual(connections,project.model.connections);
 assert.deepEqual(components,project.model.components);assert.deepEqual(guides,project.model.guides);assert.deepEqual(userSource,project.model.userSource);
 assert.deepEqual(routes[1],project.model.routes[1]);assert.equal(routes[0].nodes[0].x,125);assert.equal(routes.at(-1).nodes[0].x,50125);
 assert.equal(routes[0].spec.material,'P5 UPDATED GRADE');assert.equal(routes.at(-1).spec.material,'P5 UPDATED GRADE');
 assert.equal(routes[0].segments[0].properties.material,'OCCURRENCE GRADE');
 phase='streamed MTO';receipt.csv=await capture('Export occurrence CSV');
 let rows=0,lastPipe='';
 for await(const line of createInterface({input:createReadStream(receipt.csv.file),crlfDelay:Infinity})){
  if(rows===0)assert.match(line,/^"Owner","Occurrence ID","Route ID"/);
  if(line.includes('"route:feed-B:seg:span-499"'))lastPipe=line;
  rows++;
 }
 assert.equal(rows,count+2);assert.match(lastPipe,/P5 UPDATED GRADE/);
 receipt.csv.occurrences=rows-1;receipt.reopened=true;
 }
 receipt.peak=await metric('Peak page work').textContent();
 assert.ok(parseFloat(receipt.peak)<=workingMiB);
 assert.equal(checksum(await readFile(input)),receipt.fixture.sha256);
 assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
 if(cdp){clearInterval(timer);await sampling;receipt.processMemory=memory;}
 await writeFile(path.join(folder,'smart2d-p5-browser-receipt.json'),JSON.stringify(receipt,null,2));
 console.log('ok - P5 · '+count+' spans · '+decoded+' decoded bytes · '+workingMiB+' MiB working set · '+
  (teeReplay?'tee ownership, cross-page split and attachment remap, ':'')+'interrupted save, recovery, history, native reopen, JSON and MTO');
}catch(error){
 await page.screenshot({path:path.join(folder,'failure.png')}).catch(()=>{});
 console.error(await panel().innerText({timeout:1500}).then(t=>t.slice(-2200)).catch(()=>''),errors);
 throw error;
}finally{clearInterval(timer);await sampling;await browser.close();site.close();}
