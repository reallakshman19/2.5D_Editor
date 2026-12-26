import assert from 'node:assert/strict';
import {open, readFile, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {physicalPortKey, resolvePhysicalPort, routePortPoints} from '../../core/engineering/physical-port.js';
import {parseProject} from '../../core/engineering/project-format.js';
import {uxmlToCeg} from '../../formats/uxml/ceg-uxml-bridge.js';
import {auditBranches, branchFixture} from '../smart2d-qualification-fixtures.mjs';
import {indexedFixture} from '../smart2d-indexed-fixture.mjs';
import {option} from './harness.mjs';

export function createPipeSnapJourneys({
  start,pickerOpen,payload,onScreen,readState,waitLinks,stepHistory,emittedFile,captureScaleBlob,clickId,sha,output,receipts,
}) {
  const drawingStrip = (page, run=false) => page.getByRole('toolbar',{name:run?'Pipe run':'Pipe',exact:true});
  const countSpans = model => model.routes.reduce((sum, route) => sum+route.segments.length,0);
  const modelPorts = model => model.routes.flatMap(route => routePortPoints(route).map(hit => resolvePhysicalPort(model,hit.ref)));
  const relative = (point, axis, length) => ({x:point.x+axis.x*length,y:point.y+axis.y*length,z:point.z+axis.z*length});

  async function drawingTool(page, run=false) {
    await page.evaluate(()=>window.__viewerShell.renderer.setView('plan'));
    await page.locator(run?'#hifi-tool-polyline':'#hifi-tool-line').click();
    const strip=drawingStrip(page,run);
    await strip.waitFor();
    const line=strip.getByRole('combobox',{name:'Line',exact:true});
    if (!run && await line.count()) await line.selectOption('NEW');
    if (run && await page.evaluate(()=>window.__viewerShell.getHudState().draftPoints.length)) {
      await page.locator('.hud-overlay [data-action="poly-undo"]').click();
    }
    return strip;
  }

  async function drawingClick(page, point, fit=false) {
    const cursor=await onScreen(page,point,fit);
    await page.mouse.click(cursor.x,cursor.y);
  }

  async function saveOrdinaryScale(page,name) {
    const event=page.waitForEvent('download',{timeout:30000}).catch(()=>null);
    const data=await captureScaleBlob(page,'hifi-btn-project-save',{allowDownload:true});
    const download=await event, localPath=path.join(output,'ordinary-snap-saved-'+name+'.solidplan');
    let delivery='browser download';
    try {
      if(!download)throw Error('No browser download');
      await download.saveAs(localPath);
    } catch {
      delivery='captured Blob';
      const handle=await open(localPath,'w');
      try {
        for(let from=0;from<data.bytes;from+=1024*1024) {
          const chunk=await page.evaluate(async from=>{
            const {blob}=await window.smart2dScaleBlob;
            const bytes=new Uint8Array(await blob.slice(from,from+1024*1024).arrayBuffer());
            return bytes.toBase64();
          },from);
          await handle.writeFile(Buffer.from(chunk,'base64'));
        }
      } finally {await handle.close();}
    }
    const bytes=await readFile(localPath);
    assert.equal(bytes.length,data.bytes);
    await page.evaluate(()=>{window.smart2dScaleBlob=null;});
    return {localPath,bytes,delivery};
  }

  async function applyDrawingConnection(page, strip, before) {
    const apply=strip.getByRole('button',{name:'Apply pipe connection',exact:true});
    await apply.waitFor({timeout:60000});
    const preview=await readState(page);
    assert.equal(preview.revision,before.revision);
    assert.equal(preview.undo,before.undo);
    assert.deepEqual(preview.links,before.links);
    await apply.click();
    await waitLinks(page,before.links.length+1);
    const after=await readState(page);
    assert.equal(after.revision,before.revision+1);
    assert.equal(after.undo,before.undo+1);
    assert.equal(after.links.at(-1).gapAtLink,0);
    return after;
  }

  async function ordinarySynthetic() {
    const {page,context,errors}=await start();
    const flangeTable=/\/data\/catalogue\/snapshot\/flange\.json$/;
    let releaseCatalogue;
    const heldCatalogue=new Promise(resolve=>{releaseCatalogue=resolve;});
    try {
      await page.route(flangeTable,async request=>{await heldCatalogue;await request.fallback();});
      const {model,point}=branchFixture({stacked:true,withMate:false});
      await pickerOpen(page,payload(model),2);
      const strip=await drawingTool(page), before=await readState(page);
      await drawingClick(page,point,true);
      const target=strip.getByRole('combobox',{name:'Pipe end and elevation'});
      await target.selectOption({label:'H-1200 · TEE · DN 80 · EL 1200 mm'});
      const chosen=await target.inputValue(), catalogueLoaded=page.waitForResponse(flangeTable);
      releaseCatalogue();
      await catalogueLoaded;
      await page.waitForFunction(()=>document.querySelector('.edit-strip select[aria-label="Class"]')?.options.length>1);
      assert.equal(await target.inputValue(),chosen,'The chosen face survives catalogue loading and a toolbar refresh');
      await strip.getByRole('button',{name:'Use this face',exact:true}).click();
      await strip.getByRole('status').filter({hasText:'Start at H-1200'}).waitFor();
      await drawingClick(page,{...point,y:point.y+900,z:1200});
      const after=await applyDrawingConnection(page,strip,before);
      assert.equal(after.routes,3);
      assert.equal(after.links[0].a.routeId,'header-1200');
      await page.keyboard.press('Escape');
      await stepHistory(page,'undo',0);
      assert.equal((await readState(page)).routes,2);
      await stepHistory(page,'redo',1);
      await drawingTool(page);
      await drawingClick(page,point,true);
      await target.selectOption({label:'H-1200 · TEE · DN 80 · EL 1200 mm · This face is already connected'});
      await strip.getByRole('button',{name:'Use this face',exact:true}).click();
      await strip.getByRole('status').filter({hasText:'This face is already connected'}).waitFor();
      const existing=(await readState(page)).links;
      await strip.getByRole('combobox',{name:'Snap action'}).selectOption('geometry');
      await drawingClick(page,{...point,x:point.x-900},true);
      await drawingClick(page,{...point,x:point.x-900,y:point.y-650});
      await page.waitForFunction(()=>window.__viewerShell.getRouteEngine().getRoutes().length===4);
      assert.deepEqual((await readState(page)).links,existing);
      assert.deepEqual(errors,[]);
      receipts.ordinarySynthetic={stackedChoice:true,choiceSurvivedCatalogueLoad:true,occupiedBlocked:true,geometryOnly:true,undoRedo:true};
      console.log('ok - ordinary Pipe snap chose an elevation, applied once, blocked the occupied face and kept geometry-only drawing available');
    } finally { releaseCatalogue(); await context.close(); }
  }

  async function ordinaryModel({name,file,model,draw}) {
    const {page,context,errors}=await start();
    try {
      await pickerOpen(page,file,model.routes.length);
      const before=await readState(page), after=await draw(page,before);
      await page.keyboard.press('Escape');
      await stepHistory(page,'undo',after.links.length-1);
      assert.equal((await readState(page)).routes,before.routes);
      await stepHistory(page,'redo',after.links.length);
      const inputSpans=countSpans(model);
      const saved=inputSpans>=1000?await saveOrdinaryScale(page,name):await emittedFile(page,'hifi-btn-project-save');
      const reopened=parseProject(saved.bytes.toString('utf8')).project;
      assert.deepEqual(reopened.model.connections,after.links);
      await pickerOpen(page,saved.localPath,after.routes);
      assert.deepEqual((await readState(page)).links,after.links);
      const result={inputSpans,outputSpans:countSpans(reopened.model),links:after.links.length,undoRedo:true,reopened:true,saved:saved.delivery};
      if (inputSpans<1000) {
        const uxml=await emittedFile(page,'hifi-btn-export-uxml');
        const {ceg}=uxmlToCeg(uxml.bytes.toString('utf8'),{deferGeometry:true});
        for (const link of after.links.slice(before.links.length)) assert.ok(ceg.topologyLinks.some(row=>row.metadata?.connectionId===link.id));
        result.uxml=uxml.delivery;
      }
      assert.deepEqual(errors,[]);
      receipts.ordinaryModels[name]=result;
      console.log('ok - ordinary snap '+name+' '+JSON.stringify(result));
      return reopened.model;
    } finally {await context.close();}
  }

  async function ordinaryAudits() {
    for (const [name,arg] of [['WT01','--wt01'],['Sketch','--sketch']]) {
      const file=option(arg), bytes=await readFile(file), {project:{model}}=parseProject(bytes.toString('utf8'));
      const ports=modelPorts(model);
      const reopened=await ordinaryModel({name,file,model,draw:async (page,before)=>{
        if (name==='WT01') {
          let state=before;
          for (const branch of auditBranches) {
            if (state!==before) await page.keyboard.press('Escape');
            const strip=await drawingTool(page);
            await drawingClick(page,branch.outlet,true);
            state=await applyDrawingConnection(page,strip,state);
            assert.equal(state.routes,before.routes);
            const line=model.routes.find(route=>route.id===state.links.at(-1).b.routeId)?.spec.pipeline;
            assert.equal(line,branch.line);
          }
          return state;
        }
        const outlet=ports.find(port=>port.kind==='outlet'&&!port.warning&&port.dn>0&&
          !ports.some(other=>other.kind==='terminal'&&Math.hypot(...['x','y','z'].map(k=>other.point[k]-port.point[k]))<1));
        assert.ok(outlet,'Expected a free authored outlet for the Sketch witness');
        const strip=await drawingTool(page,true);
        await drawingClick(page,outlet.point,true);
        const choice=strip.getByRole('combobox',{name:'Pipe end and elevation'});
        const armed=strip.getByRole('status').filter({hasText:'Start at '+outlet.line});
        try {await choice.or(armed).waitFor({timeout:12000});}
        catch {throw Error('Sketch outlet pick showed: '+await strip.getByRole('status').innerText());}
        if(await choice.count()) {
          await choice.selectOption(physicalPortKey(outlet.ref));
          await strip.getByRole('button',{name:'Use this face',exact:true}).click();
        }
        await armed.waitFor();
        const end=relative(outlet.point,outlet.axis,1000);
        assert.equal((await page.evaluate(point=>window.__viewerShell.getHudApi().submitTypedPoint(point),[end.x,end.y,end.z].join(','))).ok,true);
        await page.locator('.hud-overlay [data-action="poly-finish"]').click();
        const after=await applyDrawingConnection(page,strip,before);
        assert.equal(after.routes,before.routes+1);
        assert.equal(after.links.at(-1).a.routeId,outlet.ref.routeId);
        return after;
      }});
      assert.deepEqual(reopened.routes.slice(0,model.routes.length),model.routes);
      assert.equal(sha(await readFile(file)),sha(bytes));
    }
  }

  async function ordinaryScale(count) {
    const {project:{model}}=indexedFixture({routes:count/500,spans:500,detail:114});
    const input=path.join(output,'ordinary-snap-'+count+'.solidplan');
    const bytes=payload(model,'Ordinary snap scale').buffer;
    await writeFile(input,bytes);
    const reopened=await ordinaryModel({name:String(count),file:input,model,draw:async (page,before)=>{
      const strip=await drawingTool(page), point={x:0,y:0,z:500};
      await page.evaluate(()=>{window.smart2dSampleWorkerBytes=true;});
      await drawingClick(page,point,true);
      await strip.getByRole('status').filter({hasText:'Start at Witness feed-A'}).waitFor({timeout:60000});
      await drawingClick(page,{x:-900,y:0,z:500});
      const after=await applyDrawingConnection(page,strip,before);
      assert.equal(after.links[0].id,'across-page-link');
      assert.equal(after.links.at(-1).a.routeId,'feed-A');
      const worker=await page.evaluate(()=>window.smart2dWorkerStats['spatial-worker']);
      assert.ok(worker.portQueries>0);
      return after;
    }});
    assert.equal(countSpans(reopened),count+1);
    for(let i=0;i<model.routes.length;i++)assert.deepEqual(reopened.routes[i],model.routes[i]);
    assert.equal(sha(await readFile(input)),sha(bytes));
  }

  return {synthetic:ordinarySynthetic,audits:ordinaryAudits,scale:ordinaryScale};
}
