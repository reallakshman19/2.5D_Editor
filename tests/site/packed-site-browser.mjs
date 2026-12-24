/**
 * The packed site must behave exactly like the unpacked source, start without any
 * outside server, open offline on a later visit and offer new versions safely.
 *   node tests/site/packed-site-browser.mjs --site _site [--source .]
 */
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync,cpSync,mkdtempSync,rmSync} from 'node:fs';
import http from 'node:http';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import * as esbuild from 'esbuild';
import {chromium} from '@playwright/test';

const arg=(name,fallback)=>{const i=process.argv.indexOf(name);return path.resolve(i<0?fallback:process.argv[i+1]);};
const repo=fileURLToPath(new URL('../../',import.meta.url)),source=arg('--source',repo),site=arg('--site','_site'),BASE='/cad-editor/';
const frame=path.join(repo,'tests/fixtures/steel/portal-frame.eng25d');
const MIME={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.wasm':'application/wasm'};
const parser=(await esbuild.build({stdin:{contents:"import D from 'dxf-parser';export default D?.default??D;",resolveDir:repo},bundle:true,format:'esm',write:false})).outputFiles[0].text;
const page0=readFileSync(path.join(source,'index.html'),'utf8').replaceAll('https://esm.sh/three@0.160.0/examples/jsm/',BASE+'__three/examples/jsm/').replaceAll('"https://esm.sh/three@0.160.0"',`"${BASE}__three/build/three.module.js"`).replaceAll('https://esm.sh/dxf-parser@1.1.2',BASE+'__dxf.js');
function serve(root,unpacked){
 const asked=[],state={down:false,root};
 const server=http.createServer((q,r)=>{
  const name=decodeURIComponent(new URL(q.url,'http://x').pathname);asked.push(name);if(state.down){q.socket.destroy();return;}
  const file=name.startsWith(BASE)?name.slice(BASE.length)||'index.html':null;
  try{const body=file===null?null:unpacked&&file==='index.html'?page0:unpacked&&file==='__dxf.js'?parser:readFileSync(unpacked&&file.startsWith('__three/')?path.join(repo,'node_modules/three',file.slice(8)):path.join(state.root,file));if(body===null)throw 0;
   r.writeHead(200,{'content-type':MIME[path.extname(file)]||'application/octet-stream','cache-control':'max-age=600'});r.end(body);}catch{r.writeHead(404);r.end();}
 });
 return new Promise(done=>server.listen(0,'127.0.0.1',()=>done({asked,state,url:`http://127.0.0.1:${server.address().port}${BASE}`,close:()=>server.close()})));
}
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-proxy-server','--host-resolver-rules=MAP * 127.0.0.1:9,EXCLUDE 127.0.0.1']});
const ready=page=>page.waitForFunction(()=>Boolean(window.__viewerShell?.getRouteEngine?.()),null,{timeout:30000});
const md5=bytes=>createHash('md5').update(bytes).digest('hex');
const picture=async page=>{await page.mouse.move(2,2);await page.waitForTimeout(500);return (await page.locator('#hifi-viewer-stage canvas').first().screenshot()).toString('base64');};
// Software drawing varies by a level or two between runs of the same page.
const samePicture=(page,a,b)=>page.evaluate(async list=>{const [x,y]=await Promise.all(list.map(async s=>{const i=await createImageBitmap(await (await fetch('data:image/png;base64,'+s)).blob()),c=new OffscreenCanvas(i.width,i.height).getContext('2d');c.drawImage(i,0,0);return c.getImageData(0,0,i.width,i.height);}));
 if(x.width!==y.width||x.height!==y.height)return 255;let most=0;for(let i=0;i<x.data.length;i++)most=Math.max(most,Math.abs(x.data[i]-y.data[i]));return most;},[a,b]);
async function journey(url){
 const context=await browser.newContext({viewport:{width:1440,height:900},acceptDownloads:true}),page=await context.newPage(),errors=[],workers=new Set();
 page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());page.on('worker',w=>workers.add(path.basename(new URL(w.url()).pathname).replace(/(-[A-Z0-9]{8})?\.js$/,'')));
 await page.goto(url);await ready(page);
 const input=await page.evaluate(()=>[...document.querySelectorAll('input[type=file]')].find(i=>/eng25d/.test(i.accept)).id);
 await page.setInputFiles('#'+input,frame);await page.waitForFunction(()=>window.__viewerShell.getRouteEngine().getState().model.routes.length===11);await page.waitForTimeout(600);
 const out={model:md5(await page.evaluate(()=>JSON.stringify(window.__viewerShell.getRouteEngine().getState().model)))};
 await page.click('#hifi-btn-mode-3d');out.solid=await picture(page);
 const download=async id=>{const [d]=await Promise.all([page.waitForEvent('download',{timeout:15000}),page.evaluate(id=>document.getElementById(id).click(),id)]);return readFileSync(await d.path(),'utf8').replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g,'TIME');};
 out.project=md5(await download('hifi-btn-project-save'));out.uxml=md5(await download('hifi-btn-export-uxml'));
 out.catalogue=await page.evaluate(async base=>(await fetch(new URL('data/catalogue/snapshot/manifest.json',base))).ok,url);
 await page.evaluate(()=>document.getElementById('hifi-btn-new-dxf').click());await page.waitForFunction(()=>window.__cadCoordinator?.session?.hasDocument?.());
 const line=page.locator('#hifi-cad-cmdbar input').first();await line.fill('LINE 0,0 1000,500');await line.press('Enter');await page.waitForFunction(()=>window.__cadCoordinator.session.document.entities.length===1);
 out.drawing=await picture(page);out.workers=[...workers].sort().join();
 const redraws=await page.evaluate(async()=>{const r=window._sceneRenderer,draw=r.renderNow;await new Promise(f=>setTimeout(f,1500));let n=0;r.renderNow=function(...a){n++;return draw.apply(this,a);};await new Promise(f=>setTimeout(f,1000));delete r.renderNow;return n;});
 assert.deepEqual(errors,[]);assert.equal(redraws,0,'the canvas must rest when nothing changes');await context.close();return out;
}
const raw=await serve(source,true),packed=await serve(site,false);let next;
try{
 const [a,b]=await Promise.all([journey(raw.url),journey(packed.url)]),blank=await browser.newPage();
 for(const view of ['solid','drawing']){const most=await samePicture(blank,a[view],b[view]);assert.ok(most<=4,`${view} picture differs by ${most} of 255 levels`);delete a[view];delete b[view];}
 await blank.close();assert.deepEqual(b,a);assert.match(b.workers,/document-worker/);console.log('ok - packed and unpacked give the same model, pictures and files',JSON.stringify(b.workers));
 const context=await browser.newContext(),page=await context.newPage();await page.goto(packed.url);await ready(page);await page.waitForFunction(()=>navigator.serviceWorker.controller,null,{timeout:30000});
 packed.state.down=true;packed.asked.length=0;await page.goto(packed.url);await ready(page);assert.equal(packed.asked.filter(f=>!/sw\.js$/.test(f)).length,0);console.log('ok - a later visit opens offline without asking the server');
 // A second version with one changed file.
 next=mkdtempSync(path.join(tmpdir(),'packed-site-'));cpSync(site,next,{recursive:true});
 const html=readFileSync(path.join(next,'index.html'),'utf8');writeFileSync(path.join(next,'index.html'),html.replace('<title>','<title>New '));writeFileSync(path.join(next,'sw.js'),readFileSync(path.join(next,'sw.js'),'utf8').replace(/"version":"[^"]+"/,'"version":"second"'));
 packed.state.root=next;packed.state.down=false;packed.asked.length=0;await page.goto(packed.url);await ready(page);
 await page.waitForSelector('#hifi-update-ready',{timeout:30000});assert.ok(!(await page.title()).startsWith('New'),'the open page is never replaced by itself');
 assert.equal(packed.asked.filter(f=>/\/(a|w)\/.*\.js$/.test(f)).length,0,'unchanged files are not downloaded again');
 await Promise.all([page.waitForNavigation(),page.click('#hifi-update-ready button')]);await ready(page);assert.ok((await page.title()).startsWith('New'));console.log('ok - a new version is offered and used after Reload');
}finally{await browser.close();raw.close();packed.close();if(next)rmSync(next,{recursive:true,force:true});}
