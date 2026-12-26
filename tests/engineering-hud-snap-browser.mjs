// Deterministic headless Chromium qualification of the production renderer,
// HUD mousemove/click path and coordinate readout. No catalogue/network data.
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
  const THREE=await import('three'),{SceneRenderer}=await import('/js/renderer/scene-renderer.js');
  const {createHudOrchestrator}=await import('/hud/hud-orchestrator.js');
  const {initViewerUiBindings}=await import('/js/ui/viewer-ui-bindings.js'),{createViewerUiStore}=await import('/js/ui/viewer-ui-state.js');
  const {sceneXYZ,modelPoint}=await import('/core/engineering/scene-axes.js');
  const {pickCursorModelPoint}=await import('/js/renderer/cad-camera-fit.js');
  const {buildMesh,buildLabel}=await import('/domains/piping/geometry-builder.js');
  const {buildSupportSymbol}=await import('/domains/piping/symbol-library.js');
  const {createRouteEngine}=await import('/editor/route-engine.js');
  const container=document.getElementById('canvas'),renderer=new SceneRenderer(container);
  const engine=createRouteEngine(),p=(x,y,z)=>({x,y,z});
  engine.createPolyline([p(-4000,0,0),p(4000,0,0)],{size:'100',schedule:'40'});
  engine.createPolyline([p(0,4000,0),p(0,4000,6000)],{size:'100',schedule:'40'});
  const rows=engine.getDerivedComponents(),domain={name:'piping',buildMesh,buildLabel,buildSymbol:c=>c.type==='SUPPORT'?buildSupportSymbol(c):null};
  renderer.loadComponents(rows,domain,true);
  // An idle route adapter exposes exactly the actual authored projection, without
  // preselecting a route's endpoint as the start of the HUD line.
  const adapter={getDerivedComponents:()=>engine.getDerivedComponents(),getRoutes:()=>engine.getRoutes(),getState:()=>engine.getState(),
   getActiveRoute:()=>null,getProjectDefaults:()=>({size:'100'})};
  const hud=createHudOrchestrator({container,shellApi:{renderer,getRouteEngine:()=>adapter},isCadActive:()=>false});
  const canvas=renderer._renderer.domElement,snap=hud.getSnapController(),results=[];
  const require=(b,m)=>{if(!b)throw Error(m);};
  const same=(a,b)=>a&&Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)<1e-6;
  function dispatch(type,p,offset){
   renderer._camera.updateMatrixWorld(true);
   const q=renderer.projectWorldToNdc(...sceneXYZ(p.x,p.y,p.z),true),rect=canvas.getBoundingClientRect();
   const clientX=rect.left+(q.x+1)*rect.width/2+offset,clientY=rect.top+(1-q.y)*rect.height/2;
   canvas.dispatchEvent(new MouseEvent(type,{bubbles:true,clientX,clientY,button:0,buttons:type==='click'?0:0}));
  }
  try{
   for(const [profile,preset] of [['draft2d','plan'],['stick','front'],['3d','iso-ne']]){
    renderer.applyVisualProfile(profile);renderer.setView(preset);
    for(const zoom of [.1,.25,.5,1,2,8])for(const [mode,target] of [['END',p(4000,0,0)],['MID',p(0,0,0)]]){
     renderer.setView(preset);renderer._camera.zoom=zoom;
     const focus=new THREE.Vector3(...sceneXYZ(target.x,target.y,target.z)),delta=renderer._camera.position.clone().sub(renderer._controls.target);
     renderer._controls.target.copy(focus);renderer._camera.position.copy(focus).add(delta);renderer._camera.lookAt(focus);renderer._camera.updateProjectionMatrix();
     hud.cancel();hud.showLineMode();snap.activeModes=[mode];
     dispatch('mousemove',target,7);
     require(snap.lastCandidate?.mode===mode,profile+'/'+zoom+' did not snap '+JSON.stringify(snap.lastCandidate));
     require(same(snap.lastCandidate.point,target),'Incorrect source endpoint');
     require(same(modelPoint(renderer._snapOverlay._markerMesh.position),target),'Incorrect glyph position');
     dispatch('click',target,7);
     require(same(hud.getState().draft.anchorPoint,target),'Actual HUD pointer committed a different point');
     results.push({profile,zoom,mode,point:hud.getState().draft.anchorPoint});
    }
   }
   // A real generated vertical PIPE must snap above the unmodified XY construction plane.
   renderer.setView('iso-ne');renderer._camera.zoom=1;renderer._camera.updateProjectionMatrix();
   for(const [mode,target] of [['END',p(0,4000,6000)],['MID',p(0,4000,3000)]]){
    hud.cancel();hud.showLineMode();snap.activeModes=[mode];dispatch('mousemove',target,0);
    require(snap.lastCandidate?.mode===mode&&same(snap.lastCandidate.point,target),'Vertical source snap failed');
    dispatch('click',target,0);require(same(hud.getState().draft.anchorPoint,target),'Vertical source click failed');
   }
   // Modify-tool raycast stays in editable source geometry and uses CSS pixel distance.
   let pickOptions;const originalPick=renderer.pick;
   try{renderer.pick=(_x,_y,opts)=>{pickOptions=opts;return null;};hud.activateModifyTool('BREAK');dispatch('click',p(0,0,0),0);
     require(pickOptions?.includeGlbReference===false&&pickOptions.pixelTolerance===snap.tolerancePx,'HUD raycast policy not forwarded');}
   finally{renderer.pick=originalPick;hud.cancel();}
   for(const preset of ['plan','front','right']){
    renderer.setView(preset);const plane=renderer.constructionPlaneForView();
    for(const profile of ['draft2d','stick','3d','draft2d']){
     renderer.applyVisualProfile(profile);
     require(renderer._activeViewPreset===preset&&renderer.constructionPlaneForView()===plane,'Working plane reset across '+profile);
    }
   }
   renderer.applyVisualProfile('3d');renderer.setView('front');renderer._camera.updateMatrixWorld(true);
   const expected=modelPoint(renderer._controls.target),reported=pickCursorModelPoint(renderer,0,0,true);
   require(same(reported,expected),'Solid cursor readout not PCF mm');
   const store=createViewerUiStore(),calls=[];
   const bindings=initViewerUiBindings({store,onModeChange:m=>calls.push(m),onToggleLineDiagram:b=>calls.push(b)});
   try{document.getElementById('hifi-btn-toggle-stick').click();require(calls.length===1&&calls[0]==='stick','Duplicate line diagram action '+JSON.stringify(calls));}
   finally{bindings.destroy();}
   return {pointerProbes:results.length,results,planeTransitions:12,verticalProbes:2,coordinate:reported,lineToggleCalls:calls.length};
  }finally{hud.destroy();renderer.dispose();engine.dispose?.();}
 });
 assert.equal(result.pointerProbes,36);assert.deepEqual(errors,[]);console.log('PR1_BROWSER_QUALIFICATION '+JSON.stringify({...result,errors,browser:browser.version()}));
}finally{await browser?.close();await new Promise(r=>server.close(r));}
