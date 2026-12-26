import assert from 'node:assert/strict';
import {readFile, mkdir, writeFile, mkdtemp} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {cpus, totalmem, tmpdir} from 'node:os';
import path from 'node:path';
import {openBrowser, option, qualificationSite, ready} from './harness.mjs';
import {estimateTransportBytes} from '../../runtime/engineering/authority-transport-budget.js';
import {parseProject, serializeProject, createProject} from '../../core/engineering/project-format.js';
import {uxmlToCeg} from '../../formats/uxml/ceg-uxml-bridge.js';
import {PCD_REVISION} from '../../data/catalogue/source-pin.js';
import {auditBranches, auditSummary, branchFixture, interferenceModel, observeDiagnostics} from '../smart2d-qualification-fixtures.mjs';
import {sampleChromiumProcesses} from '../engineering-ir19-process-memory.mjs';
import {createPipeSnapJourneys} from './smart2d-pipe-snap-journeys.mjs';

const flag = name => process.argv.includes(name);
const number = (name, fallback) => flag(name) ? Number(process.argv[process.argv.indexOf(name) + 1]) : fallback;
const output = option('--receipts') || await mkdtemp(path.join(tmpdir(), 'smart2d-qualification-'));
await mkdir(output, {recursive:true});
const site = await qualificationSite(option('--site','reports/site'));
const browser = await openBrowser({plain:true,downloadsPath:output,deployed:site.deployed});
const siteBase = new URL(site.url);
const browserCdp = await browser.newBrowserCDPSession();
const receipts = {site:site.url,deployed:site.deployed??false,cataloguePin:PCD_REVISION,browser:browser.version(),cpu:cpus()[0]?.model,ramBytes:totalmem(),viewport:[1440,900],scale:[]};
const tag = page => page.getByRole('toolbar',{name:'Connect branch'});
const button = (page,name) => tag(page).getByRole('button',{name,exact:true});
const readState = page => page.evaluate(() => {
  const engine = window.__viewerShell.getRouteEngine(), {model,history} = engine.getState();
  return {links:model.connections || [], routes:model.routes.length, undo:history.undoStack.length,
    revision:engine.getModelRevision(), profile:engine.getLastProfile(), warm:engine.getAuthorityWarmProfile()};
});
const waitLinks = (page,n) => page.waitForFunction(count => (window.__viewerShell.getRouteEngine().getState().model.connections?.length || 0) === count,n);
const clickId = (page,id) => page.evaluate(id => document.getElementById(id).click(),id);
const sha = bytes => createHash('sha256').update(bytes).digest('hex');

async function createSession({denyRecovery=false}={}) {
  const context = await browser.newContext({viewport:{width:1440,height:900},acceptDownloads:true,
    ...(denyRecovery || site.deployed ? {serviceWorkers:'block'} : {})});
  await context.route('**/*',async route => {
    const url = new URL(route.request().url());
    if (url.origin !== siteBase.origin || !url.pathname.startsWith(siteBase.pathname) || !['GET','HEAD'].includes(route.request().method())) return route.abort();
    if (denyRecovery && /\/project-worker-/.test(url.pathname)) {
      const original = await route.fetch(), js = await original.text();
      return route.fulfill({response:original,body:"IDBFactory.prototype.open=function(){throw new DOMException('Injected storage denial','SecurityError')};\n"+js});
    }
    return route.continue();
  });
  await context.addInitScript(estimator => {
    const estimate = (0,eval)('('+estimator+')'), Worker = globalThis.Worker;
    window.showOpenFilePicker = undefined;
    window.showSaveFilePicker = undefined;
    const wanted = /spatial-worker|route-preparation-worker|live-authority-worker|project-worker|project-io-worker|diagnostics-worker|inventory-worker/;
    const stats = {}, measured = () => window.smart2dSampleWorkerBytes === true;
    window.smart2dWorkerStats = stats;
    window.Worker = class extends Worker {
      constructor(url, options) {
        super(url, options);
        const name = String(url).match(wanted)?.[0];
        if (!name) return;
        const tally = (stats[name] ||= {sent:0,received:0,sendBytes:0,receiveBytes:0,estimateMs:0,maxSendBytes:0,maxReceiveBytes:0,portQueries:0,segmentRows:0});
        const record = (m, outgoing) => {
          tally[outgoing?'sent':'received']++;
          if (outgoing && m.type === 'queryPorts') tally.portQueries++;
          if (outgoing && name === 'spatial-worker') tally.segmentRows += m.upserts?.length || 0;
          if (!measured()) return;
          const start = performance.now(), size = estimate(m);
          tally.estimateMs += performance.now() - start;
          tally[outgoing?'sendBytes':'receiveBytes'] += size;
          const max = outgoing?'maxSendBytes':'maxReceiveBytes';
          tally[max] = Math.max(tally[max],size);
        };
        this.addEventListener('message', e => record(e.data,false));
        const send = this.postMessage.bind(this);
        this.postMessage = (message, transfer) => { record(message,true); send(message,transfer); };
      }
    };
  },estimateTransportBytes.toString());
  const page = await context.newPage(), errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('dialog', dialog => dialog.accept());
  page.setDefaultTimeout(25000);
  page.setDefaultNavigationTimeout(60000);
  return {context,page,errors};
}

