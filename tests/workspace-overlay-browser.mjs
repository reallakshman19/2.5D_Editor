import assert from 'node:assert/strict';
export async function verifyWorkspaceOverlays(page){
 const rows=[],errors=[],onError=e=>errors.push(e.message);page.on('pageerror',onError);
 try{
 await page.setViewportSize({width:1440,height:900});
 const click=id=>page.locator('#'+id).click(),source=()=>page.evaluate(()=>JSON.stringify(window.__viewerShell.getRouteEngine().getState().model));
 await click('hifi-btn-piping');const original=await source();
 for(const [id,selector] of [['hifi-btn-equipment-3d','dialog.equipment-3d-dialog[open]'],['hifi-btn-masterdb','dialog.designer-catalogue[open]'],['hifi-btn-engineering-inventory','dialog.engineering-dialog--report[open]'],['hifi-btn-engineering-diagnostics','dialog.engineering-dialog--diagnostics[open]']]){
  const l=page.locator(selector);await click(id);await l.waitFor();await l.locator('button').filter({hasText:'Close'}).last().click();await l.waitFor({state:'detached'});rows.push({id,transition:'explicit-close'});
  await click(id);await l.waitFor();await l.locator('button').first().focus();await page.keyboard.press('Escape');await l.waitFor({state:'detached'});rows.push({id,transition:'escape'});
  await click(id);await l.waitFor();if(id==='hifi-btn-masterdb'){await page.keyboard.press('Escape');await l.waitFor({state:'detached'});rows.push({id,transition:'modal-native-dismiss'});}else{await click('hifi-tab-three-edit');await l.waitFor({state:'detached'});await page.locator('#hifi-mode-switch [data-source]').click();rows.push({id,transition:'workspace-switch'});}
  await click(id);await l.waitFor();await l.locator('button').filter({hasText:'Close'}).last().click();await l.waitFor({state:'detached'});rows.push({id,transition:'reopen'});
 }
 const settings=page.locator('.designer-project-settings'),summary=settings.locator('summary');
 const settingsOpen=async()=>{if(!await settings.evaluate(e=>e.open))await summary.click();assert.equal(await settings.evaluate(e=>e.open),true);};
 const settingsClosed=()=>page.waitForFunction(()=>!document.querySelector('.designer-project-settings')?.open);
 await settingsOpen();await summary.click();await settingsClosed();rows.push({id:'settings',transition:'explicit-close'});
 await settingsOpen();await summary.focus();await page.keyboard.press('Escape');await settingsClosed();rows.push({id:'settings',transition:'escape'});
 await settingsOpen();await click('hifi-tab-three-edit');await page.locator('#hifi-mode-switch [data-source]').click();await settingsClosed();rows.push({id:'settings',transition:'workspace-switch'});
 await settingsOpen();await summary.click();await settingsClosed();rows.push({id:'settings',transition:'reopen'});
 for(const [name,heading,inMenu] of [['Runtime settings','Engineering runtime settings',false],['Project defaults','Project engineering defaults',false],['Property definitions','Project property definitions',true],['Materials','Project material registry',true]]){
  const dialog=page.locator('dialog.engineering-dialog[open]').filter({has:page.getByRole('heading',{name:heading,exact:true})});
  const open=async()=>{if(inMenu)await settingsOpen();await page.getByRole('button',{name,exact:true}).click();await dialog.waitFor();};
  const close=async()=>{await dialog.getByRole('button',{name:'Close',exact:true}).click();await dialog.waitFor({state:'detached'});};
  await open();await close();rows.push({id:name,transition:'explicit-close'});
  await open();await dialog.locator('button').first().focus();await page.keyboard.press('Escape');await dialog.waitFor({state:'detached'});rows.push({id:name,transition:'escape'});
  await open();await click('hifi-tab-three-edit');await dialog.waitFor({state:'detached'});await page.locator('#hifi-mode-switch [data-source]').click();rows.push({id:name,transition:'workspace-switch'});
  await open();await close();rows.push({id:name,transition:'reopen'});
 }
 assert.equal(rows.length,36);
 const theme=page.locator('#hifi-select-theme'),link=page.locator('#hifi-link-canvas-theme'),shell=()=>page.locator('html').getAttribute('data-theme');
 await link.uncheck();const prior=await shell();await theme.selectOption('DraftLight');assert.equal(await shell(),prior);rows.push({theme:'unlinked-light'});
 await theme.selectOption('Blueprint');assert.equal(await shell(),prior);rows.push({theme:'unlinked-blueprint'});
 await link.check();await theme.selectOption('DraftLight');assert.equal(await shell(),'light');rows.push({theme:'linked-light'});
 await click('hifi-theme-toggle');assert.equal(await shell(),'dark');assert.equal(await theme.inputValue(),'NavisDark');rows.push({theme:'linked-shell-dark'});
 await link.uncheck();assert.equal(await source(),original);assert.equal(errors.length,0);return rows;
 }finally{page.off('pageerror',onError);}
}
