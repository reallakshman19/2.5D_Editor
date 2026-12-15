import assert from 'node:assert/strict';
const box=async l=>{const b=await l.boundingBox();assert.ok(b&&b.width>0&&b.height>0);return b;};
const overlap=(a,b)=>Math.max(0,Math.min(a.x+a.width,b.x+b.width)-Math.max(a.x,b.x))*Math.max(0,Math.min(a.y+a.height,b.y+b.height)-Math.max(a.y,b.y));
async function reachable(l){await l.scrollIntoViewIfNeeded();assert.ok(await l.evaluate(e=>{const r=e.getBoundingClientRect(),n=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return n===e||e.contains(n);}),await l.getAttribute('id')||await l.textContent());}
export async function verifyWorkspaceUiResponsive(page){
 const rows=[],viewer=page.locator('#hifi-tab-viewer'),three=page.locator('#hifi-tab-three-edit'),tab=async l=>{if(!await l.evaluate(e=>e.classList.contains('active')))await l.click();},frame=()=>page.evaluate(()=>new Promise(requestAnimationFrame));
 for(const [width,height] of [[1440,900],[1100,800]]){
  await page.setViewportSize({width,height});await tab(viewer);
  const rail=page.locator('#hifi-left-palette'),content=rail.locator('.hifi-rail-content'),more=rail.locator('#hifi-left-palette-more');
  if(await rail.evaluate(e=>e.classList.contains('collapsed')))await rail.locator('#hifi-left-palette-toggle').click();
  const controls=content.locator('button[data-hifi-tool]');assert.equal(await controls.count(),41);
  for(const control of await controls.all()){await reachable(control);if(await more.isVisible())assert.equal(overlap(await box(control),await box(more)),0);}
  for(const label of await content.locator('.hifi-palette-label').all()){await label.scrollIntoViewIfNeeded();assert.ok(await label.evaluate(e=>e.scrollWidth<=e.clientWidth+1));}
  const toolbar=page.locator('#hifi-viewer-toolbar'),settings=toolbar.locator('.designer-project-settings'),before=await box(toolbar);await settings.locator('summary').click();await frame();assert.equal((await box(toolbar)).height,before.height);for(const l of await settings.locator('.designer-project-settings-menu button').all())await reachable(l);await settings.locator('summary').click();
  await page.locator('#hifi-btn-masterdb').click();const d=page.getByRole('dialog',{name:'Component catalogue'});await d.waitFor();const c=d.getByLabel('Hide conflicting catalogue records');await reachable(c);const cb=await box(c),db=await box(d);assert.ok(cb.width<=24&&cb.height<=24,JSON.stringify(cb));assert.ok(Math.abs(db.x+db.width/2-width/2)<=2);assert.ok(Math.abs(db.y+db.height/2-height/2)<=2);await d.getByRole('button',{name:'Close',exact:true}).click();
  await tab(three);const panel=page.locator('#hifi-panel-three-edit'),density=panel.getByLabel('Command strip layout'),strip=panel.locator('.three-edit-command-strip');let expected;
  for(const mode of ['expanded','compact']){await density.selectOption(mode);await frame();const all=await strip.locator('button,select').evaluateAll(nodes=>nodes.filter(e=>!e.hidden).map(e=>e.dataset.commandId||e.getAttribute('aria-label')||e.textContent));if(!expected)expected=all;else assert.deepEqual(all,expected);for(const group of ['File tools','Engineering tools','Construction tools']){const g=strip.locator('[aria-label="'+group+'"]');await g.waitFor({state:'visible'});for(const control of await g.locator('button:not([hidden]),select:not([hidden])').all())await reachable(control);}assert.ok(await strip.evaluate(e=>e.clientWidth<=e.parentElement.clientWidth));rows.push({width,height,mode,commands:all.length,palette:41,checkbox:cb,dialog:db,settingsStable:true});}
 }
 await tab(viewer);return rows;
}