async function start({denyRecovery=false}={}) {
  const session = await createSession({denyRecovery});
  const t = performance.now();
  await session.page.goto(site.url);
  await ready(session.page);
  session.navigationMs = performance.now()-t;
  return session;
}

async function pickerOpen(page, file, count) {
  const prior = await readState(page);
  await page.evaluate(() => {
    window.smart2dOpen = {};
    document.getElementById('hifi-input-project').addEventListener('change',() => { window.smart2dOpen.start = performance.now(); },{once:true,capture:true});
    const engine = window.__viewerShell.getRouteEngine();
    const off = engine.subscribe(() => {
      window.smart2dOpen.model = performance.now();
      off();
    });
  });
  await page.setInputFiles('#hifi-input-project',file);
  await page.waitForFunction(({count,prior}) => {
    const shell = window.__viewerShell, engine=shell.getRouteEngine();
    return engine.getModelRevision()>prior && engine.getRoutes().length===count && Boolean(window.smart2dOpen.model);
  },{count,prior:prior.revision},{timeout:90000});
  return page.evaluate(async () => {
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const load = window.smart2dOpen;
    return {modelMs:load.model-load.start,overviewMs:performance.now()-load.start};
  });
}

function payload(model,name='Smart 2D branches') {
  const serialized = serializeProject(createProject({model,selection:{ids:[]}},name));
  return {name:name+'.solidplan', mimeType:'application/octet-stream',buffer:Buffer.from(serialized)};
}

async function openBranchTool(page) {
  await page.locator('[popovertarget=hifi-rail-fitting]').click();
  await page.getByRole('button',{name:'Connect branch',exact:true}).click();
  await tag(page).waitFor();
}

async function onScreen(page, point, fit=false) {
  return page.evaluate(({point,fit}) => {
    const r=window.__viewerShell.renderer, T=r.getThree(), world=new T.Vector3(point.x/1000,point.z/1000,-point.y/1000);
    if (fit) {
      const radius=new T.Vector3(2,1,2);
      r.fitBox(new T.Box3(world.clone().sub(radius),world.clone().add(radius)),0.12,{preserveOrientation:true});
      r.renderNow();
    }
    r._camera.updateMatrixWorld(true);
    const v=world.project(r._camera), rect=r._renderer.domElement.getBoundingClientRect();
    return {x:rect.left+(1+v.x)*rect.width/2,y:rect.top+(1-v.y)*rect.height/2};
  },{point,fit});
}

async function hoverOutlet(page, point, label, fit=true) {
  const cursor = await onScreen(page,point,fit);
  const time = performance.now();
  await page.mouse.move(cursor.x,cursor.y);
  await tag(page).getByRole('status').filter({hasText:label}).waitFor();
  const ms = performance.now()-time;
  assert.equal(await page.evaluate(()=>window.__viewerShell.renderer._snapOverlay._markerMesh?.visible),true);
  return {...cursor,ms};
}

