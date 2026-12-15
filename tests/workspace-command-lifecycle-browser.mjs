import assert from 'node:assert/strict';
import {COMMON_PALETTE} from '../js/ui/shared-palette-intents.js';
export async function verifyWorkspaceCommandLifecycle(context,address){
 const page=await context.newPage(),rows=[],errors=[];page.on('pageerror',e=>errors.push(e.message));
 try{
 await page.goto(address.replace('/__engineering-test','/index.html'),{waitUntil:'domcontentloaded'});
 await page.waitForFunction(()=>!!window.__viewerShell&&!!window.__hudApi);
 const click=id=>page.locator('#'+id).click(),active=()=>page.locator('#hifi-left-palette button.active[data-hifi-tool]').evaluateAll(nodes=>nodes.map(n=>n.id));
 const idle=async()=>{await page.waitForFunction(()=>window.__hudApi.getState().mode==='idle');assert.deepEqual(await active(),[]);};
 const icon=()=>page.locator('.hud-header-icon svg[data-command-icon]').getAttribute('data-command-icon');
 for(const mode of ['piping','toggle-stick']){
  await click('hifi-btn-'+mode);
  for(const id of ['hifi-tool-block','hifi-btn-convert-ocr']){await click(id);await idle();rows.push({mode,id,accepted:false});}
  for(const [id,key] of [['hifi-tool-dim-linear','DIM_LINEAR'],['hifi-tool-dim-aligned','DIM_ALIGNED'],['hifi-tool-dim-radius','DIM_RADIUS'],['hifi-tool-mtext','MTEXT'],['hifi-tool-leader','LEADER'],['hifi-tool-hatch','HATCH']]){
   await click(id);const form=page.getByLabel('Engineering annotation',{exact:true});await form.waitFor();assert.deepEqual(await active(),[id]);assert.equal(await icon(),key);const source=await page.evaluate(()=>window.__viewerShell.getRouteEngine().getState().model);
   await form.getByLabel('Annotation XYZ points').focus();await page.keyboard.press('Escape');await form.waitFor({state:'detached'});await idle();assert.deepEqual(await page.evaluate(()=>window.__viewerShell.getRouteEngine().getState().model),source);rows.push({mode,id,icon:key,cancelled:true,sourceUnchanged:true});
  }
  await click('hifi-tool-mtext');await page.getByRole('button',{name:'Close geometry edit',exact:true}).click();await idle();
  await click('hifi-tool-dim-linear');await page.locator('.hud-overlay [data-action="cancel"]').click();await idle();assert.equal(await page.getByLabel('Engineering annotation',{exact:true}).count(),0);
  rows.push({mode,closeButton:true,hudCancel:true});
 }
 assert.equal(errors.length,0);return rows;
 }finally{await page.close();}
}
