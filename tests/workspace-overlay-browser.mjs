import assert from 'node:assert/strict';
export async function verifyWorkspaceOverlays(context,address){
 const page=await context.newPage(),rows=[],errors=[];page.on('pageerror',e=>errors.push(e.message));
 try{
 await page.goto(address.replace('/__engineering-test','/index.html'),{waitUntil:'domcontentloaded'});await page.waitForFunction(()=>!!window.__viewerShell&&!!window.__threeEdit);
 const click=id=>page.locator('#'+id).click(),source=()=>page.evaluate(()=>JSON.stringify(window.__viewerShell.getRouteEngine().getState().model));
 await click('hifi-btn-piping');const original=await source();
 for(const [id,selector] of [['hifi-btn-equipment-3d','dialog.equipment-3d-dialog[open]'],['hifi-btn-masterdb','dialog.designer-catalogue[open]'],['hifi-btn-engineering-inventory','dialog.engineering-dialog--report[open]'],['hifi-btn-engineering-diagnostics','dialog.engineering-dialog--diagnostics[open]']]){
  const l=page.locator(selector);await click(id);await l.waitFor();await l.locator('button').filter({hasText:'Close'}).last().click();await l.waitFor({state:'detached'});rows.push({id,transition:'explicit-close'});
  await click(id);await l.waitFor();await l.locator('button').first().focus();await page.keyboard.press('Escape');await l.waitFor({state:'detached'});rows.push({id,transition:'escape'});
  await click(id);await l.waitFor();if(id==='hifi-btn-masterdb'){await page.keyboard.press('Escape');await l.waitFor({state:'detached'});rows.push({id,transition:'modal-native-dismiss'});}else{await click('hifi-tab-three-edit');await l.waitFor({state:'detached'});await click('hifi-tab-viewer');rows.push({id,transition:'workspace-switch'});}
  await click(id);await l.waitFor();await l.locator('button').filter({hasText:'Close'}).last().click();await l.waitFor({state:'detached'});rows.push({id,transition:'reopen'});
 }
 const settings=page.locator('.designer-project-settings'),summary=settings.locator('summary');await summary.click();await page.waitForFunction(()=>document.querySelector('.designer-project-settings')?.open);await summary.focus();await page.keyboard.press('Escape');await page.waitForFunction(()=>!document.querySelector('.designer-project-settings')?.open);rows.push({id:'settings',transition:'escape'});
 await summary.click();await click('hifi-tab-three-edit');await click('hifi-tab-viewer');assert.equal(await settings.evaluate(e=>e.open),false);rows.push({id:'settings',transition:'workspace-switch'});
 const theme=page.locator('#hifi-select-theme'),link=page.locator('#hifi-link-canvas-theme'),shell=()=>page.locator('html').getAttribute('data-theme');
 await link.uncheck();const prior=await shell();await theme.selectOption('DraftLight');assert.equal(await shell(),prior);rows.push({theme:'unlinked-light'});
 await theme.selectOption('Blueprint');assert.equal(await shell(),prior);rows.push({theme:'unlinked-blueprint'});
 await link.check();await theme.selectOption('DraftLight');assert.equal(await shell(),'light');rows.push({theme:'linked-light'});
 await click('hifi-theme-toggle');assert.equal(await shell(),'dark');assert.equal(await theme.inputValue(),'NavisDark');rows.push({theme:'linked-shell-dark'});
 await link.uncheck();assert.equal(await source(),original);assert.equal(errors.length,0);return rows;
 }finally{await page.close();}
}