async function linkAt(page, point, label, target, expectedLinks) {
  const before = await readState(page), cursor = await hoverOutlet(page,point,label);
  const prepareStart=performance.now();
  await page.mouse.click(cursor.x,cursor.y);
  const apply=button(page,'Apply branch connection');
  await apply.waitFor();
  const previewMs=performance.now()-prepareStart;
  assert.match(await tag(page).getByRole('status').innerText(),new RegExp(target));
  const afterPreview = await readState(page);
  assert.equal(afterPreview.revision,before.revision);
  assert.equal(afterPreview.undo,before.undo);
  await apply.evaluate(control=>{
    window.smart2dApplyMs=null;
    control.addEventListener('click',()=>{
      const start=performance.now(), status=control.closest('.edit-strip').querySelector('[role="status"]');
      const observer=new MutationObserver(()=>{
        if(!status.textContent.startsWith('Branch connected'))return;
        window.smart2dApplyMs=performance.now()-start;
        observer.disconnect();
      });
      observer.observe(status,{childList:true,characterData:true,subtree:true});
      setTimeout(()=>observer.disconnect(),20000);
    },{once:true,capture:true});
  });
  const applyStart=performance.now();
  await apply.click();
  await waitLinks(page,expectedLinks);
  await tag(page).getByRole('status').filter({hasText:'Branch connected'}).waitFor();
  const applyMs=performance.now()-applyStart;
  const applyUiMs=await page.evaluate(()=>window.smart2dApplyMs);
  assert.ok(Number.isFinite(applyUiMs));
  assert.equal((await readState(page)).undo,before.undo+1);
  return {hoverMs:cursor.ms,previewMs,applyMs,applyUiMs,clicksAfterTool:2};
}

async function stepHistory(page,id,count) {
  await page.locator('#hifi-btn-'+id).click();
  await waitLinks(page,count);
}

async function checkSolid(page,id) {
  await clickId(page,'hifi-btn-mode-3d');
  await page.waitForFunction(id=>{
    const r=window.__viewerShell.renderer;
    return r._visualProfile==='3d' && (r._pipeBatches.entries.has(id) || r._componentRoots.roots.has(id));
  },id,{timeout:90000});
}

// Observe the browser's actual generated bytes. Also try normal OS delivery
// through Chromium, whose sandbox may block the final disk write.
async function emittedFile(page,id) {
  await page.evaluate(() => {
    window.smart2dDownload = null;
    document.addEventListener('click',e=>{
      const link=e.target.closest('a[download]');
      if (!link?.href.startsWith('blob:')) return;
      window.smart2dDownload={name:link.download,read:async()=>Array.from(new Uint8Array(await (await fetch(link.href)).arrayBuffer()))};
      // Start reading before the application revokes its Blob URL.
      window.smart2dDownload.data=window.smart2dDownload.read();
    },{capture:true,once:false,signal:(window.smart2dDownloadCapture ||= new AbortController()).signal});
  });
  const event = page.waitForEvent('download',{timeout:8000}).catch(error=>({failure:error.message}));
  await clickId(page,id);
  await page.waitForFunction(()=>Boolean(window.smart2dDownload),null,{timeout:60000});
  const blob = await page.evaluate(async () => {
    const download = window.smart2dDownload;
    window.smart2dDownloadCapture.abort(); window.smart2dDownloadCapture = null;
    return {name:download.name,bytes:await download.data};
  });
  const download = await event, bytes = Buffer.from(blob.bytes);
  let diskError = download.failure;
  const localPath=path.join(output,sha(bytes).slice(0,12)+'-'+blob.name);
  if (!diskError) {
    try {
      assert.deepEqual(await readFile(await download.path()),bytes);
      await download.saveAs(localPath);
    } catch (error) { diskError=error.message; }
  }
  if (diskError) await writeFile(localPath,bytes);
  assert.deepEqual(await readFile(localPath),bytes);
  return {name:blob.name,bytes,localPath,delivery:diskError?'captured Blob':'browser download',diskError:diskError || null};
}

