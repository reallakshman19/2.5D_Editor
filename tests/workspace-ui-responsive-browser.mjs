import assert from 'node:assert/strict';
const box=async l=>{const b=await l.boundingBox();assert.ok(b&&b.width>0&&b.height>0);return b;};
const overlap=(a,b)=>Math.max(0,Math.min(a.x+a.width,b.x+b.width)-Math.max(a.x,b.x))*Math.max(0,Math.min(a.y+a.height,b.y+b.height)-Math.max(a.y,b.y));
async function reachable(l){await l.scrollIntoViewIfNeeded();assert.ok(await l.evaluate(e=>{const r=e.getBoundingClientRect(),n=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return n===e||e.contains(n);}),await l.getAttribute('id')||await l.textContent());}
export async function verifyWorkspaceUiResponsive(page){
 const rows=[],viewer=page.locator('#hifi-mode-switch [data-source]'),three=page.locator('#hifi-tab-three-edit'),tab=async l=>{if(!await l.evaluate(e=>e.classList.contains('active')))await l.click();},frame=()=>page.evaluate(()=>new Promise(requestAnimationFrame));
 let commands=null;for(const [width,height] of [[1440,900],[1100,800]]){
  await page.setViewportSize({width,height});await tab(viewer);
  // Every drawing and model tool is reachable: directly on the rail, or in the menu of its group.
  const rail=page.locator('#hifi-left-palette'),content=rail.locator('.hifi-rail-content'),more=rail.locator('#hifi-left-palette-more'),found=new Set();
  if(await rail.evaluate(e=>e.classList.contains('collapsed')))await rail.locator('#hifi-left-palette-toggle').click();
  const railTools=async(root,direct,key)=>{for(const b of await root.locator(direct).all()){if(!await b.isVisible())continue;await reachable(b);assert.ok(await b.evaluate(e=>e.scrollWidth<=e.clientWidth+1),await b.textContent());if(await more.isVisible())assert.equal(overlap(await box(b),await box(more)),0);
   const menuId=await b.getAttribute('popovertarget');if(!menuId){found.add(await b.evaluate(key));continue;}
   await b.click();const menu=page.locator('#'+menuId);await menu.waitFor();const m=await box(menu);assert.ok(m.x>=0&&m.y>=0&&m.x+m.width<=width&&m.y+m.height<=height,menuId+' '+JSON.stringify(m));for(const item of await menu.locator('button:not([hidden]),select').all()){await reachable(item);found.add(await item.evaluate(key));}await page.keyboard.press('Escape');await menu.waitFor({state:'hidden'});}};
  const toolId=e=>e.dataset.hifiTool||e.id,commandId=e=>e.dataset.commandId||e.getAttribute('aria-label')||e.textContent,start=await page.evaluate(()=>document.querySelector('#hifi-mode-switch [data-source]').id);
  for(const mode of ['#hifi-mode-draw','#hifi-btn-piping']){await page.locator(mode).click();await frame();await railTools(content,':scope>button',toolId);}
  // The tools for rooms and placed files are offered in General 3D only.
  const workspace=async id=>{await page.locator('#hifi-workspace-button').click();await page.locator(`[data-workspace="${id}"]`).click();await page.waitForFunction(id=>document.getElementById('hifi-shell').dataset.workspace===id,id);await frame();},was=await page.evaluate(()=>document.getElementById('hifi-shell').dataset.workspace);
  await workspace('general-3d');await railTools(content,':scope>button',toolId);await workspace(was);
  const expectedTools=await page.evaluate(()=>[...document.querySelectorAll('button[data-hifi-tool]')].map(b=>b.dataset.hifiTool));assert.equal(new Set(expectedTools).size,48);for(const t of expectedTools)assert.ok(found.has(t),t+' is on no rail');await page.locator('#'+start).click();
  const toolbar=page.locator('#hifi-topbar'),settings=page.locator('.designer-project-settings'),before=await box(toolbar);await settings.locator('summary').click();await frame();assert.equal((await box(toolbar)).height,before.height);for(const l of await settings.locator('.designer-project-settings-menu button').all())await reachable(l);await settings.locator('summary').click();await page.keyboard.press('Escape');
  // The catalogue belongs to the model.
  await page.locator('#hifi-btn-piping').click();await page.locator('#hifi-btn-masterdb').click();const d=page.getByRole('dialog',{name:'Component catalogue'});await d.waitFor();const c=d.getByLabel('Hide conflicting catalogue records');await reachable(c);const cb=await box(c),db=await box(d);assert.ok(cb.width<=24&&cb.height<=24,JSON.stringify(cb));assert.ok(Math.abs(db.x+db.width/2-width/2)<=2);assert.ok(Math.abs(db.y+db.height/2-height/2)<=2);await d.getByRole('button',{name:'Close',exact:true}).click();await page.locator('#'+start).click();
  await tab(three);const panel=page.locator('#hifi-panel-three-edit');found.clear();await railTools(panel.locator('.three-edit-toolbar .hifi-rail-content'),':scope>button',commandId);
  if(commands)assert.deepEqual([...found].sort(),commands);else commands=[...found].sort();assert.ok(commands.length>=44,String(commands.length));rows.push({width,height,commands:commands.length,palette:48,checkbox:cb,dialog:db,settingsStable:true});
 }
 await tab(viewer);return rows;
}
