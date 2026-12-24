import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {throughMenus} from './menu-clicks.mjs';

// CI runs this suite from the repository root and from tests/, so do not use the working directory.
const modelFile = name => fileURLToPath(new URL('../test/' + name, import.meta.url));

async function loadPwTest() {
  for (const spec of ['@playwright/test', 'playwright/test']) {
    try { return await import(spec); } catch {}
  }
  const fallback = path.join(process.env.ENGINEERING_TEST_DEPS || path.dirname(process.execPath), 'node_modules', 'playwright', 'test.mjs');
  return import(pathToFileURL(fallback).href);
}

const { test, expect } = await loadPwTest();

async function openFreshApp(page) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('http://127.0.0.1:3098/index.html?cadSelfCheck=1', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => Boolean(window.__viewerShell && window.__threeEdit && window.__cadCoordinator), null, { timeout: 30000 });
}

test.beforeEach(({page})=>throughMenus(page));
test('Designer cold view, narrow drawers, native modal and source state',async({page})=>{
  await openFreshApp(page);
  await expect(page.locator('#hifi-right-viewbar [data-view="plan"]')).toHaveClass(/active/);
  await page.click('#hifi-btn-piping');
  const origin=await page.evaluate(()=>window._sceneRenderer.pickPlane(0,0,0));
  expect(Math.hypot(origin.x,origin.y,origin.z)).toBeLessThan(1);
  await expect(page.locator('#hifi-btn-piping')).toHaveAttribute('aria-pressed','true');
  await page.click('#hifi-btn-new-dxf');
  await expect(page.locator('#hifi-btn-piping')).toHaveAttribute('aria-pressed','false');
  await page.click('#hifi-btn-save-dwg');
  const dialog=page.getByRole('dialog',{name:'Save DWG As'});
  await expect(dialog).toBeVisible();
  const rect=await dialog.boundingBox();
  expect(rect.x+rect.width/2).toBeCloseTo(720,0);
  expect(rect.y+rect.height/2).toBeCloseTo(450,0);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  const rightFit=await page.evaluate(async()=>{
    const cad=window.__cadCoordinator,renderer=window._sceneRenderer;
    await cad.commandBar.submit('LINE 0,0 1000,0');
    const line=cad.session.document.entities.find(e=>e.type==='LINE');
    cad.session.selectionManager.select([line.id]);
    renderer.setView('right');
    cad.zoomToSelection();
    return renderer._orthoCamera.top-renderer._orthoCamera.bottom;
  });
  expect(rightFit).toBeGreaterThanOrEqual(1000);
  await page.setViewportSize({width:390,height:844});
  const stage=page.locator('#hifi-viewer-stage');
  await expect.poll(async()=>(await stage.boundingBox()).width).toBeGreaterThanOrEqual(350);
  expect((await page.locator('#hifi-viewer-toolbar').boundingBox()).height).toBeLessThan(80);
  const view=page.getByRole('button',{name:'View',exact:true});
  await view.click();
  await expect(view).toHaveAttribute('aria-expanded','true');
  await expect(page.locator('#hifi-right-viewbar [data-view="plan"]')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(view).toHaveAttribute('aria-expanded','false');
  await page.click('#hifi-tab-debug');
  const source=await page.evaluate(()=>window.__debugSnapshot().meta);
  expect(source.domain).toBe('native-cad');
  expect(source.sourceRevision).toBe(1);
});

test('Plain GLB preserves authored sources and a retired recovery request stays closed',async({page})=>{
  await openFreshApp(page);
  const readback=await page.evaluate(async()=>{
    const shell=window.__viewerShell;
    const macro=await window.__macroTerminal.executeInputLine('SUPPORT 2500,0,0 KIND=REST');
    const legacy=shell.getComponents().map(c=>c.id);
    const owned=await shell.getRouteEngine().createPolyline([{x:0,y:0,z:0},{x:3000,y:0,z:0}],{size:'100',odMm:114.3,wallThicknessMm:6.02});
    const blob=await (await fetch('/test/RHBG.glb')).blob();
    const receipt=await shell.openGLBFile(new File([blob],'RHBG.glb'));
    return {macroOk:macro?.ok,legacy,after:shell.getComponents().map(c=>c.id),owned,routeIds:shell.getRouteEngine().getState().model.routes.map(r=>r.id),editable:receipt.editable};
  });
  expect(readback.legacy).toHaveLength(1);
  expect(readback.after).toEqual(readback.legacy);
  expect(readback.routeIds).toContain(readback.owned);
  expect(readback.editable).toBe(false);
  await page.evaluate(async()=>{
    const {EngineeringProjectClient}=await import('/runtime/engineering/project-client.js');
    EngineeringProjectClient.prototype.list=()=>new Promise(resolve=>{window.finishRecoveryList=resolve;});
  });
  await page.click('#hifi-btn-project-recover');
  await page.waitForFunction(()=>typeof window.finishRecoveryList==='function');
  await page.click('#hifi-tab-debug');
  await page.click('#hifi-mode-switch [data-source]');
  await page.evaluate(()=>window.finishRecoveryList([{id:'receipt',name:'Old request',updatedAt:1,revision:1}]));
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('3D Edit shows a scaled external GLB and deletes a standalone support with Undo',async({page})=>{
  await openFreshApp(page);
  await page.evaluate(async()=>{
    const e=window.__viewerShell.getRouteEngine();
    await e.executeAsync({type:'ADD_AUTHORED_COMPONENTS',payload:{components:[{id:'audit-standalone-support',type:'SUPPORT',geometry:{origin:{x:0,y:0,z:0}},attributes:{}}]}});
  });
  await page.getByLabel('GLB reference units').selectOption('0.001');
  await page.locator('#hifi-input-glb').setInputFiles(modelFile('RHBG.glb'));
  await expect.poll(()=>page.evaluate(()=>window.__viewerShell.getRouteEngine().getState().model.reference?.metresPerUnit)).toBe(.001);
  await expect(page.locator('#hifi-project-state')).toContainText('Recovery saved');
  const camera=await page.evaluate(()=>{
    const r=window._sceneRenderer;
    r.setView('right');
    const before=r._camera.getWorldDirection(new (r.getThree().Vector3)());
    r.fitAll();
    return {direction:before.dot(r._camera.getWorldDirection(new (r.getThree().Vector3)())),preset:r._activeViewPreset};
  });
  expect(camera.preset).toBe('right');
  expect(camera.direction).toBeCloseTo(1,8);
  await page.click('#hifi-tab-three-edit');
  const panel=page.locator('#hifi-panel-three-edit');
  const reference=await page.evaluate(()=>{
    const r=window.__threeEdit.renderer,t=r.getThree(),{root,display}=r._glbReference;
    const count={triangles:r._renderer.info.render.triangles,calls:r._renderer.info.render.calls};
    let sourceMeshes=0;root.traverse(node=>{if(node.isMesh)sourceMeshes++;});
    const bounds=object=>new t.Box3().setFromObject(object,true).getSize(new t.Vector3()).x;
    return {...count,sourceMeshes,extent:bounds(root),displayExtent:display&&bounds(display),borrowed:root!==window._sceneRenderer._glbReference.root};
  });
  expect(reference.borrowed).toBe(true);
  expect(reference.extent).toBeCloseTo(1.738,3);
  expect(reference.displayExtent).toBeCloseTo(reference.extent,5);
  expect(reference.sourceMeshes).toBe(283);
  expect(reference.calls).toBeLessThan(15);
  expect(reference.triangles).toBeGreaterThan(10000);
  console.log('AUDIT_RHBG '+JSON.stringify(reference));
  const toggle=panel.getByRole('button',{name:'GLB reference',exact:true});
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed','false');
  expect(await page.evaluate(()=>window.__threeEdit.renderer._glbReference.root.parent)).toBe(null);
  await toggle.click();
  await page.evaluate(()=>window.__threeEdit.select('audit-standalone-support'));
  await panel.locator('[data-command-id="3d.delete"]').click();
  await expect(panel.locator('.three-edit-status')).toContainText('Support deleted');
  await expect(panel.getByRole('region',{name:'Delete engineering scope'})).toHaveCount(0);
  await panel.locator('[data-command-id="3d.undo"]').click();
  await expect.poll(()=>page.evaluate(()=>window.__viewerShell.getRouteEngine().getInlineComponents().some(c=>c.id==='audit-standalone-support'))).toBe(true);
});

test('Large external GLB preserves responsive authored recovery and opts out of contacts by default',async({page})=>{
  await openFreshApp(page);
  const start=Date.now();
  await page.locator('#hifi-input-glb').setInputFiles(modelFile('modern_residential_building_.glb (1).glb'));
  await expect(page.locator('#hifi-project-state')).toContainText('large GLB omitted',{timeout:45_000});
  const loadAndRecoveryMs=Date.now()-start;
  const model=await page.evaluate(()=>({bytes:window.__viewerShell.getRouteEngine().getState().model.reference.bytes.byteLength,triangles:window._sceneRenderer._renderer.info.render.triangles}));
  expect(model.bytes).toBe(84_508_024);
  expect(model.triangles).toBeGreaterThan(1_400_000);
  const ray=await page.evaluate(()=>{
    const r=window._sceneRenderer,T=r.getThree(),root=r._glbReference.root,cast=new T.Raycaster();
    cast.setFromCamera(new T.Vector2(0,0),r._camera);
    const start=performance.now(),fast=cast.intersectObject(root,true),fastMs=performance.now()-start,restore=[];
    root.traverse(mesh=>{if(mesh.isMesh&&mesh.raycast!==T.Mesh.prototype.raycast){const fn=mesh.raycast;mesh.raycast=T.Mesh.prototype.raycast;restore.push(()=>{mesh.raycast=fn;});}});
    const rawStart=performance.now();
    try{
      const raw=cast.intersectObject(root,true);
      return {fastMs,rawMs:performance.now()-rawStart,hits:raw.length,acceleratedMeshes:restore.length,parity:fast.length===raw.length&&fast.every((h,i)=>h.object===raw[i].object&&h.faceIndex===raw[i].faceIndex)};
    }finally{for(const reset of restore)reset();}
  });
  expect(ray.acceleratedMeshes).toBeGreaterThan(0);
  expect(ray.parity).toBe(true);
  await page.click('#hifi-btn-engineering-diagnostics');
  await expect(page.getByLabel('Include external GLB reference')).not.toBeChecked();
  const contactStart=Date.now();
  await page.getByRole('button',{name:'Detailed physical contacts',exact:true}).click();
  await expect(page.getByText(/0 solids · 0 candidate pairs/)).toBeVisible({timeout:15_000});
  console.log('AUDIT_LARGE_GLB '+JSON.stringify({...model,loadAndRecoveryMs,...ray,contactMs:Date.now()-contactStart}));
});

test('F-AUD-01..03 & Debug: Toolbar fit, buildValveDraft orientation, POLAR toggle, Move+Esc, Debug table', async ({ page }) => {
  await openFreshApp(page);

  // 1440px viewport has zero horizontal page overflow
  const overflow = await page.evaluate(() => ({
    scrollW: document.documentElement.scrollWidth,
    clientW: document.documentElement.clientWidth,
  }));
  expect(overflow.scrollW).toBeLessThanOrEqual(overflow.clientW);

  // The schematic must meet both source ports in the current scene axes.
  const valveAlignments = await page.evaluate(async () => {
    const { buildValveDraft } = await import('/js/vendor/buildDraftingScene.js');
    const { toThree } = await import('/geometry/pipe-geometry.js');
    const THREE = window.__viewerShell.renderer.getThree();
    const cases = [
      { id: 'vx', type: 'VALVE', geometry: { bore: 100, ep1: { x: 0, y: 0, z: 0 }, ep2: { x: 400, y: 0, z: 0 }, cp: { x: 200, y: 0, z: 0 } }, attributes: { OD_MM: 114.3, 'FACE-TO-FACE-MM': 400 } },
      { id: 'vy', type: 'VALVE', geometry: { bore: 100, ep1: { x: 0, y: 0, z: 0 }, ep2: { x: 0, y: 400, z: 0 }, cp: { x: 0, y: 200, z: 0 } }, attributes: { OD_MM: 114.3 } },
      { id: 'vz', type: 'VALVE', geometry: { bore: 100, ep1: { x: 0, y: 0, z: 0 }, ep2: { x: 0, y: 0, z: 500 }, cp: { x: 0, y: 0, z: 250 } }, attributes: { OD_MM: 114.3 } },
    ];
    const out = {};
    for (const c of cases) {
      const grp = buildValveDraft(c, 'dark');
      grp.updateMatrixWorld(true);
      const a=toThree(c.geometry.ep1),b=toThree(c.geometry.ep2),axis=b.clone().sub(a).normalize(),p=new THREE.Vector3();
      let min=Infinity,max=-Infinity;
      grp.traverse(mesh=>{
        const vertices=mesh.geometry?.attributes.position;
        if(!vertices)return;
        for(let i=0;i<vertices.count;i++){
          const distance=p.fromBufferAttribute(vertices,i).applyMatrix4(mesh.matrixWorld).sub(a).dot(axis);
          min=Math.min(min,distance);max=Math.max(max,distance);
        }
      });
      out[c.id]={min,max,expected:a.distanceTo(b)};
    }
    return out;
  });
  for(const {min,max,expected} of Object.values(valveAlignments)){
    expect(min).toBeCloseTo(0,6);
    expect(max).toBeCloseTo(expected,6);
  }

  // POLAR toggles cleanly Off -> 45 deg -> Off; non-CAD Move + Esc resets active pill
  await expect(page.locator('#hifi-polar-mode')).toHaveText('POLAR: Off');
  await page.click('#hifi-polar-mode');
  await expect(page.locator('#hifi-polar-mode')).toHaveText('POLAR: 45°');
  await page.click('#hifi-polar-mode');
  await expect(page.locator('#hifi-polar-mode')).toHaveText('POLAR: Off');

  await page.click('#hifi-btn-piping');
  await page.click('#hifi-btn-mode-3d');
  await page.click('#hifi-tool-move');
  await expect(page.locator('#hifi-canvas-active-pill')).toContainText(/move/i);
  await page.keyboard.press('Escape');
  await expect(page.locator('#hifi-canvas-active-pill')).toHaveText('Tool: Select');

  // Engineering Diagnostics scrollbar gutter & Debug Components <th> header layout + Copy JSON feedback
  await page.click('#hifi-btn-engineering-diagnostics');
  const vpLoc = page.locator('.engineering-table-viewport');
  await vpLoc.waitFor({ state: 'visible' });
  const vpStyle = await vpLoc.evaluate((vp) => {
    const cs = getComputedStyle(vp);
    return { scrollbarGutter: cs.scrollbarGutter, paddingRight: cs.paddingRight, boxSizing: cs.boxSizing };
  });
  expect(vpStyle.scrollbarGutter).toContain('stable');
  expect(vpStyle.paddingRight).toBe('6px');
  await page.locator('.engineering-dialog--diagnostics button', { hasText: 'Close' }).click();

  await page.click('#hifi-tab-debug');
  await page.locator('#hifi-debug-nav button').filter({ hasText: /Components/i }).first().click();
  const thBoxes = await page.evaluate(() => [...document.querySelectorAll('#hifi-debug-content .debug-components-table th')].map((el) => {
    const r = el.getBoundingClientRect();
    return { left: r.left, right: r.right };
  }));
  expect(thBoxes.length).toBeGreaterThanOrEqual(4);
  for (let i = 1; i < thBoxes.length; i++) {
    expect(thBoxes[i].left).toBeGreaterThanOrEqual(thBoxes[i - 1].right - 1);
  }
  await page.context().grantPermissions(['clipboard-write']);
  await page.click('#hifi-debug-copy-json');
  await expect(page.locator('#hifi-debug-copy-json')).toHaveText('Copied!');
});

test('F-AUD-04..05: Plan->Fit preserves orientation, Plan->Front resets up, CAD ESC 2-Step & CommandBar fallback', async ({ page }) => {
  await openFreshApp(page);

  await page.click('#hifi-btn-mode-3d');
  await page.evaluate(() => {
    const e = window.__viewerShell.getRouteEngine();
    e.createPolyline([{ x: 0, y: 0, z: 0 }, { x: 4000, y: 0, z: 0 }, { x: 4000, y: 0, z: 2000 }], { size: '100', odMm: 114.3, wallThicknessMm: 6.02 });
  });
  await page.click('.hifi-view-btn[data-view="plan"]');
  await page.click('#hifi-btn-fit-main');
  const camAfterPlanFit = await page.evaluate(() => {
    const r = window.__viewerShell.renderer;
    const d = r._camera.position.clone().sub(r._controls.target).normalize();
    return { preset: r._activeViewPreset, dy: d.y };
  });
  expect(camAfterPlanFit.preset).toBe('plan');
  expect(camAfterPlanFit.dy).toBeGreaterThan(0.95);

  await page.click('.hifi-view-btn[data-view="front"]');
  const camAfterFront = await page.evaluate(() => {
    const r = window.__viewerShell.renderer;
    const d = r._camera.position.clone().sub(r._controls.target).normalize();
    return { preset: r._activeViewPreset, dz: d.z, upY: r._camera.up.y, upZ: r._camera.up.z };
  });
  expect(camAfterFront.preset).toBe('front');
  expect(camAfterFront.upY).toBeGreaterThan(0.95);
  expect(Math.abs(camAfterFront.upZ)).toBeLessThan(0.1);
  expect(camAfterFront.dz).toBeGreaterThan(0.95);

  // CAD Plan -> Fit, ESC: 2-Step with #hifi-cad-cmd-input focused, and active draft command fallback
  await page.click('#hifi-btn-new-dxf');
  await page.click('.hifi-view-btn[data-view="plan"]');
  await page.click('#hifi-btn-fit-viewbar');
  expect(await page.evaluate(() => window.__viewerShell.renderer._activeViewPreset)).toBe('plan');

  await page.click('#hifi-esc-mode');
  await expect(page.locator('#hifi-esc-mode')).toHaveText('ESC: 2-Step');
  const cBox = await page.locator('#hifi-viewer-canvas').boundingBox();
  await page.click('#hifi-tool-line');
  await page.mouse.click(cBox.x + cBox.width * 0.5, cBox.y + cBox.height * 0.5);
  expect(await page.evaluate(() => Boolean(window.__cadCoordinator.draftController.anchorPoint))).toBe(true);
  await page.locator('#hifi-cad-cmd-input').focus();
  await page.keyboard.press('Escape');
  expect(await page.evaluate(() => window.__cadCoordinator.draftController.isToolActive())).toBe(true);
  expect(await page.evaluate(() => window.__cadCoordinator.draftController.anchorPoint)).toBe(null);

  const basis=await page.evaluate(()=>({id:window.__cadSession.document.id,revision:window.__cadSession.document.revision,count:window.__cadSession.document.entities.length}));
  await page.locator('#hifi-cad-cmd-input').fill('LINE 0,0 @1500,0');
  await page.locator('#hifi-cad-cmd-input').press('Enter');
  await page.waitForFunction(b=>{const d=window.__cadSession.document;return d.id===b.id&&d.revision===b.revision+1&&d.entities.length===b.count+1;},basis);
  const created=await page.evaluate(()=>window.__cadSession.document.entities.filter(e=>e.type==='LINE').map(e=>({start:e.geometry.start,end:e.geometry.end})));
  expect(created).toEqual([{start:{x:0,y:0,z:0},end:{x:1500,y:0,z:0}}]);
  await page.keyboard.press('Escape');
  expect(await page.evaluate(() => window.__cadCoordinator.draftController.isToolActive())).toBe(false);
});

test('F-AUD-06: 3D Edit UI, Preview endpoint status, Warnings modal/count, right-drag pan, New 2D stale state', async ({ page }) => {
  await openFreshApp(page);

  await page.click('#hifi-tab-three-edit');
  const panel = page.locator('#hifi-panel-three-edit');
  await panel.waitFor({ state: 'visible' });

  const routeId = await page.evaluate(() => {
    const e = window.__viewerShell.getRouteEngine();
    return e.createPolyline([{ x: 0, y: 0, z: 0 }, { x: 3000, y: 0, z: 0 }], { size: '100', odMm: 114.3, wallThicknessMm: 6.02 });
  });
  await page.waitForFunction((id) => window.__threeEdit.getComponents().some((c) => c.attributes?.ROUTE_ID === id && c.type === 'PIPE'), routeId);
  await page.evaluate((id) => {
    const comp = window.__threeEdit.getComponents().find((c) => c.attributes?.ROUTE_ID === id && c.type === 'PIPE');
    window.__threeEdit.select(comp.id);
  }, routeId);

  // Chevrons, single-row presets, non-wrapped select, non-selectable summary
  await expect(panel.locator('.three-edit-inspector .three-edit-panel-collapse')).toHaveText('›');
  await expect(panel.locator('.three-edit-tree .three-edit-panel-collapse')).toHaveText('‹');
  const uiChecks = await page.evaluate(() => {
    const views = [...document.querySelectorAll('#hifi-panel-three-edit .three-edit-views button')];
    const tops = views.map((b) => Math.round(b.getBoundingClientRect().top));
    const sel = document.querySelector('#hifi-panel-three-edit .three-edit-pick-controls select');
    const summary = document.querySelector('#hifi-panel-three-edit .three-edit-tree summary');
    return {
      viewTopSpread: Math.max(...tops) - Math.min(...tops),
      selectHeight: sel ? Math.round(sel.getBoundingClientRect().height) : 0,
      summaryUserSelect: summary ? getComputedStyle(summary).userSelect : '',
    };
  });
  expect(uiChecks.viewTopSpread).toBeLessThanOrEqual(4);
  expect(uiChecks.selectHeight).toBeLessThanOrEqual(36);
  expect(uiChecks.summaryUserSelect).toBe('none');

  // Warnings modal centered + Close button; Preview endpoint updates .three-edit-status; validation error skips Warnings (N)
  const warnBtn = panel.getByRole('button', { name: /^Warnings \(\d+\)$/ });
  const warnTextBefore = await warnBtn.textContent();
  await warnBtn.click();
  const warnDialogBox = await panel.locator('.three-edit-warnings[open]').boundingBox();
  expect(warnDialogBox).toBeTruthy();
  expect(warnDialogBox.x).toBeGreaterThan(200);
  expect(warnDialogBox.y).toBeGreaterThan(80);
  await panel.locator('.three-edit-warnings[open] button', { hasText: 'Close' }).click();

  await panel.getByRole('button', { name: 'Edit endpoint', exact: true }).click();
  const epForm = panel.getByRole('form', { name: 'Viewport XYZ endpoint editor' });
  await epForm.getByLabel('Viewport endpoint Y mm').fill('250');
  await epForm.getByRole('button', { name: 'Preview endpoint', exact: true }).click();
  await expect(epForm.getByRole('status')).toContainText('changed route(s)');
  await expect(panel.locator('.three-edit-status')).toContainText('changed route(s)');

  await epForm.getByLabel('Viewport endpoint Y mm').fill('');
  await epForm.getByRole('button', { name: 'Preview endpoint', exact: true }).click();
  await expect(warnBtn).toHaveText(warnTextBefore);

  // Right-drag pan on canvas must NOT open .three-edit-context; stationary right-click opens it
  const canvasBox = await panel.locator('.three-edit-canvas').boundingBox();
  const cx = canvasBox.x + canvasBox.width * 0.5, cy = canvasBox.y + canvasBox.height * 0.5;
  await page.mouse.move(cx, cy);
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(cx + 30, cy + 12, { steps: 4 });
  await page.mouse.up({ button: 'right' });
  await expect(panel.locator('.three-edit-context')).toBeHidden();

  await page.mouse.click(cx, cy, { button: 'right' });
  await expect(panel.locator('.three-edit-context')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(panel.locator('.three-edit-context')).toBeHidden();

  // Piping inspector value present before New 2D, then cleared after New 2D
  expect(await panel.locator('.three-edit-inspector').textContent()).toContain('114.3');
  await page.click('#hifi-mode-switch [data-source]');
  await page.click('#hifi-btn-new-dxf');
  await page.click('#hifi-tab-three-edit');
  const inspTextAfterNew2d = await panel.locator('.three-edit-inspector').textContent();
  expect(inspTextAfterNew2d).not.toContain('114.3');
  expect(inspTextAfterNew2d).toMatch(/Selection\s*(—|Select geometry)/);
});

test('F-AUD-07: Managed-stage SJSON envelope, warnings sync, sticky tree header, snap HUD containment, and green support preview/move', async ({ page }) => {
  await openFreshApp(page);
  const makeEnvelope = (warnCount, pipeCount = 1) => ({
    schema: 'inputxml-managed-stage/v1',
    objects: [{
      type: 'BRANCH',
      name: 'PIPE AUTO /ASIM-TEST-6"-S8811951-91261M7-HC-01/B2-LONG-PIPELINE-NAME',
      attributes: { REF: '=2000/B2', HREF: warnCount >= 1 ? '/OUTSIDE-HREF' : '', TREF: warnCount >= 2 ? '/OUTSIDE-TREF' : '', HPOS: { x: 0, y: 0, z: 0 }, TPOS: { x: pipeCount * 500, y: 0, z: 0 }, ABORE: '100mm', LBORE: '100mm' },
      children: [
        ...Array.from({ length: pipeCount }, (_, i) => ({
          type: 'PIPE',
          name: `PIPE-${i}`,
          attributes: { REF: `=2000/P${i}`, APOS: { x: i * 500, y: 0, z: 0 }, LPOS: { x: (i + 1) * 500, y: 0, z: 0 }, ABORE: '100mm', LBORE: '100mm' },
          enrichedAttributes: { nominalBoreMm: 100, pipeOdMm: 114.3, wallThicknessMm: 6.02 },
        })),
        { type: 'SUPPORT', name: 'SUP-HOSTED/SREF', attributes: { REF: '=2000/SUP-HOSTED', NAME: 'SUP-HOSTED/SREF', POS: { x: 250, y: 0, z: 0 } } },
      ],
    }],
  });

  await page.click('#hifi-tab-three-edit');
  const panel = page.locator('#hifi-panel-three-edit');
  await page.locator('#hifi-three-edit-import').setInputFiles({
    name: 'managed-warn-1.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(makeEnvelope(1, 1))),
  });
  await expect(panel.getByRole('button', { name: 'Warnings (1)', exact: true })).toBeVisible({ timeout: 20000 });

  page.on('dialog', (d) => d.accept());
  await page.click('#hifi-mode-switch [data-source]');
  await page.locator('#hifi-input-pcf').setInputFiles({
    name: 'managed-warn-2.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(makeEnvelope(2, 45))),
  });
  await page.click('#hifi-tab-three-edit');
  await expect(panel.getByRole('button', { name: 'Warnings (2)', exact: true })).toBeVisible({ timeout: 20000 });
  await page.waitForFunction(() => (window.__threeEdit?.renderer?._symbolGroup?.children?.length || 0) > 0, null, { timeout: 20000 });

  // Sticky tree header stays anchored inside scrolling Model tree
  const sticky = await page.evaluate(() => {
    const tree = document.querySelector('#hifi-panel-three-edit .three-edit-tree');
    const h3 = tree?.querySelector('h3');
    tree.scrollTop = 260;
    const tr = tree.getBoundingClientRect(), hr = h3.getBoundingClientRect();
    return { scrollTop: tree.scrollTop, pos: getComputedStyle(h3).position, visible: hr.top >= tr.top - 1 && hr.bottom <= tr.bottom };
  });
  expect(sticky.pos).toBe('sticky');
  expect(sticky.scrollTop).toBeGreaterThan(0);
  expect(sticky.visible).toBe(true);

  await panel.getByLabel('Precision HUD placement').selectOption('floating');
  await panel.locator('.three-edit-tree .three-edit-row', { hasText: 'PIPE-0' }).click();
  await panel.getByRole('button', { name: 'Move', exact: true }).click();
  const hudForm = panel.locator('.three-edit-floating-hud .viewport-endpoint-editor');
  await expect(hudForm).toBeVisible();

  // Snap HUD CSS containment regression check (long option select inside > div + .designer-context-menu buttons)
  const hudBoxCheck = await page.evaluate(() => {
    const form = document.querySelector('#hifi-panel-three-edit .three-edit-floating-hud .viewport-endpoint-editor');
    const wrap = document.createElement('div');
    const sel = document.createElement('select');
    const opt = document.createElement('option');
    opt.textContent = 'uxml:PIPE%20AUTO%20'.repeat(10);
    sel.append(opt);
    const b1 = document.createElement('button');
    b1.type = 'button';
    b1.textContent = 'Use source feature';
    wrap.append(sel, b1);
    form.insertBefore(wrap, form.lastElementChild);
    const metrics = {
      scrollW: form.scrollWidth,
      clientW: form.clientWidth,
      formW: form.getBoundingClientRect().width,
      btnW: b1.getBoundingClientRect().width,
    };
    wrap.remove();
    return metrics;
  });
  expect(hudBoxCheck.scrollW).toBeLessThanOrEqual(hudBoxCheck.clientW + 1);
  expect(hudBoxCheck.formW).toBeLessThanOrEqual(491);
  expect(hudBoxCheck.btnW).toBeLessThan(250);

  const symCenterBefore = await page.evaluate(() => {
    const r = window.__threeEdit.renderer, T = r.getThree();
    return new T.Box3().setFromObject(r._symbolGroup).getCenter(new T.Vector3()).toArray();
  });

  await hudForm.getByLabel('Viewport endpoint Y mm').fill('500');
  await hudForm.getByRole('button', { name: 'Preview endpoint', exact: true }).click();
  await expect(hudForm.getByRole('status')).toContainText('1 changed support(s)');

  const previewCheck = await page.evaluate(() => {
    const r = window.__threeEdit.renderer, ghost = r._scene.getObjectByName('three-edit-prepared-network-preview');
    const ghostColors = new Set(); let greenHex = null;
    ghost?.traverse((n) => { if (n.isMesh && n.material?.color) ghostColors.add('#' + n.material.color.getHexString()); });
    r._symbolGroup?.traverse((n) => { if (!greenHex && n.isMesh && n.material?.color) greenHex = '#' + n.material.color.getHexString(); });
    return { ghostColors: [...ghostColors], greenHex };
  });
  expect(previewCheck.ghostColors).toContain('#67e8f9');
  expect(previewCheck.ghostColors).toContain('#f59e0b');
  expect(previewCheck.greenHex).toBe('#00c853');

  await hudForm.getByRole('button', { name: 'Apply endpoint', exact: true }).click();
  await page.waitForFunction(() => {
    const sup = window.__viewerShell?.getRouteEngine()?.getState()?.model?.components?.find((c) => c.type === 'SUPPORT');
    return sup && Math.abs(sup.geometry.origin.y - 500) < 1e-6;
  }, null, { timeout: 15000 });
  const symCenterAfter = await page.evaluate(() => {
    const r = window.__threeEdit.renderer, T = r.getThree();
    return new T.Box3().setFromObject(r._symbolGroup).getCenter(new T.Vector3()).toArray();
  });
  const distMoved = Math.hypot(symCenterAfter[0] - symCenterBefore[0], symCenterAfter[1] - symCenterBefore[1], symCenterAfter[2] - symCenterBefore[2]);
  expect(Math.abs(distMoved - 0.5)).toBeLessThan(0.02);

  // Exercise real route-worker compact result and publication, not a mocked transport.
  const lifecycle=await page.evaluate(async()=>{
    const engine=window.__viewerShell.getRouteEngine();
    const {createCommand,CommandTypes}=await import('/editor/command-types.js');
    const get=()=>engine.getState().model.components.find(c=>c.type==='SUPPORT');
    const before=structuredClone(get()),route=engine.getState().model.routes.find(r=>r.id===before.metadata.advisoryHostRouteId);
    const segment=route.segments.find(s=>s.id===before.metadata.advisoryHostSegmentId);
    const a=route.nodes.find(n=>n.id===segment.from),b=route.nodes.find(n=>n.id===segment.to);
    // Split away from the support. Exact segment provenance must either
    // survive or become explicitly unresolved, never a stale host.
    const point={x:a.x+(b.x-a.x)*.75,y:a.y+(b.y-a.y)*.75,z:a.z+(b.z-a.z)*.75};
    const command=createCommand(CommandTypes.ROUTE_SPLIT_SEGMENT,{routeId:route.id,segmentId:segment.id,point});
    await engine.executePrepared([command]);
    const after=structuredClone(get()),live=engine.getState().model.routes;
    const {resolveAdvisoryHost}=await import('/core/engineering/advisory-support-association.js');
    const valid=after.metadata.advisoryHostRouteId?Boolean(resolveAdvisoryHost(after,live)):after.metadata.advisoryHostStatus==='UNRESOLVED';
    const undo=await engine.undoAsync(),restored=structuredClone(get());
    return {valid,undo,geometry:JSON.stringify(after.geometry)===JSON.stringify(before.geometry),restored:JSON.stringify(restored.metadata)===JSON.stringify(before.metadata)};
  });
  expect(lifecycle).toEqual({valid:true,undo:true,geometry:true,restored:true});
});

test('F-A39 valve schematic world vertex projection meets source ports across 18 conflicts',async({page})=>{
 await openFreshApp(page);
 const measurements=await page.evaluate(async()=>{
  const {buildValveDraft}=await import('/js/vendor/buildDraftingScene.js');
  const {toThree}=await import('/geometry/pipe-geometry.js');
  const THREE=window.__viewerShell.renderer.getThree(),rows=[];
  for(const axis of ['x','y','z'])for(const sign of [-1,1])for(const faceToFaceMm of [400,500,600]){
   const ep1={x:100,y:200,z:300},ep2={...ep1};ep2[axis]+=500*sign;
   const c={id:'valve',type:'VALVE',geometry:{bore:100,ep1,ep2,faceToFaceMm},attributes:{}};
   const group=buildValveDraft(c,'NavisDark');group.updateMatrixWorld(true);
   const a=toThree(ep1),b=toThree(ep2),dir=b.clone().sub(a).normalize(),p=new THREE.Vector3();let min=Infinity,max=-Infinity;
   group.traverse(mesh=>{const pos=mesh.geometry?.attributes?.position;if(!pos)return;for(let i=0;i<pos.count;i++){p.fromBufferAttribute(pos,i).applyMatrix4(mesh.matrixWorld).sub(a);const x=p.dot(dir);min=Math.min(min,x);max=Math.max(max,x);}});
   rows.push({axis,sign,faceToFaceMm,min,max,expected:a.distanceTo(b),warning:group.userData.geometryWarning,unchanged:c.geometry.faceToFaceMm===faceToFaceMm});
   group.traverse(n=>{n.geometry?.dispose();n.material?.dispose?.();});
  }
  return rows;
 });
 expect(measurements.length).toBe(18);
 for(const r of measurements){expect(Math.abs(r.min)).toBeLessThan(1e-6);expect(Math.abs(r.max-r.expected)).toBeLessThan(1e-6);expect(r.warning.includes('differs from port span')).toBe(r.faceToFaceMm!==500);expect(r.unchanged).toBe(true);}
});

// R03A: reuse actual warning ownership and public camera interface, not a duplicate modal or render engine.
test('GF1 warning modal retires on explicit close, Escape and actual workspace deactivation; source unchanged',async({page})=>{
 await openFreshApp(page);await page.click('#hifi-tab-three-edit');const panel=page.locator('#hifi-panel-three-edit'),b=panel.getByRole('button',{name:/^Warnings \(\d+\)$/}),d=panel.getByRole('dialog',{name:'Source and operation warnings'});
 const witness=()=>page.evaluate(()=>{const e=window.__viewerShell.getRouteEngine();return {model:JSON.stringify(e.getState().model),revision:e.getModelRevision(),undo:e.getState().history.undoStack.length};});const before=await witness();
 for(const close of ['button','escape','deactivate']){await b.click();await expect(d).toBeVisible();if(close==='button')await d.getByRole('button',{name:'Close',exact:true}).click();else if(close==='escape')await page.keyboard.press('Escape');else{await page.evaluate(()=>window.__threeEdit.setActive(false));await expect(d).toBeHidden();await page.evaluate(()=>window.__threeEdit.setActive(true));}await expect(d).toBeHidden();expect(await witness()).toEqual(before);}
 await b.click();await expect(d).toBeVisible();await d.getByRole('button',{name:'Close',exact:true}).click();await page.click('#hifi-mode-switch [data-source]');expect(await witness()).toEqual(before);
});
test('GF2 public Three Edit fit retains each chosen orthographic direction and geometry',async({page})=>{
 await openFreshApp(page);await page.evaluate(()=>window.__viewerShell.getRouteEngine().createPolyline([{x:0,y:0,z:0},{x:3000,y:0,z:0},{x:3000,y:1500,z:250}],{size:'100',odMm:114.3,wallThicknessMm:6.02}));await page.click('#hifi-tab-three-edit');const p=page.locator('#hifi-panel-three-edit'),views=p.locator('.three-edit-views');
 await page.waitForFunction(()=>window.__threeEdit?.renderer&&window.__threeEdit.getComponents().some(c=>c.type==='PIPE'));const receipts=await page.evaluate(()=>{const a=window.__threeEdit,e=window.__viewerShell.getRouteEngine(),model=JSON.stringify(e.getState().model),r=a.renderer,read=()=>({preset:r._activeViewPreset,dir:r._camera.position.clone().sub(r._controls.target).normalize().toArray(),up:r._camera.up.toArray()});return {model,receipts:['plan','bottom','front','back','left','right'].map(preset=>{r.setView(preset);const before=read();a.fit();return {preset,before,after:read()};}),after:JSON.stringify(e.getState().model)};});
 expect(receipts.model).toBe(receipts.after);for(const x of receipts.receipts){expect(x.after.preset).toBe(x.before.preset);expect(Math.hypot(...x.after.dir.map((v,i)=>v-x.before.dir[i]))).toBeLessThan(1e-6);expect(Math.hypot(...x.after.up.map((v,i)=>v-x.before.up[i]))).toBeLessThan(1e-6);}expect(await views.getByRole('button',{name:'Fit',exact:true}).isVisible()).toBe(true);
});