async function synthetic() {
  const {page,context,errors,navigationMs} = await start();
  try {
    const fixture=branchFixture({stacked:true}), load=await pickerOpen(page,payload(fixture.model),3);
    await page.evaluate(()=>{window.smart2dSampleWorkerBytes=true;});
    await openBranchTool(page);
    const cursor=await hoverOutlet(page,fixture.point,'H-');
    await page.mouse.click(cursor.x,cursor.y);
    const choose=tag(page).getByRole('combobox',{name:'Outlet and elevation'});
    await choose.waitFor();
    assert.match(await choose.innerText(),/EL 600 mm/);
    assert.match(await choose.innerText(),/EL 1200 mm/);
    await choose.selectOption({label:'H-600 · TEE · DN 80 · EL 600 mm'});
    await button(page,'Use outlet').click();
    await button(page,'Apply branch connection').waitFor();
    assert.equal((await readState(page)).links.length,0);
    await page.evaluate(()=>window.__viewerShell.getRouteEngine().executeNetwork({type:'setProjectDefaults',values:{connectionToleranceMm:0.8}}));
    await button(page,'Refresh preview').waitFor();
    assert.equal(await button(page,'Apply branch connection').count(),0);
    await button(page,'Refresh preview').click();
    await button(page,'Apply branch connection').click();
    await waitLinks(page,1);
    await tag(page).getByRole('status').filter({hasText:'Branch connected'}).waitFor();
    const receipt=await readState(page);
    assert.equal(receipt.links[0].a.routeId,'header-600');
    assert.equal(receipt.links[0].b.routeId,'existing-branch');
    await page.keyboard.press('Escape');
    await stepHistory(page,'undo',0);
    await stepHistory(page,'redo',1);
    await openBranchTool(page);
    const second=await hoverOutlet(page,{...fixture.point,z:1200},'H-');
    await page.mouse.click(second.x,second.y);
    await choose.selectOption({label:'H-1200 · TEE · DN 80 · EL 1200 mm'});
    await button(page,'Use outlet').click();
    await tag(page).getByRole('textbox',{name:'Branch length (mm)'}).fill('900');
    await tag(page).getByRole('textbox',{name:'New line number'}).fill('B-NEW');
    await button(page,'Preview new branch').click();
    await button(page,'Apply branch connection').waitFor();
    assert.equal((await readState(page)).routes,3);
    assert.match(await tag(page).getByRole('status').innerText(),/900 mm pipe on B-NEW/);
    await button(page,'Apply branch connection').click();
    await waitLinks(page,2);
    assert.equal((await readState(page)).routes,4);
    await page.keyboard.press('Escape');
    await stepHistory(page,'undo',1);
    assert.equal((await readState(page)).routes,3);
    await stepHistory(page,'redo',2);
    assert.equal((await readState(page)).routes,4);

    await clickId(page,'hifi-btn-engineering-diagnostics');
    const diagnostics = page.locator('.engineering-dialog--diagnostics');
    await diagnostics.locator('.engineering-report-summary').filter({hasText:'2 connected groups'}).waitFor();
    await page.evaluate(()=>window.__viewerShell.getRouteEngine().undoAsync());
    await diagnostics.getByRole('button',{name:'Recheck current model'}).click();
    await diagnostics.locator('.engineering-report-summary').filter({hasText:'5 pipe segments'}).waitFor();
    await diagnostics.getByRole('button',{name:'Close',exact:true}).click();
    await stepHistory(page,'redo',2);
    await page.locator('#hifi-project-state').filter({hasText:/Recovery saved r\d+/}).waitFor({state:'attached'});
    const savedLinks=(await readState(page)).links;
    const project=await emittedFile(page,'hifi-btn-project-save'), uxml=await emittedFile(page,'hifi-btn-export-uxml');
    const parsed=parseProject(project.bytes.toString('utf8')).project, {ceg:exported}=uxmlToCeg(uxml.bytes.toString('utf8'),{deferGeometry:true});
    assert.deepEqual(parsed.model.connections,savedLinks);
    assert.deepEqual(exported.topologyLinks.filter(row=>row.metadata?.connectionId).map(row=>row.metadata.connectionId).sort(),savedLinks.map(link=>link.id).sort());
    const authored=parsed.model.routes.find(route=>route.spec.pipeline==='B-NEW');
    await checkSolid(page,'route:'+authored.id+':seg:'+authored.segments[0].id);
    await page.reload();
    await ready(page);
    await clickId(page,'hifi-btn-project-recover');
    const recovery=page.locator('dialog').filter({hasText:'Recover authored piping project'});
    await recovery.getByRole('button',{name:'Restore copy'}).click();
    await waitLinks(page,2);
    assert.deepEqual((await readState(page)).links,savedLinks);
    await pickerOpen(page,project.localPath,4);
    assert.deepEqual((await readState(page)).links,savedLinks);
    assert.deepEqual(errors,[]);
    receipts.synthetic={navigationMs,load,links:savedLinks.length,undoRedo:true,recovered:true,solid3d:true,uxmlLinks:savedLinks.length,
      portableBytes:project.bytes.length,portableDelivery:project.delivery,uxmlDelivery:uxml.delivery,portableDiskError:project.diskError,uxmlDiskError:uxml.diskError};
    console.log('ok - stacked outlets, one existing branch, one new branch, history, 3D, diagnostics, exports and browser recovery');
  } finally { await context.close(); }
}

