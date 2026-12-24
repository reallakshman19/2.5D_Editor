// Deterministic headless Chromium qualification of the production renderer,
// HUD typed line transactions and physical export geometry.
import {createServer} from 'node:http';
import {throughMenus} from './menu-clicks.mjs';
import {readFile} from 'node:fs/promises';
import {resolve,relative,isAbsolute,extname} from 'node:path';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const root=process.cwd();
const html=`<!doctype html><html><head><meta charset="utf-8"><link rel="icon" href="data:,"><script type="importmap">{"imports":{"three":"/node_modules/three/build/three.module.js","three/addons/":"/node_modules/three/examples/jsm/"}}</script></head><body style="margin:0"><div id="canvas" style="position:relative;width:1000px;height:720px;"></div><button id="hifi-btn-toggle-stick" type="button">Line diagram</button><span id="hifi-snap-target"></span><span id="hifi-cursor-coord"></span></body></html>`;
const server=createServer(async(req,res)=>{
 try{
  const url=new URL(req.url,'http://localhost');if(url.pathname==='/'){res.setHeader('Content-Type','text/html');res.end(html);return;}
  const f=resolve(root,decodeURIComponent(url.pathname.slice(1))),rel=relative(root,f);
  if(rel.startsWith('..')||isAbsolute(rel))throw Error('outside fixture root');
  res.setHeader('Content-Type',({'.js':'text/javascript','.mjs':'text/javascript','.json':'application/json','.wasm':'application/wasm'})[extname(f)]||'application/octet-stream');
  res.end(await readFile(f));
 }catch{res.statusCode=404;res.end('Not found');}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
let browser;
try{
 browser=await throughMenus(chromium).launch({headless:true,...(process.env.CHROMIUM_EXECUTABLE_PATH?{executablePath:process.env.CHROMIUM_EXECUTABLE_PATH}:{}),args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage']});
 const page=await browser.newPage({viewport:{width:1100,height:800}}),errors=[];
 page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
 page.on('response',r=>{if(r.status()>=400)errors.push(r.status()+' '+r.url());});
 await page.goto('http://127.0.0.1:'+server.address().port);
 const result=await page.evaluate(async()=>{
   const {SceneRenderer}=await import('/js/renderer/scene-renderer.js');
   const {createHudOrchestrator}=await import('/hud/hud-orchestrator.js');
   const {createRouteEngine}=await import('/editor/route-engine.js');
   const {buildMesh,buildLabel}=await import('/domains/piping/geometry-builder.js');
   const {buildEngineeringExportGraph}=await import('/formats/engineering/export-graph.js');
   const {writeEngineeringPcf}=await import('/formats/pcf/engineering-pcf-writer.js');
   const {commitPreparedLine}=await import('/hud/prepared-route-actions.js');
   const container=document.getElementById('canvas'),renderer=new SceneRenderer(container);
   const engine=createRouteEngine(),api={renderer,getRouteEngine:()=>engine};
   const hud=createHudOrchestrator({container,shellApi:api,isCadActive:()=>false});
   const domain={name:'piping',buildMesh,buildLabel,buildSymbol:()=>null};
   const require=(b,m)=>{if(!b)throw Error(m);};
   const count=(text,t)=>text.split('\n').filter(l=>l===t).length;
   const pc=()=>writeEngineeringPcf(buildEngineeringExportGraph({model:engine.getState().model}));
   const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
   const profiles=[];
   try{
    hud.showLineMode();require(hud.getState().draft.cornerMode==='manual','default changed');
    for(const text of ['0,0,0','3000,0,0','5000,0,0','5000,2000,0']){
      const result=await hud.submitTypedPoint(text);require(result?.ok&&!hud.getState().errors.length,JSON.stringify(hud.getState().errors));
    }
    const r=engine.getRoutes()[0],rows=engine.getDerivedComponents(),e=rows.find(c=>c.type==='ELBOW');
    require(r.segments.length===2,'collinear append did not collapse');require(r.nodes.length===3,'extra intermediate node');
    require(count(pc().text,'PIPE')===2&&count(pc().text,'ELBOW')===0,'physical PCF preview leak');
    require(pc().warnings.length>0,'missing sharp corner warning');
    for(const [profile,view] of [['draft2d','plan'],['stick','front'],['3d','iso-ne']]){
     renderer.applyVisualProfile(profile);renderer.setView(view);renderer.loadComponents(rows,domain,true);
     // Every view shows a bend there, and both pipes end at it. The part itself still has no shape of its own.
     const drawn=profile==='3d'?[...renderer._meshIndex.values()].some(c=>c.id===e.id):renderer._pipeBatches.entries.has(e.id);
     const curve=renderer._corners.shown(e).geometry,ends=rows.filter(c=>c.type==='PIPE').map(c=>renderer._corners.shown(c).geometry);
     require(drawn&&curve.bendRadiusMm>0,'the corner is not shown as a bend in '+profile);
     require(dist(ends[0].ep2,curve.ep1)<1e-8&&dist(ends[1].ep1,curve.ep2)<1e-8,'pipes do not end at the shown bend');
     require(!buildMesh(e,'NavisDark',{visualProfile:profile}),'geometry builder leaked preview');
     profiles.push(profile);
    }
    hud.cancel();
    const physical=createRouteEngine(),p=(x,y,z=0)=>({x,y,z});
    try {
     const spec={size:'NPS4',odMm:114.3,wallThicknessMm:6.02};physical.createPolyline([p(0,0),p(3000,0)],spec);
     const route=physical.getRoutes()[0],record={id:'qualified-fixture',source:'fixture/ELBOW.csv',angle:90,centerToEnd:152.4,odMm:114.3,wallThicknessMm:6.02,size:'NPS4'};
     await commitPreparedLine({draft:{routeId:route.id,anchorPoint:p(3000,0),commandText:'Y2000',cornerMode:'catalogue'}},{getRouteEngine:()=>physical,prepareCatalogue:async()=>{},resolveComponent:()=>({ok:true,source:'pipe-component-data',resolved:record})},()=>true);
     const resolved=physical.getDerivedComponents(),elbow=resolved.find(c=>c.type==='ELBOW'),pipes=resolved.filter(c=>c.type==='PIPE');
     const gaps=[dist(pipes[0].geometry.ep2,elbow.geometry.ep1),dist(pipes[1].geometry.ep1,elbow.geometry.ep2)];
     require(gaps.every(g=>g<1e-8),'catalogue tangents disconnected');
     renderer.applyVisualProfile('3d');renderer.loadComponents(resolved,domain,true);
     require([...renderer._meshIndex.values()].some(c=>c.id===elbow.id),'physical elbow absent');
     const exported=writeEngineeringPcf(buildEngineeringExportGraph({model:physical.getState().model}));
     require(count(exported.text,'ELBOW')===1,'physical elbow missing from PCF');
     return {manualPipes:r.segments.length,manualElbows:0,profiles,catalogueGapInMm:gaps[0],catalogueGapOutMm:gaps[1],catalogueElbows:1};
    }finally{physical.dispose?.();}
   }finally{hud.destroy();renderer.dispose();engine.dispose?.();}
 });
 assert.equal(result.manualPipes,2);assert.equal(result.manualElbows,0);assert.equal(result.catalogueElbows,1);assert.equal(result.profiles.length,3);assert.deepEqual(errors,[]);console.log('PR2_BROWSER_QUALIFICATION '+JSON.stringify({...result,errors,browser:browser.version()}));
}finally{await browser?.close();await new Promise(r=>server.close(r));}
