/**
 * Browser verification for isolated <dialog><iframe> ISO Studio & Plan Drawing Studio:
 * - Zero host CSS leakage, clean dialog open/close lifecycle
 * - Zero clipped/hidden sidebar controls behind footer.sheet-bar
 * - Standalone Load .DWF/.XML (W3D + XML) + SVG & PDF 1.4 export + error toast handling
 * - Plan Studio live Sample 4, data-driven H6 MTO update, A3 3-sheet CAD, CSV, UXML v2.1, PDF
 *   node tests/site/iso-plan-popups-browser.mjs --site reports/site
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { frame, openBrowser, openEditor, openProject, option, serve } from './harness.mjs';
import { openUxmlZip, readUxmlContainer } from '../../js/popups/shared/uxml-transport.js';

const site = await serve(option('--site', 'reports/site'));
const browser = await openBrowser();
const done = text => console.log('ok - ' + text);

async function triggerDownload(page, locator) {
  const [dl] = await Promise.all([
    page.waitForEvent('download', { timeout: 15000 }),
    locator.click(),
  ]);
  const bytes = readFileSync(await dl.path());
  return { name: dl.suggestedFilename(), bytes, text: bytes.toString('utf8') };
}

function mkZipDwf() {
  const enc = new TextEncoder(), files = [], bytes = [], push = b => bytes.push(b), ascii = s => { for (let i = 0; i < s.length; i++) push(s.charCodeAt(i)); };
  const i32 = v => { const a = new ArrayBuffer(4); new DataView(a).setInt32(0, v, true); bytes.push(...new Uint8Array(a)); };
  const f32 = v => { const a = new ArrayBuffer(4); new DataView(a).setFloat32(0, v, true); bytes.push(...new Uint8Array(a)); };
  ascii(';; HSF V10.00 \n');
  push(0x28); push(19); ascii('?Include Library/P1');
  push(0x53); push(0x10); push(0x00); i32(8);
  for (const [x, y, z] of [[0, -50, -50], [800, -50, -50], [800, 50, -50], [0, 50, -50], [0, -50, 50], [800, -50, 50], [800, 50, 50], [0, 50, 50]]) { f32(x); f32(y); f32(z); }
  const fl = [3, 0, 1, 2, 3, 0, 2, 3, 3, 4, 5, 6, 3, 4, 6, 7, 3, 0, 1, 5, 3, 0, 5, 4, 3, 1, 2, 6, 3, 1, 6, 5, 3, 2, 3, 7, 3, 2, 7, 6, 3, 3, 0, 4, 3, 3, 4, 7];
  push(1); i32(1 + fl.length); push(8); for (const idx of fl) push(idx); push(0x29);
  push(0x28); push(4); ascii('Root'); push(0x71);
  push(0x28); push(4); ascii('L100'); push(0x71);
  push(0x28); push(4); ascii('P100'); push(0x71); push(0x25); for (const v of [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]) f32(v);
  push(0x3c); push(19); ascii('?Include Library/P1'); push(0x29); push(0x29); push(0x29); push(0x00);
  files.push(['com.autodesk.dwf.eModel_b/m.xml', '<eModel:Objects xmlns:eModel="DWF-eModel:1.0" xmlns:eCommon="DWF-eCommon:1.0"><eModel:Object id="obj_2"><eCommon:Property category="Identity" name="Pipeline" value="DWF-LINE-1"/><eCommon:Property category="Identity" name="ComponentId" value="P100"/><eCommon:Property category="Identity" name="Type" value="PIPE"/></eModel:Object></eModel:Objects>']);
  files.push(['com.autodesk.dwf.eModel_b/m.w3d', new Uint8Array(bytes)]);
  const locals = [], centrals = []; let off = 0;
  for (const [nm, dt] of files) {
    const nb = enc.encode(nm), db = dt instanceof Uint8Array ? dt : enc.encode(dt);
    const lfh = new Uint8Array(30 + nb.length), ldv = new DataView(lfh.buffer);
    ldv.setUint32(0, 0x04034b50, true); ldv.setUint16(4, 20, true); ldv.setUint32(18, db.length, true); ldv.setUint32(22, db.length, true); ldv.setUint16(26, nb.length, true); lfh.set(nb, 30); locals.push(lfh, db);
    const cd = new Uint8Array(46 + nb.length), cdv = new DataView(cd.buffer);
    cdv.setUint32(0, 0x02014b50, true); cdv.setUint16(4, 20, true); cdv.setUint16(6, 20, true); cdv.setUint32(20, db.length, true); cdv.setUint32(24, db.length, true); cdv.setUint16(28, nb.length, true); cdv.setUint32(42, off, true); cd.set(nb, 46); centrals.push(cd); off += lfh.length + db.length;
  }
  const cdSize = centrals.reduce((s, a) => s + a.length, 0), eocd = new Uint8Array(22), edv = new DataView(eocd.buffer);
  edv.setUint32(0, 0x06054b50, true); edv.setUint16(8, files.length, true); edv.setUint16(10, files.length, true); edv.setUint32(12, cdSize, true); edv.setUint32(16, off, true);
  const out = new Uint8Array(off + cdSize + 22); let q = 0; for (const c of [...locals, ...centrals, eocd]) { out.set(c, q); q += c.length; }
  return Buffer.from(out);
}

async function run() {
  const { context, page, errors, dialogs } = await openEditor(browser, site.url);
  page.setDefaultTimeout(12000);
  await openProject(page, frame, 11);

  const hostBgBefore = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);

  const openExportMenu = async () => {
    const isOpen = await page.locator('#hifi-menu-export:popover-open').count();
    if (!isOpen) await page.click('#hifi-menu-export-button');
    await page.locator('#hifi-menu-export:popover-open').waitFor();
  };

  // 1. Export menu visibility in Plant vs General 3D
  await openExportMenu();
  await page.locator('#hifi-btn-iso-studio').waitFor({ state: 'visible' });
  assert.equal(await page.locator('#hifi-btn-iso-studio').isVisible(), true);
  assert.equal(await page.locator('#hifi-btn-plan-studio').isVisible(), true);
  assert.equal(await page.locator('#hifi-btn-export-dwf').isVisible(), true);
  assert.equal(await page.locator('#hifi-btn-export-uxmlgz').isVisible(), true);
  assert.equal(await page.locator('#hifi-btn-export-uxmlz').isVisible(), true);
  await page.keyboard.press('Escape');

  await page.click('#hifi-workspace-button');
  await page.click('[data-workspace="general-3d"]');
  await page.waitForFunction(() => document.getElementById('hifi-shell').dataset.workspace === 'general-3d');
  await openExportMenu();
  assert.equal(await page.locator('#hifi-btn-iso-studio').isVisible(), false);
  assert.equal(await page.locator('#hifi-btn-plan-studio').isVisible(), false);
  assert.equal(await page.locator('#hifi-btn-export-dwf').isVisible(), false);
  assert.equal(await page.locator('#hifi-btn-export-uxmlgz').isVisible(), false);
  assert.equal(await page.locator('#hifi-btn-export-uxmlz').isVisible(), false);
  await page.keyboard.press('Escape');

  await page.click('#hifi-workspace-button');
  await page.click('[data-workspace="plant"]');
  await page.waitForFunction(() => document.getElementById('hifi-shell').dataset.workspace === 'plant');

  await page.evaluate(() => {
    const r = window.__viewerShell.getRouteEngine().getRoutes()[0];
    const id = `route:${r.id}:seg:${r.segments[0].id}`;
    window.__viewerShell.setSharedSelection([id], id);
  });

  // 2. ISO Studio isolated modal (<dialog> + <iframe>)
  await page.click('#hifi-menu-export-button');
  await page.click('#hifi-btn-iso-studio');
  await page.locator('.iso-studio-dialog[open]').waitFor();
  const isoFrame = page.frameLocator('.iso-studio-dialog iframe');
  await isoFrame.locator('#btnSyncSel').waitFor();

  // Host body CSS must be unpolluted while isolated iframe is open
  assert.equal(await page.evaluate(() => getComputedStyle(document.body).backgroundColor), hostBgBefore);

  // Verify sidebar controls & split buttons never collide behind footer.sheet-bar
  const layoutCheck = await page.locator('.iso-studio-dialog iframe').evaluate(fr => {
    const d = fr.contentDocument, aside = d.querySelector('aside'), footer = d.querySelector('footer.sheet-bar');
    aside.scrollTop = aside.scrollHeight;
    const ar = aside.getBoundingClientRect(), frRect = footer.getBoundingClientRect();
    const btn = d.getElementById('presetSplit5').getBoundingClientRect();
    return { asideBottom: Math.round(ar.bottom), footerTop: Math.round(frRect.top), btnH: Math.round(btn.height), btnBottom: Math.round(btn.bottom) };
  });
  assert.ok(layoutCheck.asideBottom <= layoutCheck.footerTop + 1 && layoutCheck.btnH >= 18 && layoutCheck.btnBottom <= layoutCheck.footerTop + 1);

  // Malformed JSON error toast check (non-blocking UI banner, no uncaught throw)
  await isoFrame.locator('#planFileInput').setInputFiles({ name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from('{bad json') });
  await isoFrame.locator('#isoErrorToast.show').waitFor();
  await isoFrame.locator('#isoDismissErr').click();

  // Standalone DWF (W3D+XML) loading via #dwfFileInput
  await isoFrame.locator('#dwfFileInput').setInputFiles({ name: 'test_3d.dwf', mimeType: 'application/octet-stream', buffer: mkZipDwf() });
  await page.locator('.iso-studio-dialog iframe').evaluate(() => true);
  await isoFrame.locator('#statsPill').filter({ hasText: /W3D\+XML/ }).waitFor();

  await isoFrame.locator('#btnSyncAll').click();
  await isoFrame.locator('#sheetTabs .sheet-tab').first().waitFor();
  const isoSvg = await triggerDownload(page, isoFrame.locator('#btnExportSvg'));
  assert.ok(isoSvg.text.includes('<svg') && isoSvg.text.includes('BILL OF MATERIALS'));
  const isoPdf = await triggerDownload(page, isoFrame.locator('#btnExportPdf'));
  assert.ok(isoPdf.text.startsWith('%PDF-1.4') && isoPdf.text.trim().endsWith('%%EOF'));

  await isoFrame.locator('#btnCloseStudio').click();
  await page.waitForFunction(() => document.querySelectorAll('dialog[open]').length === 0);
  done('ISO Studio isolated dialog verified (zero host CSS leak, layout clean, DWF W3D+XML, error toast, SVG/PDF)');

  // 3. Plan Drawing Studio isolated modal (<dialog> + <iframe>)
  await page.click('#hifi-menu-export-button');
  await page.click('#hifi-btn-plan-studio');
  await page.locator('.plan-studio-dialog[open]').waitFor();
  const planFrame = page.frameLocator('.plan-studio-dialog iframe');
  await planFrame.locator('#syncEditorSelBtn').waitFor();

  // Sample 4 parity + dynamic H6 moment change
  await planFrame.locator('#sampleSwitch button[data-sample="sample4"]').click();
  assert.equal((await planFrame.locator('#kpiGross').textContent()).trim(), '2011.514 kg');
  await planFrame.locator('button[data-cycle="H6"]').click();
  assert.notEqual((await planFrame.locator('#kpiGross').textContent()).trim(), '2011.514 kg');

  await planFrame.locator('#modeTabs button[data-mode="pdf"]').click();
  assert.equal(await planFrame.locator('#pdfPreviewStage .cad-sheet').count(), 2);
  assert.equal(await planFrame.locator('#pdfPreviewStage .sht3-page').count(), 1);

  await planFrame.locator('#syncEditorSelBtn').click();
  assert.match(await planFrame.locator('#schemaVersionBadge').textContent(), /UXML v1 -> v2\.1 Upgraded/);

  const planCsv = await triggerDownload(page, planFrame.locator('#exportCsvBtn'));
  assert.match(planCsv.text, /"Gross steel subtotal"/);
  // H6 was changed on the sample above; the loaded model keeps its own choices.
  assert.match(await planFrame.locator('[data-hid="H6"]').getAttribute('title'), /As in the loaded file/);
  const planUxml = await triggerDownload(page, planFrame.locator('#exportUxmlBtn'));
  assert.ok(planUxml.text.includes('uxml-topology-v2.1') && planUxml.text.includes('<MtoSnapshot'));
  const planUxmlGz = await triggerDownload(page, planFrame.locator('#exportUxmlGzBtn'));
  assert.equal(planUxmlGz.bytes[0], 0x1f);
  assert.equal(planUxmlGz.bytes[1], 0x8b);
  assert.ok(planUxmlGz.name.endsWith('.uxmlgz'));
  const planUxmlZ = await triggerDownload(page, planFrame.locator('#exportUxmlZBtn'));
  assert.equal(planUxmlZ.bytes[0], 0x50);
  assert.equal(planUxmlZ.bytes[1], 0x4b);
  assert.ok(planUxmlZ.name.endsWith('.uxmlz'));
  const planZPkg = await openUxmlZip(planUxmlZ.bytes);
  assert.equal(planZPkg.manifest.format, 'steel-sections/uxmlz-v1');
  assert.ok(planZPkg.manifest.entries.some(e => e.path === 'drawings/bent.svg'));
  assert.ok((await readUxmlContainer(planUxmlGz.bytes)).text.includes('uxml-topology-v2.1'));

  // Import .uxmlgz, .uxmlz, and custom future schema v9.1 into Plan Studio without blockers
  await planFrame.locator('#uxmlFileInput').setInputFiles({ name: 'roundtrip.uxmlgz', mimeType: 'application/gzip', buffer: planUxmlGz.bytes });
  await planFrame.locator('#planFooterStatus').filter({ hasText: /\[GZIP\]|uxml-topology-v2\.1/ }).waitFor();
  await planFrame.locator('#uxmlFileInput').setInputFiles({ name: 'roundtrip.uxmlz', mimeType: 'application/zip', buffer: planUxmlZ.bytes });
  await planFrame.locator('#planFooterStatus').filter({ hasText: /\[UXMLZ\]|uxml-topology-v2\.1/ }).waitFor();
  await planFrame.locator('#uxmlFileInput').setInputFiles({
    name: 'future-v9.uxml',
    mimeType: 'application/xml',
    buffer: Buffer.from('<UXML schemaVersion="uxml-topology-v9.1"><Anchors><Item data=\'{"id":"A1","role":"EP1","point":{"x":0,"y":0,"z":4500}}\'/><Item data=\'{"id":"A2","role":"EP2","point":{"x":5000,"y":0,"z":4500}}\'/></Anchors><Components><Item data=\'{"id":"B1","type":"STEEL-MEMBER","sectionRef":"UB 254x146x31","anchorIds":["A1","A2"]}\'/></Components></UXML>'),
  });
  await planFrame.locator('#schemaVersionBadge').filter({ hasText: /Compat \(uxml-topology-v9\.1\)/ }).waitFor();
  assert.equal(await planFrame.locator('#planErrorToast.show').count(), 0);

  // A version-2 file leaves as it came until something is changed, and then only that has changed.
  await planFrame.locator('#uxmlFileInput').setInputFiles({ name: 'plan-v21.uxmlz', mimeType: 'application/zip', buffer: planUxmlZ.bytes });
  await planFrame.locator('#schemaVersionBadge').filter({ hasText: 'UXML v2.1 Native' }).waitFor();
  const unchanged = await triggerDownload(page, planFrame.locator('#exportUxmlBtn'));
  assert.equal(unchanged.text, planUxml.text);
  await planFrame.locator('[data-hid="H4"]').click();
  const changed = await triggerDownload(page, planFrame.locator('#exportUxmlBtn')), lines = text => text.split('\n');
  assert.match(changed.name, /_edited\.uxml$/);
  assert.ok(changed.text.includes('PLAN-STUDIO-H4') && lines(changed.text).filter(l => !lines(planUxml.text).includes(l)).length <= 2);
  // A cut-off file is refused and the model on screen stays.
  await planFrame.locator('#uxmlFileInput').setInputFiles({ name: 'cut.uxml', mimeType: 'application/xml', buffer: Buffer.from(planUxml.text.slice(0, -40)) });
  await planFrame.locator('#planErrorToast.show').filter({ hasText: 'Incomplete UXML' }).waitFor();
  await planFrame.locator('#planDismissErr').click();
  if (process.env.SHOTS) for (const mode of ['bent', 'plan', 'pdf']) { await planFrame.locator(`#modeTabs button[data-mode="${mode}"]`).click(); await page.screenshot({ path: `${process.env.SHOTS}/plan-${mode}.png` }); }

  const planPdf = await triggerDownload(page, planFrame.locator('#exportPdfBtn'));
  assert.ok(planPdf.text.startsWith('%PDF-1.4') && planPdf.text.includes('/Count 3'));

  await planFrame.locator('#btnCloseStudio').click();
  await page.waitForFunction(() => document.querySelectorAll('dialog[open]').length === 0);
  done('Plan Drawing Studio isolated dialog verified (H6 MTO live delta, A3, CSV, UXML v2.1, UXML.GZ, UXMLZ, v9 compat, PDF)');

  // 4. Main editor Export & Re-Import for .uxmlgz / .uxml.gz / .uxmlz + Plan Studio v2.1 .uxmlz
  const mainGz = await triggerDownload(page, page.locator('#hifi-btn-export-uxmlgz'));
  assert.equal(mainGz.bytes[0], 0x1f);
  assert.equal(mainGz.bytes[1], 0x8b);
  assert.ok(mainGz.name.endsWith('.uxmlgz'));

  const mainZ = await triggerDownload(page, page.locator('#hifi-btn-export-uxmlz'));
  assert.equal(mainZ.bytes[0], 0x50);
  assert.equal(mainZ.bytes[1], 0x4b);
  assert.ok(mainZ.name.endsWith('.uxmlz'));
  const mainZPkg = await openUxmlZip(mainZ.bytes);
  assert.equal(mainZPkg.manifest.format, 'steel-sections/uxmlz-v1');
  assert.equal((await readUxmlContainer(mainGz.bytes)).format, 'GZIP');
  assert.equal((await readUxmlContainer(mainZ.bytes)).format, 'UXMLZ');

  await page.locator('#hifi-input-pcf').setInputFiles({ name: 'reopen.uxmlgz', mimeType: 'application/gzip', buffer: mainGz.bytes });
  await page.waitForFunction(() => /\[GZIP\]/.test(document.getElementById('hifi-status-text')?.textContent || ''));
  await page.locator('#hifi-input-pcf').setInputFiles({ name: 'reopen.uxml.gz', mimeType: 'application/gzip', buffer: mainGz.bytes });
  await page.waitForFunction(() => window.__viewerShell.getLastLoadMeta?.().sourceName === 'reopen.uxml.gz');
  assert.match(await page.locator('#hifi-status-text').textContent(), /\[GZIP\]/);
  await page.locator('#hifi-input-pcf').setInputFiles({ name: 'reopen.uxmlz', mimeType: 'application/zip', buffer: mainZ.bytes });
  await page.waitForFunction(() => window.__viewerShell.getLastLoadMeta?.().sourceName === 'reopen.uxmlz');
  assert.match(await page.locator('#hifi-status-text').textContent(), /\[UXMLZ\]/);
  await page.locator('#hifi-input-pcf').setInputFiles({ name: 'plan-v21.uxmlz', mimeType: 'application/zip', buffer: planUxmlZ.bytes });
  await page.waitForFunction(() => window.__viewerShell.getLastLoadMeta?.().sourceName === 'plan-v21.uxmlz');
  assert.match(await page.locator('#hifi-status-text').textContent(), /uxml-topology-v2\.1|AXES_SCHEMA_COMPAT|\[UXMLZ\]/);
  done('Main editor UXML.GZ / UXMLZ export and v1/v2.1/compat import verified');

  // 5. DWF of the imported model: the solids, and the shapes by a schema. More in dwf-export-browser.mjs.
  const { extractDwfArchive, parseW3dToScene } = await import('../../js/popups/iso/iso-dwf-reader.js');
  const dwf = page.locator('.dwf-export-dialog'), exportDwf = async () => {
    const file = await triggerDownload(page, dwf.getByRole('button', { name: /^Export/ }));
    assert.ok(file.name.endsWith('.dwf'));
    assert.equal(new TextDecoder().decode(file.bytes.slice(0, 12)), '(DWF V06.01)');
    const archive = await extractDwfArchive(file.bytes);
    return { ...archive, scene: parseW3dToScene(archive.w3dBytes, archive.xmlText) };
  };
  await openExportMenu();
  await page.locator('#hifi-btn-export-dwf').click();
  await dwf.waitFor();
  const solids = await exportDwf();
  await dwf.waitFor({ state: 'detached' });
  assert.ok(solids.scene.instances.length > 0);
  await openExportMenu();
  await page.locator('#hifi-btn-export-dwf').click();
  await dwf.getByLabel('Shapes', { exact: true }).selectOption('SCHEMA');
  await dwf.locator('summary').click();
  await dwf.getByLabel('Up is', { exact: true }).selectOption('Y');
  await dwf.getByLabel('Supports', { exact: true }).selectOption('hybrid');
  await dwf.getByRole('checkbox', { name: /2D sheet/ }).check();
  const ruled = await exportDwf();
  assert.ok(ruled.entryNames.some(n => n.endsWith('.w2d')));
  assert.equal(ruled.scene.upAxisAuto, 'Y');
  assert.ok(ruled.scene.instances.length > 0);
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => document.querySelectorAll('dialog[open]').length === 0);
  done('Main editor DWF export: solids, and shapes by a schema with sheet');

  assert.deepEqual(errors, []);
  assert.deepEqual(dialogs, []);
  await context.close();
}

try {
  await run();
} finally {
  await browser.close();
  site.close();
}
