import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir,mkdtemp} from 'node:fs/promises';
import {tmpdir,cpus,totalmem} from 'node:os';
import path from 'node:path';
import {openBrowser,openEditor,openProject,option,ready,serve} from './harness.mjs';
import {createProject,serializeProject} from '../../core/engineering/project-format.js';
import {interferenceModel,branchFixture} from '../smart2d-qualification-fixtures.mjs';

const count=Number(process.argv.find(arg=>arg.startsWith('--count='))?.split('=')[1] ?? 100000);
assert.ok(Number.isSafeInteger(count)&&count>=10000&&count%1000===0);
const output=option('--receipts') || await mkdtemp(path.join(tmpdir(),'smart2d-p2-'));
await mkdir(output,{recursive:true});
const fixture=interferenceModel(count,true), spans=count+5, fixtureFile=path.join(output,'Clearance witness '+count+'.solidplan');
await writeFile(fixtureFile,serializeProject(createProject({model:fixture,selection:{ids:[]}},'Clearance witness '+count)));
const beforeBytes=await readFile(fixtureFile);
const site=await serve(option('--site','reports/site'));
const baselinePath=option('--baseline-site');
const baseline=baselinePath ? await serve(baselinePath) : null;
const browser=await openBrowser({plain:true});
const receipt={browser:browser.version(),cpu:cpus()[0]?.model,ramBytes:totalmem(),spans,viewport:[1440,900]};
const clickId=(page,id)=>page.evaluate(id=>document.getElementById(id).click(),id);
const panel=page=>page.locator('dialog.engineering-dialog--diagnostics[open]');
const coverage=page=>panel(page).getByRole('progressbar',{name:'Pipe coverage'}).evaluate(el=>el.value);
const phase=(page,name)=>panel(page).locator('[data-phase="'+name+'"]').waitFor({timeout:90000});
async function session(server){
  const app=await openEditor(browser,server.url);
  app.page.setDefaultTimeout(30000);
  await app.context.route('**/*',route=>new URL(route.request().url()).origin===new URL(server.url).origin?route.continue():route.abort());
  await openProject(app.page,fixtureFile,fixture.routes.length);
  return app;
}
async function fit(page,local=false){
  await page.evaluate(({local,point})=>{
    const r=window.__viewerShell.renderer,T=r.getThree();
    if(!local){r.setView('plan');r.fitAll();}
    else{
      const c=new T.Vector3(point.x/1000,point.z/1000,-point.y/1000),radius=new T.Vector3(2,1,2);
      r.fitBox(new T.Box3(c.clone().sub(radius),c.clone().add(radius)),.12,{preserveOrientation:true});
      r.renderNow();
    }
  },{local,point:branchFixture().point});
}
async function wheel(page,samples=30){
  return page.evaluate(async n=>{
    const r=window.__viewerShell.renderer,canvas=r._renderer.domElement,rect=canvas.getBoundingClientRect();
    const times=[],frames=[];
    for(let i=0;i<n;i++){
      canvas.dispatchEvent(new WheelEvent('wheel',{bubbles:true,cancelable:true,
        clientX:rect.left+rect.width/2,clientY:rect.top+rect.height/2,deltaY:i%2?-40:40}));
      times.push(await new Promise(resolve=>requestAnimationFrame(resolve)));
      frames.push(r._lastFrameProfile);
    }
    const stats=values=>{
      const sorted=values.slice().sort((a,b)=>a-b),at=p=>sorted[Math.ceil(sorted.length*p)-1];
      return {median:at(.5),p95:at(.95),max:sorted.at(-1)};
    };
    return {frameMs:stats(times.slice(1).map((t,i)=>t-times[i])),cpuMs:stats(frames.map(frame=>frame.totalCpuMs)),
      maxLines:Math.max(...frames.map(frame=>frame.lines)),maxDraws:Math.max(...frames.map(frame=>frame.drawCalls)),
      modes:[...new Set(frames.map(frame=>frame.navigation?.mode||'detail'))],cache:frames.at(-1).navigation};
  },samples);
}
async function exactPick(page,point,id){
  await page.waitForFunction(({point,id})=>{
    const r=window.__viewerShell.renderer;
    const ndc=r.projectWorldToNdc(point.x/1000,point.z/1000,-point.y/1000);
    return r.pick(ndc.x,ndc.y,{pixelTolerance:5})?.comp.id===id;
  },{point,id});
}
async function awaitSaved(page){
  await page.locator('#hifi-project-state').filter({hasText:/Recovery (copy )?saved r\d+/}).waitFor({state:'attached',timeout:90000});
  return page.locator('#hifi-project-state').textContent();
}
function summaryGroups(text){return Number(text.match(/(\d+) connected groups/)[1]);}

