import assert from 'node:assert/strict';
import {COMMON_PALETTE} from '../js/ui/shared-palette-intents.js';
import {hudIconKey} from '../hud/hud-command-icons.js';
import {paletteToolId} from '../js/ui/palette-activation.js';
const draw=new Set(['line','polyline','rectangle','polygon','spline','circle','arc','ellipse']);
const annotations=new Set(['dim-linear','dim-aligned','dim-radius','mtext','leader','hatch']);
const frame=page=>page.evaluate(()=>new Promise(requestAnimationFrame));
async function read(page){
 return page.evaluate(async()=>{
  const shell=window.__viewerShell,s=shell.getCadSession(),h=window.__hudApi.getState();
  const native=s.hasDocument(),doc=s.document;
  const model=shell.getRouteEngine().getState().model;
  return {native,count:native?doc.entities.length:(model.routes?.length||0)+(model.guides?.length||0)+(model.components?.length||0),source:native?await (await import('/tests/native-source-witness.mjs')).nativeSourceWitness(s,{selection:false}):JSON.stringify(model),
   hudMode:h.mode,tool:h.cadToolState?.tool||null,active:h.activeTool||null,guide:h.guideType||null,path:h.mode==='planar-guide'&&h.pathOwner?.tool||null,insert:h.insertContext?.component||null,
   pills:[...document.querySelectorAll('#hifi-left-palette button.active[data-hifi-tool]')].map(e=>e.dataset.hifiTool),
   icons:h.mode==='planar-guide'&&h.pathOwner?[...document.querySelectorAll('.edit-strip[data-tool]')].map(e=>e.dataset.tool):[...document.querySelectorAll('.hud-header-icon svg[data-command-icon]')].map(e=>e.dataset.commandIcon),
   form:!!document.querySelector('.shared-engineering-edit-panel,.viewport-endpoint-editor'),
   chooser:!!document.querySelector('dialog.cad-block-chooser[open]')};
 });
}
const activeOf=s=>s.native?(s.hudMode==='cad-tool'?paletteToolId(s.tool):null):s.hudMode==='idle'||s.hudMode==='cad-tool'?null:s.hudMode==='external-edit'||s.hudMode==='modify-tool'?paletteToolId(s.active):s.hudMode==='insert-component'?paletteToolId(s.insert):s.hudMode==='planar-guide'?paletteToolId(s.path||s.guide):paletteToolId(s.hudMode.replace(/-draw$/,''));
/** Actual UI activation/cancellation witness; each row records failure independently.
 * Loaded engineering auto conversions may commit an intended route edit, then
 * undo via production toolbar before moving to the next command. */
export async function verifyPaletteMatrix(page,{native,loaded,onReceipt=async()=>{}}){
 // Hosted runners pause now and then for a few seconds, on a different button each time.
 // Wait that out and record the time, so that a button that is always slow still shows.
 const rows=[],clickTimeout=15000,click=id=>page.locator('#'+id).click({timeout:clickTimeout});
 const errors=[];const listener=e=>errors.push(e.message);page.on('pageerror',listener);
 try{
 await page.locator('#hifi-mode-switch [data-source]').click({timeout:clickTimeout});
 await page.setViewportSize({width:1440,height:900});
 for(const mode of native?['draft2d','3d']:['piping','line-diagram']){
  await click('hifi-btn-mode-draft2d');
  if(!native)await click('hifi-btn-piping');
  if(mode==='3d')await click('hifi-btn-mode-3d');
  if(mode==='line-diagram')await click('hifi-btn-toggle-stick');
  await page.evaluate(()=>window.__viewerShell.setSharedSelection([]));await frame(page);
  const context=await read(page);assert.equal(context.native,native);assert.equal(context.count>0,loaded,'Blank/loaded source must be proven, not labelled');
  const rail=page.locator('#hifi-left-palette');if(await rail.evaluate(e=>e.classList.contains('collapsed')))await click('hifi-left-palette-toggle');
  for(const d of COMMON_PALETTE){
   const receipt={native,loaded,mode,command:d.id};let before;
   try{
    before=await read(page);assert.equal(before.native,native);
    const b=page.locator('#'+d.elementId);
    // A tool that cannot work in this mode is not offered at all, neither on the rail nor in a menu.
    if(!native&&['block','ocr'].includes(d.id)){assert.ok(await b.evaluate(n=>Boolean(n.closest('[hidden]'))&&!n.closest('[popover]')),'Unsupported native-only command offered');rows.push({...receipt,status:'PASS',active:null,offered:false,sourceUnchanged:true});await onReceipt({native,loaded,rows,errors,passed:rows.filter(x=>x.status==='PASS').length,failed:rows.filter(x=>x.status==='FAIL').length});continue;}
    await b.scrollIntoViewIfNeeded();await frame(page);receipt.hit=await b.evaluate(n=>{const r=n.getBoundingClientRect(),p=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return {reachable:p===n||n.contains(p),hitId:p?.id||null};});assert.ok(receipt.hit.reachable,'Palette command centre obscured');const clickedAt=performance.now();await b.click({timeout:clickTimeout});receipt.clickMs=Math.round(performance.now()-clickedAt);
    await page.waitForFunction(id=>document.getElementById(id)?.getAttribute('aria-busy')!=='true',d.elementId,{timeout:10000});
    await frame(page);const after=await read(page),active=activeOf(after),expected=paletteToolId(d.id);
    assert.equal(after.native,native);
    assert.equal(after.pills.length,active?1:0,'Actual controller/active palette mismatch');
    if(active){assert.equal(active,expected,'Wrong command activated');assert.equal(paletteToolId(after.pills[0]),active);assert.deepEqual(after.icons.map(hudIconKey),[hudIconKey(active)]);assert.equal(await b.getAttribute('aria-pressed'),'true');}
    if(draw.has(d.id)||annotations.has(d.id)||(!native&&['valve','flange','tee','support'].includes(d.id)))assert.equal(active,expected,'Required drafting/annotation intent not active');
    if(after.chooser){assert.equal(d.id,'block');await page.getByRole('dialog',{name:'Insert named block'}).getByRole('button',{name:'Cancel',exact:true}).click();}
    if(active){await page.keyboard.press('Escape');await frame(page);}
    const retired=await read(page);assert.equal(activeOf(retired),null);assert.equal(retired.pills.length,0);assert.equal(retired.form,false);
    const changed=JSON.stringify(before.source)!==JSON.stringify(retired.source);
    if(changed){assert.ok(!native&&['auto-bend','auto-tee'].includes(d.id),'Activation/cancel changed original source');await click('hifi-btn-undo');await page.waitForFunction(source=>JSON.stringify(window.__viewerShell.getRouteEngine().getState().model)===source,before.source,{timeout:10000});}
    rows.push({...receipt,status:'PASS',active,chooser:after.chooser,sourceUnchanged:!changed,conversionUndone:changed});
   }catch(e){rows.push({...receipt,status:'FAIL',error:e.message});await page.keyboard.press('Escape').catch(()=>{});await frame(page).catch(()=>{});}
   await onReceipt({native,loaded,rows,errors,passed:rows.filter(x=>x.status==='PASS').length,failed:rows.filter(x=>x.status==='FAIL').length});
  }
 }
 assert.equal(rows.length,82);
 return {native,loaded,rows,errors,passed:rows.filter(x=>x.status==='PASS').length,failed:rows.filter(x=>x.status==='FAIL').length};
 }finally{page.off('pageerror',listener);}
}
