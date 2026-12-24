// Exact owner-supplied source only. Run from D: on Windows when available,
// or a Linux Chromium/Playwright checkout. No fixture substitution.
import {discardUnsavedWork} from './unsaved-work-answer.mjs';
import {throughMenus} from './menu-clicks.mjs';
import {createServer} from 'node:http';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {resolve,join,extname,relative,isAbsolute,basename} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const root=process.cwd(),source=process.argv[2],deps=process.env.ENGINEERING_TEST_DEPS;
if(!source||!deps)throw Error('Usage: ENGINEERING_TEST_DEPS=<installed dependencies> node tests/pefs-b02-browser.mjs <original PEFS DXF>');
const bytes=await readFile(source),sha=createHash('sha256').update(bytes).digest('hex');
assert.equal(sha,'2cd6224c7c988f40d05975847f02a8560e9d6c3ecbcca89088b20c3bfa0916b7','Exact original PEFS source');
const {chromium}=await import(pathToFileURL(join(deps,'node_modules','playwright','index.mjs')).href),three=join(deps,'node_modules','three');
const html=await readFile(join(root,'index.html'),'utf8'),map=JSON.parse(html.match(/<script type="importmap">([\s\S]*?)<\/script>/)[1]);
map.imports.three='/__three/build/three.module.js';map.imports['three/addons/']='/__three/examples/jsm/';
const app=html.replace(/<script type="importmap">[\s\S]*?<\/script>/,'<script type="importmap">'+JSON.stringify(map)+'</script>');
const server=createServer(async(req,res)=>{try{
 const url=new URL(req.url,'http://localhost');
 if(url.pathname==='/'||url.pathname==='/index.html'){res.setHeader('content-type','text/html');res.end(app);return;}
 const dep=url.pathname.startsWith('/__three/'),base=dep?three:root,name=decodeURIComponent(url.pathname.slice(dep?9:1)),file=resolve(base,name),rel=relative(base,file);
 if(rel.startsWith('..')||isAbsolute(rel))throw Error('Invalid path');
 const mime={'.js':'text/javascript','.mjs':'text/javascript','.json':'application/json','.css':'text/css','.html':'text/html','.wasm':'application/wasm','.svg':'image/svg+xml'}[extname(file)]||'application/octet-stream';
 res.setHeader('content-type',mime);res.end(await readFile(file));
}catch{res.statusCode=404;res.end('Not found');}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const output='artifacts/pefs-b02';await mkdir(output,{recursive:true});
let browser,page;const errors=[],receipt={source:basename(source),sha,platform:process.platform,workspace:root,started:new Date().toISOString(),errors};
try{
 browser=await throughMenus(chromium).launch({headless:true,...(process.env.CHROMIUM_EXECUTABLE?{executablePath:process.env.CHROMIUM_EXECUTABLE}:{}),args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 page=await browser.newPage({viewport:{width:1440,height:900}});page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());await discardUnsavedWork(page);
 await page.goto('http://127.0.0.1:'+server.address().port+'/index.html',{waitUntil:'domcontentloaded'});
 await page.waitForFunction(()=>!!window.__viewerShell?.getCadSession?.(),{},{timeout:120000});
 await page.evaluate(()=>{
  const shell=window.__viewerShell,s=shell.getCadSession(),r=shell.renderer,p={phases:[],longTasks:[],gaps:[],started:null,firstFrame:null,committed:null,initialRevision:s.document?.revision};
  window.__pefsB02=p;let prev=performance.now();const timer=setInterval(()=>{const n=performance.now();p.gaps.push(n-prev);prev=n;},16);
  let observer;try{observer=new PerformanceObserver(list=>{for(const e of list.getEntries())p.longTasks.push({start:e.startTime,duration:e.duration});});observer.observe({entryTypes:['longtask']});}catch{}
  const load=s.loadDxfAsync,render=r.renderNow;
  s.loadDxfAsync=async function(input,name,options={}){p.started=performance.now();return await load.call(this,input,name,{...options,onProgress:info=>{if(p.phases.at(-1)?.phase!==info.phase)p.phases.push({phase:info.phase,at:performance.now()});options.onProgress?.(info);}});};
  r.renderNow=function(...args){const result=render.apply(this,args);if(p.started!==null&&s.document?.entities.length===33037&&this.getLastCadModel()?.sourceDocument?.documentId===s.document.id&&p.firstFrame===null)p.firstFrame=performance.now();return result;};
  p.stop=()=>{clearInterval(timer);observer?.disconnect();s.loadDxfAsync=load;r.renderNow=render;};
 });
 const start=performance.now(),name=basename(source);
 await page.locator('#hifi-input-pcf').setInputFiles({name,mimeType:'application/dxf',buffer:bytes});
 await page.waitForFunction(name=>{const s=window.__viewerShell.getCadSession(),r=window.__viewerShell.renderer;return s.sourceName===name&&s.document?.entities.length===33037&&r.getLastCadModel()?.sourceDocument?.documentId===s.document.id;},name,{timeout:240000});
 receipt.uiLoadMs=performance.now()-start;
 receipt.import=await page.evaluate(async()=>{
  const s=window.__viewerShell.getCadSession(),r=window.__viewerShell.renderer,p=window.__pefsB02;
  r.renderNow();await new Promise(requestAnimationFrame);p.committed=performance.now();p.stop();
  const types={};for(const e of s.document.entities)types[e.type]=(types[e.type]||0)+1;
  const {DxfDocumentWriter}=await import('/formats/dxf/writer/dxf-document-writer.js'),data=DxfDocumentWriter.writeBytes(s.document),hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data))).map(x=>x.toString(16).padStart(2,'0')).join('');
  return {types,hash,primitives:s.renderModel.primitives.length,indexSize:s.spatialIndex.size,phases:p.phases.map((v,i)=>({phase:v.phase,startMs:v.at-p.started,durationMs:(p.phases[i+1]?.at??p.committed)-v.at})),firstFrameMs:p.firstFrame===null?null:p.firstFrame-p.started,maxHeartbeatGapMs:Math.max(0,...p.gaps),longTasks:p.longTasks,linePages:r._cadLinePages?.pages.size??0,planarPages:r._cadPlanarPages?.stats??null,atlasPages:r._cadTextAtlas.pageCount,atlasExhausted:r._cadTextAtlas._exhausted,drawCalls:r._renderer.info.render.calls,gpuMemory:{...r._renderer.info.memory},heap:performance.memory?.usedJSHeapSize??null};
 });
 assert.deepEqual(receipt.import.types,{LINE:15294,SPLINE:14158,HATCH:2196,TEXT:1389});assert.equal(receipt.import.hash,sha,'No-op DXF bytes');
 await page.screenshot({path:output+'/PEFS-open.png'});
 receipt.frames=await page.evaluate(async()=>{const r=window.__viewerShell.renderer,rows=[];for(let i=0;i<30;i++){const t=performance.now();r.renderNow();await new Promise(requestAnimationFrame);rows.push(performance.now()-t);}return rows;});
 const canvas=page.locator('#hifi-panel-viewer canvas').first(),rect=await canvas.boundingBox();assert.ok(rect);
 receipt.interactions=[];for(let i=0;i<10;i++){const t=performance.now();await page.mouse.move(rect.x+rect.width/2,rect.y+rect.height/2);await page.mouse.wheel(0,i%2?120:-120);await page.evaluate(()=>new Promise(requestAnimationFrame));receipt.interactions.push({kind:'wheel',ms:performance.now()-t});}
 receipt.interactions.push(...await page.evaluate(async()=>{const r=window.__viewerShell.renderer,s=window.__viewerShell.getCadSession(),out=[];for(let i=0;i<10;i++){const t=performance.now();r.setView(['plan','iso-ne','front'][i%3]);r.renderNow();out.push({kind:'view',ms:performance.now()-t});}r.setView('plan');r.fitAll();const lines=s.document.entities.filter(e=>e.type==='LINE');for(let i=0;i<10;i++){const e=lines[Math.floor(i*(lines.length-1)/9)],a=e.geometry.start,b=e.geometry.end,p=r.projectWorldToNdc((a.x+b.x)/2,(a.y+b.y)/2,(a.z+b.z)/2),t=performance.now(),hit=r.pick(p.x,p.y);out.push({kind:'pick',expected:e.id,actual:hit?.comp?.sourceEntityId??null,ms:performance.now()-t});}return out;}));
 await page.screenshot({path:output+'/PEFS-after-navigation.png'});
 receipt.cancellation=await page.evaluate(async()=>{const s=window.__viewerShell.getCadSession(),old=s.document,source=s.authority.originalBytes,rows=[];for(let i=0;i<10;i++){const t=performance.now(),p=s.loadDxfAsync(source,'cancel-'+i+'.dxf');s.cancelPendingLoad();let code;try{await p;}catch(e){code=e.code;}rows.push({code,retained:s.document===old,ms:performance.now()-t});}return rows;});
 assert.ok(receipt.cancellation.every(r=>r.code==='CAD_LOAD_SUPERSEDED'&&r.retained));
 assert.equal(errors.length,0,'Uncaught browser errors');
 receipt.status='OBSERVED'; // timings are evidence, never a release admission gate
}catch(e){receipt.status='FAILED';receipt.error=e.stack;await page?.screenshot({path:output+'/PEFS-failure.png'}).catch(()=>{});throw e;}
finally{await writeFile(output+'/receipt.json',JSON.stringify(receipt,null,2));console.log('PEFS_B02 '+JSON.stringify(receipt));await browser?.close();await new Promise(r=>server.close(r));}