async function denyStorage() {
  const {page,context,errors}=await start({denyRecovery:true});
  try {
    const fixture=branchFixture();
    await pickerOpen(page,payload(fixture.model,'Storage denied'),2);
    await page.locator('#hifi-project-state').filter({hasText:'Recovery unavailable'}).waitFor({state:'attached'});
    await openBranchTool(page);
    await linkAt(page,fixture.point,'H-600','B-01',1);
    await page.keyboard.press('Escape');
    const file=await emittedFile(page,'hifi-btn-save-as');
    await pickerOpen(page,file.localPath,2);
    assert.equal((await readState(page)).links.length,1);
    assert.deepEqual(errors,[]);
    receipts.deniedStorage={recoveryDenied:true,filePicker:false,savedBytes:file.bytes.length,delivery:file.delivery,diskError:file.diskError};
    console.log('ok - denied IndexedDB recovery and file picker unavailable, portable branch project reopens');
  } finally { await context.close(); }
}

async function originals(wtFile,sketchFile) {
  const {page,context,errors}=await start();
  try {
    const [wt,sketch]=await Promise.all([readFile(wtFile),readFile(sketchFile)]);
    const load=await pickerOpen(page,wtFile,3);
    await openBranchTool(page);
    const actions=[];
    for (const {outlet,line} of auditBranches) actions.push(await linkAt(page,outlet,'WT01-A',line,actions.length+1));
    await page.keyboard.press('Escape');
    await stepHistory(page,'undo',1);
    await stepHistory(page,'redo',2);
    await clickId(page,'hifi-btn-engineering-diagnostics');
    const diag=page.locator('.engineering-dialog--diagnostics');
    await diag.locator('.engineering-report-summary').filter({hasText:'1 connected groups · 12 pipe segments · 8 missing OD'}).waitFor();
    await diag.getByRole('button',{name:'Close',exact:true}).click();
    const uxml=await emittedFile(page,'hifi-btn-export-uxml'), project=await emittedFile(page,'hifi-btn-project-save');
    const edited=parseProject(project.bytes.toString('utf8')).project;
    assert.deepEqual(edited.model.routes,parseProject(wt.toString('utf8')).project.model.routes);
    assert.equal(uxmlToCeg(uxml.bytes.toString('utf8'),{deferGeometry:true}).ceg.topologyLinks.filter(row=>row.metadata?.connectionId).length,2);
    await pickerOpen(page,project.localPath,3);
    await waitLinks(page,2);
    await pickerOpen(page,sketchFile,7);
    await clickId(page,'hifi-btn-engineering-diagnostics');
    await diag.locator('.engineering-report-summary').filter({hasText:'7 connected groups · 35 pipe segments · 0 missing OD'}).waitFor();
    await diag.getByText(/PIPE_OVERLAP: 3/).first().waitFor();
    await diag.getByText(/UNRESOLVED_ATTACHMENT: 1/).first().waitFor();
    assert.deepEqual(errors,[]);
    receipts.audit={inputHashes:[sha(wt),sha(sketch)],load,actions,uxmlDelivery:uxml.delivery,portableDelivery:project.delivery,uxmlDiskError:uxml.diskError,projectDiskError:project.diskError};
    console.log('ok - original WT01 viewport links and saved replay, original sketch diagnostics');
  } finally { await context.close(); }
}

