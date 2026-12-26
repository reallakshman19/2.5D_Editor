// Shared by the site journeys: serves the packed site or the unpacked source, blocks every
// outside server and opens Chromium.
import {readFileSync} from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import * as esbuild from 'esbuild';
import {chromium} from '@playwright/test';
import {throughMenus} from '../menu-clicks.mjs';

export const repo=fileURLToPath(new URL('../../',import.meta.url)),BASE='/cad-editor/';
export const frame=path.join(repo,'tests/fixtures/steel/portal-frame.solidplan');
export const option=(name,fallback)=>{const i=process.argv.indexOf(name);return i<0?fallback&&path.resolve(fallback):path.resolve(process.argv[i+1]);};
const MIME={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.wasm':'application/wasm'};
export async function serve(root,{unpacked=false}={}){
 let page=null,parser=null;
 if(unpacked){
  parser=(await esbuild.build({stdin:{contents:"import D from 'dxf-parser';export default D?.default??D;",resolveDir:repo},bundle:true,format:'esm',write:false})).outputFiles[0].text;
  page=readFileSync(path.join(root,'index.html'),'utf8').replaceAll('https://esm.sh/three@0.160.0/examples/jsm/',BASE+'__three/examples/jsm/').replaceAll('"https://esm.sh/three@0.160.0"',`"${BASE}__three/build/three.module.js"`).replaceAll('https://esm.sh/dxf-parser@1.1.2',BASE+'__dxf.js');
 }
 const asked=[],state={down:false,root};
 const read=file=>unpacked&&file==='index.html'?page:unpacked&&file==='__dxf.js'?parser:unpacked&&file.startsWith('__three/')?readFileSync(path.join(repo,'node_modules/three',file.slice(8))):readFileSync(path.join(state.root,file));
 const server=http.createServer((q,r)=>{
  const name=decodeURIComponent(new URL(q.url,'http://x').pathname);asked.push(name);if(state.down){q.socket.destroy();return;}
  try{if(!name.startsWith(BASE)||name.includes('..'))throw 0;const file=name.slice(BASE.length)||'index.html',body=read(file);r.writeHead(200,{'content-type':MIME[path.extname(file)]||'application/octet-stream','cache-control':'max-age=600'});r.end(body);}catch{r.writeHead(404);r.end();}
 });
 await new Promise(done=>server.listen(0,'127.0.0.1',done));
 return {asked,state,url:`http://127.0.0.1:${server.address().port}${BASE}`,close:()=>server.close()};
}
export async function qualificationSite(root){
 const index=process.argv.indexOf('--deployed-url');
 if(index<0)return serve(root);
 const url=new URL(process.argv[index+1]);
 if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash||!url.pathname.endsWith('/')){
  throw Error('Use the HTTPS deployed site URL with a trailing slash');
 }
 return {url:url.href,deployed:true,close(){}};
}
export function qualificationRequest(site,denied,route){
 const request=route.request(),url=new URL(request.url()),base=new URL(site.url);
 if(url.origin===base.origin&&url.pathname.startsWith(base.pathname)&&['GET','HEAD'].includes(request.method()))return route.continue();
 if(url.origin!=='https://fonts.googleapis.com'||request.resourceType()!=='stylesheet')denied.push(request.method()+' '+url.origin+url.pathname);
 return route.abort();
}
export const openBrowser=({plain=false,downloadsPath,deployed=false}={})=>(plain?chromium:throughMenus(chromium)).launch({executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,downloadsPath,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader',...(deployed?[]:['--no-proxy-server','--host-resolver-rules=MAP * 127.0.0.1:9,EXCLUDE 127.0.0.1'])]});
export const ready=page=>page.waitForFunction(()=>Boolean(window.__viewerShell?.getRouteEngine?.()),null,{timeout:30000});
export async function openEditor(browser,url,{width=1440,height=900,deviceScaleFactor=1,filePickers=false}={}){
 const context=await browser.newContext({viewport:{width,height},deviceScaleFactor,filePickers,acceptDownloads:true}),page=await context.newPage(),errors=[],dialogs=[];
 page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>{dialogs.push(d.message());d.accept();});
 await page.goto(url);await ready(page);return {context,page,errors,dialogs};
}
export async function openProject(page,file=frame,routes=11){
 const input=await page.evaluate(()=>document.getElementById('hifi-input-project').id);
 await page.setInputFiles('#'+input,file);await page.waitForFunction(n=>window.__viewerShell.getRouteEngine().getState().model.routes.length===n,routes);await page.waitForTimeout(500);
}
/** Clicks by id, also when the button sits in a closed menu, and returns the downloaded file. */
export async function download(page,id){
 const [d]=await Promise.all([page.waitForEvent('download',{timeout:20000}),page.evaluate(id=>document.getElementById(id).click(),id)]);
 return {name:d.suggestedFilename(),bytes:readFileSync(await d.path())};
}
export function readGlb(bytes){
 const length=bytes.readUInt32LE(12),json=JSON.parse(bytes.subarray(20,20+length).toString('utf8')),bin=bytes.subarray(28+length);
 return {json,bin};
}
export async function drawLine(page,text='LINE 0,0 1000,500'){
 const before=await page.evaluate(()=>window.__cadCoordinator.session.document?.entities.length??0),line=page.locator('#hifi-cad-cmdbar input').first();
 await line.fill(text);await line.press('Enter');await page.waitForFunction(n=>window.__cadCoordinator.session.document?.entities.length===n+1,before);
}
