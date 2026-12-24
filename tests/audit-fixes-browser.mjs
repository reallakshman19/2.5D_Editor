// Real Chromium check of the audit-triage UI changes on the full application page, plus the
// 500-component frame-rate and selection-lag measurement (DS-07).
// The budget (30 FPS, 150 ms) depends on the GPU. It is reported here and enforced only with
// --enforce-budget, because CI and headless runs draw with a software renderer.
import {discardUnsavedWork} from './unsaved-work-answer.mjs';
import {throughMenus} from './menu-clicks.mjs';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve,relative,isAbsolute,extname} from 'node:path';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const root=process.cwd(),source=await readFile('index.html','utf8'),map=JSON.parse(source.match(/<script type="importmap">([\s\S]*?)<\/script>/)[1]);
Object.assign(map.imports,{three:'/node_modules/three/build/three.module.js','three/addons/':'/node_modules/three/examples/jsm/'});
const html=source.replace(/<script type="importmap">[\s\S]*?<\/script>/,'<script type="importmap">'+JSON.stringify(map)+'</script>');
const types={'.js':'text/javascript','.mjs':'text/javascript','.json':'application/json','.css':'text/css','.wasm':'application/wasm','.svg':'image/svg+xml'};
const server=createServer(async(req,res)=>{
 try{
  const path=decodeURIComponent(new URL(req.url,'http://localhost').pathname);if(path==='/'){res.setHeader('Content-Type','text/html');res.end(html);return;}
  const file=resolve(root,path.slice(1)),rel=relative(root,file);if(rel.startsWith('..')||isAbsolute(rel))throw Error('outside root');
  const data=await readFile(file);res.setHeader('Content-Type',types[extname(file)]||'application/octet-stream');res.end(data);
 }catch{res.statusCode=404;res.end('Not found');}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const percentile=(values,p)=>[...values].sort((a,b)=>a-b)[Math.min(values.length-1,Math.floor(values.length*p))];
let browser;
try{
 browser=await throughMenus(chromium).launch({headless:true,...(process.env.CHROMIUM_EXECUTABLE_PATH?{executablePath:process.env.CHROMIUM_EXECUTABLE_PATH}:{}),args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage']});
 const page=await browser.newPage({viewport:{width:1280,height:800}}),errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());await discardUnsavedWork(page);
 await page.goto('http://127.0.0.1:'+server.address().port+'/',{waitUntil:'domcontentloaded'});
 await page.waitForFunction(()=>Boolean(window.__viewerShell?.getRouteEngine?.()),{},{timeout:60000});
 await page.locator('#hifi-btn-piping').click();
 const engine=fn=>page.evaluate(fn);

 // DEF-006: the live terminal route, including rollback of the visible model.
 const script=await engine(async()=>{
  const {executeMacroScriptReportAsync}=await import('/macro/macro-engine.js'),e=window.__viewerShell.getRouteEngine(),ctx={getRouteEngine:()=>e},before=e.getInlineComponents().length;
  const report=await executeMacroScriptReportAsync('PIPE 0,0,0 1000,0,0 OD=114.3\nPIPE 1000,0,0 2000,0,0 OD=114.3\nINVALID_CMD',ctx);
  return {rolledBack:report.rolledBack,added:e.getInlineComponents().length-before};
 });
 assert.deepEqual(script,{rolledBack:true,added:0});

 // DEF-005/010: insert a mated pair, then read the workbook the button downloads.
 await engine(async()=>{
  const {createCatalogueLibrary}=await import('/data/catalogue/library.js'),{matingCatalogueRows}=await import('/core/engineering/catalogue-assembly-plan.js'),lib=createCatalogueLibrary(),e=window.__viewerShell.getRouteEngine();
  const flange=(await lib.loadFamily('FLANGE')).find(f=>f.subtype==='WN'&&f.size==='100'&&f.rating==='150'&&f.facing==='RF'),gasket=matingCatalogueRows(flange,await lib.loadFamily('GASKET'),'GASKET')[0];
  const id=e.createPolyline([{x:0,y:0,z:0},{x:4000,y:0,z:0}],{size:'100',rating:'150',odMm:114.3,wallThicknessMm:6.02},{routeId:'AUDIT'}),r=e.getRoutes().find(r=>r.id===id);
  await e.executePrepared([{type:'INSERT_PIPE_ATTACHMENT',payload:{id:'PAIR',component:'VALVE',routeId:id,segmentId:r.segments[0].id,stationMm:2000,assembly:{kind:'FLANGE_PAIR',flange,gasket,installedGasketMm:3}},meta:{}}]);
 });
 await page.locator('#hifi-btn-engineering-inventory').click();
 const mto=page.locator('dialog').filter({hasText:'Authored piping material and support inventory'}),excel=mto.getByRole('button',{name:'Download Excel (.xlsx)'});await excel.waitFor();
 const pending=page.waitForEvent('download');await excel.click();const download=await pending,book=await readFile(await download.path());
 assert.equal(download.suggestedFilename(),'piping-inventory.xlsx');assert.equal(book.subarray(0,2).toString(),'PK');assert.match(book.toString('utf8'),/>BOLT<[\s\S]*Bolts per set|Bolts per set[\s\S]*>BOLT</);
 await mto.getByRole('button',{name:'Close'}).click();

 // DEF-008: place a class 150 blind and a plug through the Diagnostics control.
 const endFitting=async(kind,prefix)=>{
  await page.locator('#hifi-btn-engineering-diagnostics').click();const dialog=page.locator('dialog.engineering-dialog--diagnostics'),control=dialog.locator('.engineering-end-fitting').first();await control.waitFor();
  await control.getByLabel('End fitting type').selectOption(kind);await page.waitForFunction(()=>document.querySelector('.engineering-end-fitting select[aria-label="End fitting catalogue record"]').options.length>1);
  const record=control.getByLabel('End fitting catalogue record'),length=control.getByLabel('End fitting length mm');
  let value=await record.inputValue();const automatic=Boolean(value);
  if(!value){value=await record.locator('option').nth(1).getAttribute('value');await record.selectOption(value);}
  assert.ok(value.startsWith(prefix),value);assert.ok(Number(await length.inputValue())>0);await control.getByRole('button',{name:'Place'}).click();
  await page.waitForFunction(id=>window.__viewerShell.getRouteEngine().getRoutes().some(r=>r.engineering?.some(e=>e.payload.catalogueRecordId===id)),value);
  await dialog.getByRole('button',{name:'Close',exact:true}).click();return {record:value,automatic};
 };
 const blind=await endFitting('BLIND','FLANGE|BLIND|NPS4|CL150');
 await engine(()=>window.__viewerShell.getRouteEngine().createPolyline([{x:0,y:3000,z:0},{x:1000,y:3000,z:0}],{size:'25',odMm:33.4,wallThicknessMm:3.38},{routeId:'SMALL'}));
 await engine(()=>{const e=window.__viewerShell.getRouteEngine();e.execute({type:'ROUTE_DELETE',payload:{routeId:'AUDIT'},meta:{}});});
 const plug=await endFitting('PLUG','FITTING|');

 // DEF-010 / DS-07: 500 components on a header with branches, elbows and valves.
 const scale=await engine(async()=>{
  const {createCatalogueLibrary}=await import('/data/catalogue/library.js'),{catalogueOccurrencePayload}=await import('/core/engineering/catalogue-authoring.js'),lib=createCatalogueLibrary(),e=window.__viewerShell.getRouteEngine();
  const valve=(await lib.loadFamily('VALVE')).find(v=>v.size==='100'&&v.rating==='150'&&v.faceToFaceMm>0&&v.faceToFaceMm<500&&!lib.hasConflict(v.id));
  e.replaceProject({model:{routes:[],components:[],guides:[]},selection:{ids:[]}});
  const spec={size:'100',odMm:114.3,wallThicknessMm:6.02,rating:'150'};let i=0;
  while(e.getDerivedComponents().length<500){
   const x=(i%20)*1500,y=Math.floor(i/20)*5000,id=e.createPolyline([{x,y,z:0},{x,y:y+3000,z:0},{x,y:y+3000,z:1500},{x:x+900,y:y+3000,z:1500}],spec,{routeId:'S'+i}),r=e.getRoutes().find(r=>r.id===id);
   if(i%2===0)await e.executePrepared([{type:'INSERT_PIPE_ATTACHMENT',payload:{...catalogueOccurrencePayload(valve),id:'V'+i,routeId:id,segmentId:r.segments[0].id,stationMm:1500},meta:{}}]);
   i++;
  }
  return {components:e.getDerivedComponents().length,routes:i};
 });
 await page.locator('#hifi-btn-mode-3d').click();
 await page.evaluate(()=>{const r=window.__viewerShell.renderer||window._sceneRenderer;r.fitAll();r.renderNow();});
 await page.waitForTimeout(1500);
 const canvas=await page.evaluate(()=>{const b=(window.__viewerShell.renderer||window._sceneRenderer)._renderer.domElement.getBoundingClientRect();return {x:b.x,y:b.y,w:b.width,h:b.height};});
 // Orbit through the camera controls' own update path and count presented frames.
 const frames=await page.evaluate(async()=>{
  const r=window.__viewerShell.renderer||window._sceneRenderer,times=[],camera=r._camera,target=r._controls.target.clone(),gl=r._renderer.getContext(),info=gl.getExtension('WEBGL_debug_renderer_info');
  let drawn=0;const original=r.renderNow;r.renderNow=function(...a){drawn++;return original.apply(this,a);};
  const start=performance.now();let last=start;
  while(performance.now()-start<6000){
   const offset=camera.position.clone().sub(target),a=.02,x=offset.x*Math.cos(a)-offset.z*Math.sin(a),z=offset.x*Math.sin(a)+offset.z*Math.cos(a);camera.position.set(target.x+x,camera.position.y,target.z+z);camera.lookAt(target);r._renderDirty=true;
   await new Promise(done=>requestAnimationFrame(done));gl.finish();const now=performance.now();times.push(now-last);last=now;
  }
  r.renderNow=original;return {times,drawn,elapsed:performance.now()-start,gpu:info?gl.getParameter(info.UNMASKED_RENDERER_WEBGL):'unknown'};
 });
 // Real pointer clicks on projected component centres, timed to the selection callback.
 const targets=await page.evaluate(()=>{
  const r=window.__viewerShell.renderer||window._sceneRenderer,b=r._renderer.domElement.getBoundingClientRect(),out=[];r._camera.updateMatrixWorld();
  const pipes=window.__viewerShell.getRouteEngine().getDerivedComponents().filter(c=>c.type==='PIPE');
  for(let i=0;i<pipes.length&&out.length<12;i+=17){const g=pipes[i].geometry,p=r._camera.position.clone().set((g.ep1.x+g.ep2.x)/2000,(g.ep1.z+g.ep2.z)/2000,-(g.ep1.y+g.ep2.y)/2000).project(r._camera),x=b.x+(p.x+1)*b.width/2,y=b.y+(1-p.y)*b.height/2;
   if(document.elementFromPoint(x,y)===r._renderer.domElement&&r.pick(p.x,p.y,{pixelTolerance:8}))out.push({x,y});}
  return out;
 });
 assert.ok(targets.length>=5,'enough visible targets: '+targets.length);
 await page.evaluate(async()=>{const {on}=await import('/core/event-bus.js');window.__pickLag=[];let down=0;addEventListener('pointerup',()=>{down=performance.now();},true);on?.('component-selected',p=>{if(down&&p?.id){window.__pickLag.push(performance.now()-down);down=0;}});window.__pickBus=Boolean(on);});
 for(const t of targets){await page.mouse.click(t.x,t.y);await page.waitForTimeout(60);}
 const lag=await page.evaluate(()=>({bus:window.__pickBus,values:window.__pickLag}));
 const round=v=>Number(v.toFixed(1)),result={script,blind,plug,scale:{...scale,viewport:canvas.w+'x'+canvas.h,gpu:frames.gpu,fps:round(1000*frames.times.length/frames.elapsed),framesDrawn:frames.drawn,frameMsP50:round(percentile(frames.times,.5)),frameMsP95:round(percentile(frames.times,.95)),selections:lag.values.length,selectMsP50:lag.values.length?round(percentile(lag.values,.5)):null,selectMsMax:lag.values.length?round(Math.max(...lag.values)):null},errors};
 console.log('AUDIT_FIXES_BROWSER '+JSON.stringify(result));
 assert.ok(lag.bus,'selection event available');assert.ok(lag.values.length>=5,'clicks selected components');assert.equal(errors.length,0,errors.join('; '));
 if(process.argv.includes('--enforce-budget')){assert.ok(result.scale.fps>=30,'30 FPS budget');assert.ok(result.scale.selectMsMax<150,'150 ms selection budget');}
}finally{await browser?.close();server.close();}