function times(values) {
  const ordered=values.slice().sort((a,b)=>a-b);
  const percentile=p=>ordered[Math.ceil(p*ordered.length)-1];
  return {samples:values.length,median:percentile(0.5),p95:percentile(0.95),max:ordered.at(-1)};
}

async function repeatedSnap(page,point,samples) {
  const hit=await onScreen(page,point,true);
  return page.evaluate(async ({hit,samples})=>{
    const {renderer}=window.__viewerShell, canvas=renderer._renderer.domElement;
    const status=document.querySelector('.edit-strip[data-tool="connect-branch"] [role="status"]');
    const fire=at=>canvas.dispatchEvent(new MouseEvent('mousemove',{bubbles:true,clientX:at.x,clientY:at.y}));
    const match=(on,move)=>new Promise((resolve,reject)=>{
      const start=performance.now(), observer=new MutationObserver(()=>{
        if (status.textContent.includes('H-600')!==on) return;
        observer.disconnect(); clearTimeout(timer); resolve(performance.now()-start);
      });
      const timer=setTimeout(()=>{observer.disconnect();reject(Error('Timed out waiting for the snap marker'));},10000);
      observer.observe(status,{characterData:true,childList:true,subtree:true});
      fire(move);
    });
    const result=[];
    for (let i=0;i<samples;i++) {
      if (status.textContent.includes('H-600')) await match(false,{x:hit.x+38,y:hit.y+38});
      result.push(await match(true,hit));
    }
    return result;
  },{hit,samples});
}

async function navigationFrames(page,point) {
  const cursor=await onScreen(page,point);
  return page.evaluate(async cursor=>{
    const canvas=window.__viewerShell.renderer._renderer.domElement, times=[];
    for(let i=0;i<30;i++){
      canvas.dispatchEvent(new WheelEvent('wheel',{bubbles:true,cancelable:true,clientX:cursor.x,clientY:cursor.y,deltaY:i%2===0?-40:40}));
      times.push(await new Promise(resolve=>requestAnimationFrame(resolve)));
    }
    return times.slice(1).map((time,index)=>time-times[index]);
  },cursor);
}

async function captureScaleBlob(page,buttonId,{allowDownload=false}={}) {
  await page.evaluate(allowDownload=>{
    window.smart2dScaleBlob=null;
    const observe=event=>{
      const link=event.target.closest('a[download]');
      if(!link?.href.startsWith('blob:'))return;
      if(!allowDownload)event.preventDefault();
      document.removeEventListener('click',observe,true);
      window.smart2dScaleBlob=fetch(link.href).then(response=>response.blob()).then(blob=>({blob,name:link.download}));
    };
    document.addEventListener('click',observe,true);
  },allowDownload);
  const start=performance.now();
  await clickId(page,buttonId);
  await page.waitForFunction(()=>Boolean(window.smart2dScaleBlob),null,{timeout:150000});
  const file=await page.evaluate(async()=>{
    const {blob,name}=await window.smart2dScaleBlob;
    return {name,bytes:blob.size};
  });
  return {...file,elapsedMs:performance.now()-start};
}

async function findExportedLink(page,connection) {
  return page.evaluate(async connection=>{
    const {blob}=await window.smart2dScaleBlob, reader=blob.stream().pipeThrough(new TextDecoderStream()).getReader();
    let previous='', match=null;
    try {
      while(true){
        const {value,done}=await reader.read();
        if(done)break;
        const text=previous+value, index=text.indexOf(connection.id);
        if(index>=0&&text.length>index+800){
          const window=text.slice(Math.max(0,index-180),index+800).replaceAll('&quot;','"');
          if(window.includes('"connectionId":"'+connection.id+'"')&&['a','b'].every(key=>{
            const end=connection[key];
            return window.includes('"routeId":"'+end.routeId+'"')&&window.includes('"nodeId":"'+end.nodeId+'"');
          })){match=window.slice(window.indexOf('"connectionId"'),window.indexOf('"connectionId"')+230);break;}
        }
        previous=text.slice(-1200);
      }
    } finally { await reader.cancel(); window.smart2dScaleBlob=null; }
    return match;
  },connection);
}

