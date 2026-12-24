/**
 * The packed site must behave exactly like the unpacked source, start without any
 * outside server, open offline on a later visit and offer new versions safely.
 *   node tests/site/packed-site-browser.mjs --site _site [--source .]
 */
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync,cpSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {drawLine,download,openBrowser,openEditor,openProject,option,ready,repo,serve} from './harness.mjs';

const source=option('--source',repo),site=option('--site','_site'),browser=await openBrowser();
const md5=bytes=>createHash('md5').update(bytes).digest('hex');
const picture=async page=>{await page.mouse.move(2,2);await page.waitForTimeout(500);return (await page.locator('#hifi-viewer-stage canvas').first().screenshot()).toString('base64');};
// Software drawing varies by a level or two between runs of the same page.
const samePicture=(page,a,b)=>page.evaluate(async list=>{const [x,y]=await Promise.all(list.map(async s=>{const i=await createImageBitmap(await (await fetch('data:image/png;base64,'+s)).blob()),c=new OffscreenCanvas(i.width,i.height).getContext('2d');c.drawImage(i,0,0);return c.getImageData(0,0,i.width,i.height);}));
 if(x.width!==y.width||x.height!==y.height)return 255;let most=0;for(let i=0;i<x.data.length;i++)most=Math.max(most,Math.abs(x.data[i]-y.data[i]));return most;},[a,b]);
async function journey(url){
 const {context,page,errors}=await openEditor(browser,url),workers=new Set();
 page.on('worker',w=>workers.add(path.basename(new URL(w.url()).pathname).replace(/(-[A-Z0-9]{8})?\.js$/,'')));
 await openProject(page);
 const out={model:md5(await page.evaluate(()=>JSON.stringify(window.__viewerShell.getRouteEngine().getState().model)))};
 await page.click('#hifi-btn-mode-3d');out.solid=await picture(page);
 const text=async id=>(await download(page,id)).bytes.toString('utf8').replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g,'TIME');
 out.project=md5(await text('hifi-btn-project-save'));out.uxml=md5(await text('hifi-btn-export-uxml'));
 out.catalogue=await page.evaluate(async base=>(await fetch(new URL('data/catalogue/snapshot/manifest.json',base))).ok,url);
 await page.evaluate(()=>document.getElementById('hifi-btn-new-dxf').click());await page.waitForFunction(()=>window.__cadCoordinator?.session?.hasDocument?.());
 await drawLine(page);
 out.drawing=await picture(page);out.workers=[...workers].sort().join();
 const redraws=await page.evaluate(async()=>{const r=window._sceneRenderer,draw=r.renderNow;await new Promise(f=>setTimeout(f,1500));let n=0;r.renderNow=function(...a){n++;return draw.apply(this,a);};await new Promise(f=>setTimeout(f,1000));delete r.renderNow;return n;});
 assert.deepEqual(errors,[]);assert.equal(redraws,0,'the canvas must rest when nothing changes');await context.close();return out;
}
const raw=await serve(source,{unpacked:true}),packed=await serve(site);let next;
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
