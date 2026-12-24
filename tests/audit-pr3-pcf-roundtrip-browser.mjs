// Chromium qualification of the real format/route modules; --full-app also
// exercises the viewer's actual Open PCF entry point and project replacement.
import {discardUnsavedWork} from './unsaved-work-answer.mjs';
import {throughMenus} from './menu-clicks.mjs';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve,relative,isAbsolute,extname} from 'node:path';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const root=process.cwd(),full=process.argv.includes('--full-app');
const html='<!doctype html><html><head><meta charset="utf-8"><link rel="icon" href="data:,"><script type="importmap">{"imports":{"three":"/node_modules/three/build/three.module.js","three/addons/":"/node_modules/three/examples/jsm/"}}</script></head><body><div id="canvas" style="position:relative;width:1000px;height:720px"></div></body></html>';
const server=createServer(async(req,res)=>{
 try{
  const url=new URL(req.url,'http://localhost');if(url.pathname==='/'){res.setHeader('Content-Type','text/html');res.end(html);return;}
  const file=resolve(root,decodeURIComponent(url.pathname.slice(1))),rel=relative(root,file);
  if(rel.startsWith('..')||isAbsolute(rel))throw Error('outside fixture root');
  let data=await readFile(file);
  if(url.pathname==='/index.html'){
   // CI uses the prepared repository-local vendor dependencies, not a CDN.
   const source=data.toString(),match=source.match(/<script type="importmap">([\s\S]*?)<\/script>/);
   if(match){const map=JSON.parse(match[1]);map.imports.three='/node_modules/three/build/three.module.js';map.imports['three/addons/']='/node_modules/three/examples/jsm/';data=source.replace(match[0],'<script type="importmap">'+JSON.stringify(map)+'</script>');}
  }
  res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.json':'application/json','.css':'text/css','.wasm':'application/wasm','.svg':'image/svg+xml'})[extname(file)]||'application/octet-stream');
  res.end(data);
 }catch{res.statusCode=404;res.end('Not found');}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
let browser;
try{
 browser=await throughMenus(chromium).launch({headless:true,...(process.env.CHROMIUM_EXECUTABLE_PATH?{executablePath:process.env.CHROMIUM_EXECUTABLE_PATH}:{}),args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage']});
 const page=await browser.newPage({viewport:{width:1100,height:800}}),errors=[];
 page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
 page.on('response',r=>{if(r.status()>=400&&!r.url().endsWith('/favicon.ico'))errors.push(r.status()+' '+r.url());});
 page.on('dialog',d=>d.accept());await discardUnsavedWork(page);
 const address='http://127.0.0.1:'+server.address().port;
 await page.goto(address+(full?'/index.html':'/'));
 if(full)await page.waitForFunction(()=>Boolean(window.__viewerShell?.getRouteEngine?.()),null,{timeout:120000});
 const evidence=await page.evaluate(async(full)=>{
  const {createRouteEngine}=await import('/editor/route-engine.js'),{parsePcf}=await import('/domains/piping/parser.js'),{pcfComponentsToCeg}=await import('/formats/pcf/pcf-to-ceg.js'),{serializeEngineeringPcf,serializeEngineeringPcfFile}=await import('/formats/engineering/export-pcf.js'),{readEditablePcfProject}=await import('/formats/pcf/editable-pcf-project.js'),{SceneRenderer}=await import('/js/renderer/scene-renderer.js'),{buildMesh,buildLabel}=await import('/domains/piping/geometry-builder.js');
  const require=(b,m)=>{if(!b)throw Error(m);},log={info(){},warn(){},error(...args){throw Error(JSON.stringify(args));},count(){return 0;}};
  const engine=full?window.__viewerShell.getRouteEngine():createRouteEngine(),renderer=full?window.__viewerShell.renderer:new SceneRenderer(document.querySelector('#canvas'));
  const external='ISOGEN-FILES\nUNITS-CO-ORDS MM\nPIPELINE-REFERENCE EXTERNAL\nMESSAGE-SQUARE\n    NOTE BEFORE PIPE1\nPIPE\n    END-POINT 10 20 30 100\n    END-POINT 1010 20 30 100\n';
  const components=parsePcf(external,log),graph=pcfComponentsToCeg(components).graph;
  require(components[0].metadata.squareText==='NOTE BEFORE PIPE1','source annotation lost');
  require(components[0].geometry.origin===null,'synthetic annotation coordinate');
  if(full)await window.__viewerShell.openTextModel(external,'external.pcf');
  else engine.setReference({kind:'pcf',name:'external.pcf',components,graph});
  if(!full)renderer.loadComponents(components,{name:'piping',buildMesh,buildLabel,buildSymbol:()=>null},true);
  const label=buildLabel(components[0]);require(label?.element?.textContent==='NOTE BEFORE PIPE1','annotation did not render');
  try{
   engine.createPolyline([{x:2000,y:100,z:200},{x:5000,y:100,z:200},{x:5000,y:2100,z:200}],{size:'NPS4',odMm:114.3,wallThicknessMm:6.02});
   const model=engine.getState().model,route=model.routes[0],source=model.reference;
   const snapshot={model,sourceComponents:source.components,sourceGraph:source.graph};
   const first=serializeEngineeringPcf(snapshot),bytes=serializeEngineeringPcfFile(snapshot,1,{parts:true});require(await new Blob(bytes.fileParts).text()===first.text,'chunk/preview bytes differ');
   let text=first.text;
   for(let i=0;i<3;i++){
    const native=parsePcf(text,log),nativeGraph=pcfComponentsToCeg(native).graph;
    if(full)await window.__viewerShell.openTextModel(text,'authored.pcf');
    else{const restored=readEditablePcfProject(text,nativeGraph,'authored.pcf');require(restored.project,restored.warnings.join(';'));engine.replaceProject(restored.project);}
    const current=engine.getState().model,ref=current.reference;require(current.routes.length===1&&current.routes[0].id===route.id,'editable route identity lost');
    require(current.routes[0].segments.length===2&&ref.components.length===2,'model/reference duplicated');
    text=serializeEngineeringPcf({model:current,sourceGraph:ref.graph,sourceComponents:ref.components}).text;require(text===first.text,'round trip changed bytes');
   }
   const r=engine.getRoutes()[0],n=r.nodes[0];await engine.executeAsync({type:'ROUTE_NODE_MOVE',payload:{routeId:r.id,nodeId:n.id,absolute:{x:n.x-100,y:n.y,z:n.z}}});require(engine.getRoutes()[0].nodes[0].x===n.x-100,'restored route is not editable');
   require(await engine.undoAsync(),'undo missing');const current=engine.getState().model;require(serializeEngineeringPcf({model:current,sourceGraph:current.reference.graph,sourceComponents:current.reference.components}).text===first.text,'undo changed round-trip bytes');
   return {cycles:3,routeIdPreserved:true,editable:true,referenceCount:2,annotation:'NOTE BEFORE PIPE1',identicalBytes:true,fullViewer:full};
  }finally{if(!full){renderer.dispose();engine.dispose();}}
 },full);
 assert.deepEqual(errors,[]);console.log('PR3_BROWSER_QUALIFICATION '+JSON.stringify({...evidence,errors,browser:browser.version()}));
}finally{await browser?.close();await new Promise(r=>server.close(r));}