async function reopenScaleBlob(page,routeCount,linkCount) {
  const before=await readState(page);
  await page.evaluate(async()=>{
    const {blob,name}=await window.smart2dScaleBlob;
    window.smart2dScaleBlob=null;
    const input=document.getElementById('hifi-input-project'), transfer=new DataTransfer();
    transfer.items.add(new File([blob],name,{type:blob.type}));
    input.files=transfer.files;
    input.dispatchEvent(new Event('change',{bubbles:true}));
  });
  await page.waitForFunction(({revision,routeCount,linkCount})=>{
    const engine=window.__viewerShell.getRouteEngine();
    return engine.getModelRevision()>revision && engine.getRoutes().length===routeCount && engine.getState().model.connections.length===linkCount;
  },{revision:before.revision,routeCount,linkCount},{timeout:90000});
  assert.deepEqual((await readState(page)).links,before.links);
}

async function scale(count) {
  const model=interferenceModel(count,true), data=payload(model,'Synthetic '+count);
  const file=path.join(output,data.name);
  await writeFile(file,data.buffer);
  const openTimings=[], pageHeap=[], heapPeaks=[], cold=number('--opens',5);
  let summary;
  for(let i=0;i<cold;i++){
    const {page,context,errors,navigationMs}=await start();
    const cdp=await context.newCDPSession(page);
    let sampler=null, pending=false, samples=0, peakUsedSize=0;
    try {
      const takeHeap=async phase=>pageHeap.push({phase,run:i,...await cdp.send('Runtime.getHeapUsage')});
      await takeHeap('blank');
      const memory=i===cold-1?[{phase:'blank',...await sampleChromiumProcesses(browserCdp)}]:[];
      sampler=setInterval(async()=>{
        if(pending)return;
        pending=true;
        try{
          const heap=await cdp.send('Runtime.getHeapUsage');
          samples++;
          peakUsedSize=Math.max(peakUsedSize,heap.usedSize);
        }catch{}finally{pending=false;}
      },125);
      const load=await pickerOpen(page,file,model.routes.length);
      openTimings.push({navigationMs,...load});
      await takeHeap('opened');
      if(i!==cold-1) continue;
      const device=await page.evaluate(()=>{
        const gl=window.__viewerShell.renderer._renderer.getContext(), ext=gl.getExtension('WEBGL_debug_renderer_info');
        return {userAgent:navigator.userAgent,logicalCores:navigator.hardwareConcurrency,renderer:ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER)};
      });
      await openBranchTool(page);
      const {point}=branchFixture();
      const readySnap=await hoverOutlet(page,point,'H-600');
      const navigation=times(await navigationFrames(page,point));
      const moves=await repeatedSnap(page,point,number('--moves',100));
      // Switch on message sizing for the local edit after all timed moves.
      const before=await page.evaluate(()=>{window.smart2dSampleWorkerBytes=true;return structuredClone(window.smart2dWorkerStats);});
      const edit=await linkAt(page,point,'H-600','B-01',model.connections.length+1);
      const after=await page.evaluate(()=>{window.smart2dSampleWorkerBytes=false;return structuredClone(window.smart2dWorkerStats);});
      assert.equal(after['spatial-worker'].segmentRows,before['spatial-worker'].segmentRows);
      const editWorkers=Object.fromEntries(Object.entries(after).map(([name,row])=>[name,Object.fromEntries(
        ['sent','received','sendBytes','receiveBytes','estimateMs','portQueries','segmentRows'].map(key=>[key,row[key]-(before[name]?.[key]||0)]),
      )]));
      assert.ok(editWorkers['spatial-worker'].portQueries>0);
      assert.ok(editWorkers['spatial-worker'].sendBytes<4096);
      assert.ok(editWorkers['route-preparation-worker'].sendBytes>0);
      assert.ok(editWorkers['route-preparation-worker'].sendBytes<16384);
      await takeHeap('edited');
      await page.keyboard.press('Escape');
      await stepHistory(page,'undo',model.connections.length);
      await stepHistory(page,'redo',model.connections.length+1);
      const diagnostics=page.locator('.engineering-dialog--diagnostics[open]'), reviews=[];
      for(let i=0;i<number('--reviews',3);i++){
        const start=performance.now();
        await clickId(page,'hifi-btn-engineering-diagnostics');
        const row=diagnostics.locator('.engineering-report-summary').filter({hasText:/connected groups/});
        await row.waitFor({timeout:90000});
        const text=await row.innerText();
        await diagnostics.locator('[data-phase=complete]').waitFor({timeout:90000});
        reviews.push({elapsedMs:performance.now()-start,summary:text});
        await diagnostics.getByRole('button',{name:'Close',exact:true}).click();
        await diagnostics.waitFor({state:'detached'});
      }
      memory.push({phase:'edited',...await sampleChromiumProcesses(browserCdp)});
      const saved=await captureScaleBlob(page,'hifi-btn-project-save');
      assert.ok(saved.bytes>0);
      await takeHeap('saved');
      await reopenScaleBlob(page,model.routes.length,model.connections.length+1);
      const newLink=(await readState(page)).links.at(-1);
      assert.deepEqual([newLink.a.routeId,newLink.b.routeId],['header-600','existing-branch']);
      await checkSolid(page,'route:existing-branch:seg:pipe');
      const exportFile=await captureScaleBlob(page,'hifi-btn-export-uxml');
      const link=await findExportedLink(page,newLink);
      assert.ok(link,'UXML payload omitted the prepared engineering relation');
      memory.push({phase:'exported',...await sampleChromiumProcesses(browserCdp)});
      await takeHeap('exported');
      assert.deepEqual(errors,[]);
      summary={device,firstSnapMs:readySnap.ms,moves:times(moves),moveSamples:moves,navigation,edit,editWorkers,reviews,memory,saved,exportFile,uxmlRelation:link,reopened:true,solid3d:true};
    } finally {
      clearInterval(sampler);
      heapPeaks.push({run:i,samples,peakUsedSize});
      await context.close();
    }
  }
  const fullReviews=[];
  for(let i=0;i<number('--reviews',3);i++){
    const start=performance.now(), report=auditSummary(await observeDiagnostics(model,{maxComparisons:30000000}));
    assert.equal(report.partial,false);
    assert.equal(report.overlaps,1);
    fullReviews.push({elapsedMs:performance.now()-start,...report});
  }
  const evidence={baseSpans:count,actualSpans:model.routes.reduce((n,r)=>n+r.segments.length,0),sourceBytes:data.buffer.length,sha256:sha(data.buffer),
    openTimings,open:times(openTimings.map(row=>row.overviewMs)),pageHeap,heapPeaks,fullReviews,...summary};
  receipts.scale.push(evidence);
  console.log('scale '+JSON.stringify({spans:evidence.actualSpans,open:evidence.open,moves:evidence.moves,edit:evidence.edit,fullReviews}));
}

const ordinary = createPipeSnapJourneys({start,pickerOpen,payload,onScreen,readState,waitLinks,stepHistory,
  emittedFile,captureScaleBlob,clickId,sha,output,receipts});

try {
  receipts.ordinaryModels={};
  if (flag('--ordinary-only')) {
    if (!flag('--ordinary-scale-only')) await ordinary.synthetic();
    if (flag('--wt01') && flag('--sketch')) await ordinary.audits();
    if (flag('--ordinary-spans')) await ordinary.scale(number('--ordinary-spans',150000));
  }
  if (!flag('--scale-only') && !flag('--ordinary-only')) {
    await synthetic();
    await ordinary.synthetic();
    await denyStorage();
    if (flag('--wt01') && flag('--sketch')) await originals(option('--wt01'),option('--sketch'));
  }
  const counts=process.argv[process.argv.indexOf('--scale')+1];
  if(flag('--scale')) for(const count of counts.split(',').map(Number)) await scale(count);
} finally {
  await writeFile(path.join(output,'smart2d-browser-receipt.json'),JSON.stringify(receipts,null,2));
  await browser.close();
  await site.close();
}
