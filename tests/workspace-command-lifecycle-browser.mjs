import assert from 'node:assert/strict';
const overlap=(a,b)=>Math.max(0,Math.min(a.x+a.width,b.x+b.width)-Math.max(a.x,b.x))*Math.max(0,Math.min(a.y+a.height,b.y+b.height)-Math.max(a.y,b.y));
const reachable=async l=>{await l.scrollIntoViewIfNeeded();assert.ok(await l.evaluate(e=>{const r=e.getBoundingClientRect(),hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return hit===e||e.contains(hit);}),await l.getAttribute('aria-label')||await l.textContent());};
export async function verifyWorkspaceCommandLifecycle(page){
 const rows=[],errors=[],onError=e=>errors.push(e.message);page.on('pageerror',onError);
 try{
 const click=id=>page.locator('#'+id).click(),active=()=>page.locator('#hifi-left-palette button.active[data-hifi-tool]').evaluateAll(nodes=>nodes.map(n=>n.id));
 const idle=async()=>{await page.waitForFunction(()=>window.__hudApi.getState().mode==='idle');assert.deepEqual(await active(),[]);};
 const icon=()=>page.locator('.hud-header-icon svg[data-command-icon]').getAttribute('data-command-icon');
 const read=()=>page.evaluate(()=>window.__viewerShell.getRouteEngine().getState().model);
 const hud=page.locator('.hud-overlay'),form=page.getByLabel('Engineering annotation',{exact:true});
 const editor=page.getByLabel('Shared geometry edit',{exact:true}),cancel=hud.locator('[data-action="cancel"]');
 for(const [width,height] of [[1440,900],[1100,800]]){
  await page.setViewportSize({width,height});await click('hifi-btn-piping');
  for(const mode of ['piping','toggle-stick']){
   await click('hifi-btn-'+mode);
   for(const id of ['hifi-tool-block','hifi-btn-convert-ocr']){assert.ok(await page.locator('#'+id).evaluate(e=>Boolean(e.closest('[hidden]'))),id+' is not offered for the model');rows.push({width,height,mode,id,offered:false});}
   // Without a tool there is no HUD. Float the one of a tool, then confirm the real external
   // command returns it to its shared dock rather than covering the editor.
   assert.equal(await hud.isVisible(),false,'no HUD without a tool');await click('hifi-tool-line');
   const head=hud.locator('[data-drag]');await head.waitFor();const hb=await head.boundingBox();
   await page.mouse.move(hb.x+20,hb.y+10);await page.mouse.down();await page.mouse.move(hb.x+85,hb.y+85,{steps:5});await page.mouse.up();
   for(const [id,key] of [['hifi-tool-dim-linear','DIM_LINEAR'],['hifi-tool-dim-aligned','DIM_ALIGNED'],['hifi-tool-dim-radius','DIM_RADIUS'],['hifi-tool-mtext','MTEXT'],['hifi-tool-leader','LEADER'],['hifi-tool-hatch','HATCH']]){
    await click(id);await form.waitFor();assert.deepEqual(await active(),[id]);assert.equal(await icon(),key);const source=await read();
    assert.equal(await hud.evaluate(e=>e.parentElement.id),'hifi-stage-top-left');
    assert.equal(await editor.evaluate(e=>e.parentElement.id),'hifi-stage-top-left');
    assert.equal(overlap(await hud.boundingBox(),await editor.boundingBox()),0);
    const points=form.getByLabel('Annotation XYZ points');await reachable(points);await points.fill('0,0,0\n100,0,0');await reachable(cancel);
    // Actual mouse and keyboard paths, no forced click, no scripted dismissal.
    await reachable(points);await points.focus();await page.keyboard.press('Escape');await form.waitFor({state:'detached'});await idle();assert.deepEqual(await read(),source);
    rows.push({width,height,mode,id,icon:key,cancelled:true,sourceUnchanged:true,nonOverlap:true});
   }
   let source=await read();await click('hifi-tool-mtext');await page.getByRole('button',{name:'Close geometry edit',exact:true}).click();await idle();assert.equal(await editor.count(),0);assert.deepEqual(await read(),source);
   await click('hifi-tool-dim-linear');await reachable(cancel);await cancel.click();await idle();assert.equal(await editor.count(),0);assert.deepEqual(await read(),source);
   rows.push({width,height,mode,closeButton:true,hudCancel:true,sourceUnchanged:true});
  }
 }
 assert.equal(errors.length,0);return rows;
 }finally{page.off('pageerror',onError);}
}