try {
  if(baseline){
    const app=await session(baseline);
    try{
      await fit(app.page);
      await app.page.waitForTimeout(1100);
      receipt.baselineWhole=await wheel(app.page);
      await fit(app.page,true);
      await app.page.waitForTimeout(700);
      receipt.baselineClose=await wheel(app.page);
      assert.deepEqual(app.errors,[]);
    }finally{await app.context.close();}
  }
  const app=await session(site),{page}=app;
  try{
    receipt.device=await page.evaluate(()=>{
      const gl=window.__viewerShell.renderer._renderer.getContext(),info=gl.getExtension('WEBGL_debug_renderer_info');
      return {renderer:info?gl.getParameter(info.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER),logicalCores:navigator.hardwareConcurrency};
    });
    await fit(page);
    await page.waitForTimeout(1100);
    receipt.whole=await wheel(page);
    if(count===100000){
      assert.ok(receipt.whole.modes.includes('overview'));
      assert.ok(receipt.whole.maxLines<150000 && receipt.whole.maxDraws<150);
    }
    await fit(page,true);
    await page.waitForTimeout(700);
    receipt.close=await wheel(page);
    const branch={...branchFixture().point,y:branchFixture().point.y+500};
    await exactPick(page,branch,'route:existing-branch:seg:pipe');
    assert.ok(receipt.close.modes.includes('detail'));
    await fit(page);
    const startingRecovery=await awaitSaved(page);

    // Use the real Pause control after the first published increment. An
    // observer avoids relying on desktop timing to catch the short window.
    await page.evaluate(()=>{
      const watch=new MutationObserver(()=>{
        const d=document.querySelector('.engineering-dialog--diagnostics[open]'),p=d?.querySelector('progress');
        if(!p||p.value<=0||p.value>=p.max)return;
        const pause=[...d.querySelectorAll('button')].find(b=>b.textContent==='Pause scan'&&!b.hidden);
        if(pause){watch.disconnect();pause.click();}
      });
      watch.observe(document.body,{subtree:true,childList:true,attributes:true,characterData:true});
    });
    await clickId(page,'hifi-btn-engineering-diagnostics');
    await phase(page,'paused');
    const paused=await coverage(page);
    assert.ok(paused>0&&paused<spans);
    await panel(page).getByRole('button',{name:'Close',exact:true}).click();
    await clickId(page,'hifi-btn-engineering-diagnostics');
    await phase(page,'paused');
    assert.equal(await coverage(page),paused);
    const started=performance.now();
    await panel(page).getByRole('button',{name:'Resume scan'}).click();
    receipt.duringReview=await wheel(page);
    await phase(page,'complete');
    const elapsedMs=performance.now()-started;
    assert.equal(await coverage(page),spans);
    const finding=panel(page).getByRole('row').filter({hasText:'POSITIVE_PARALLEL_ENVELOPE_OVERLAP'});
    await finding.waitFor();
    assert.equal(await finding.count(),1);
    assert.match(await finding.innerText(),/witness-200.*witness-240/s);
    receipt.review={paused,covered:spans,elapsedMs,findings:1};
    const initialGroups=summaryGroups(await panel(page).locator('.engineering-report-summary').textContent());
    await finding.getByRole('button',{name:'Zoom to pair'}).click();
    assert.deepEqual((await page.evaluate(()=>window.__viewerShell.getSharedSelection())).sort(),['route:witness-200:seg:s','route:witness-240:seg:s']);
    await exactPick(page,{x:1100500,y:200,z:0},'route:witness-200:seg:s');

    await clickId(page,'hifi-btn-engineering-diagnostics');
    await phase(page,'complete');
    await page.evaluate(()=>window.__viewerShell.getRouteEngine().executeNetworkSync({type:'translate',routeId:'witness-240',dx:0,dy:500,dz:0}));
    await phase(page,'stale');
    assert.equal(await panel(page).getByRole('button',{name:'Zoom to pair'}).count(),0);
    await panel(page).getByRole('button',{name:'Recheck current model'}).click();
    await phase(page,'complete');
    assert.equal(await coverage(page),spans);
    await panel(page).getByText('PIPE_OVERLAP: 0',{exact:true}).waitFor();
    await page.evaluate(()=>window.__viewerShell.getRouteEngine().executeNetworkSync({type:'unlink',id:'scale-link-3'}));
    await phase(page,'stale');
    await panel(page).getByRole('button',{name:'Recheck current model'}).click();
    await phase(page,'complete');
    assert.equal(summaryGroups(await panel(page).locator('.engineering-report-summary').textContent()),initialGroups+1);
    await panel(page).getByRole('button',{name:'Close',exact:true}).click();
    await page.waitForFunction(prior=>{
      const value=document.getElementById('hifi-project-state').textContent;
      return value!==prior&&/Recovery (copy )?saved r\d+/.test(value);
    },startingRecovery,{timeout:90000});

    await page.reload();
    await ready(page);
    await clickId(page,'hifi-btn-project-recover');
    await page.locator('dialog').filter({hasText:'Recover authored piping project'}).getByRole('button',{name:'Restore copy'}).click();
    await page.waitForFunction(expected=>{
      const model=window.__viewerShell.getRouteEngine().getState().model;
      return model.routes.length===expected&&model.routes.find(r=>r.id==='witness-240').nodes[0].y===740
        &&!model.connections.some(link=>link.id==='scale-link-3');
    },fixture.routes.length,{timeout:90000});
    assert.deepEqual(await readFile(fixtureFile),beforeBytes);
    assert.deepEqual(app.errors,[]);
    receipt.edit={movedPairOverlaps:0,groupsBefore:initialGroups,groupsAfter:initialGroups+1,recovered:true};
    console.log('ok - P2 navigation, paused scan, exact witness, issue zoom, changed-partition recheck, split network and project recovery');
  }finally{await app.context.close();}
} finally {
  await writeFile(path.join(output,'smart2d-p2-browser-receipt.json'),JSON.stringify(receipt,null,2));
  await browser.close();
  await site.close();
  await baseline?.close();
}
