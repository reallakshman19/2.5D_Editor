/**
 * Browser verification for ISO Studio and Plan Drawing Studio standalone popups against _site:
 * - Plant vs General 3D Export menu visibility
 * - Launching ISO Studio popup with selected 2.5D geometry, full sync, SVG & PDF 1.4 export
 * - Launching Plan Drawing Studio popup, Sample 4 (2011.514 kg) parity, UXML v1 upload/sync,
 *   Live 3-Sheet A3 mode, CSV, UXML v2.1, and PDF 1.4 export.
 *   node tests/site/iso-plan-popups-browser.mjs --site _site
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { frame, openBrowser, openEditor, openProject, option, serve } from './harness.mjs';

const site = await serve(option('--site', '_site'));
const browser = await openBrowser();
const done = text => console.log('ok - ' + text);

async function openPopupTarget(context, page, btnId, dialogSelector) {
  const popupPromise = context.waitForEvent('page', { timeout: 6000 }).catch(() => null);
  await page.click('#hifi-menu-export-button');
  await page.click(`#${btnId}`);
  const popup = await popupPromise;
  if (popup) {
    const popupErrors = [];
    popup.on('pageerror', e => popupErrors.push(e.message));
    await popup.waitForLoadState('domcontentloaded');
    return { target: popup, isWindow: true, popupErrors, close: async () => { if (!popup.isClosed()) await popup.close(); } };
  }
  await page.locator(`${dialogSelector}[open]`).waitFor({ timeout: 6000 });
  return { target: page, isWindow: false, popupErrors: [], close: async () => { await page.locator(`${dialogSelector} button`).filter({ hasText: 'Close' }).click(); } };
}

async function triggerDownload(pageOrPopup, selector) {
  const [dl] = await Promise.all([
    pageOrPopup.waitForEvent('download', { timeout: 15000 }),
    pageOrPopup.locator(selector).click(),
  ]);
  const bytes = readFileSync(await dl.path());
  return { name: dl.suggestedFilename(), bytes, text: bytes.toString('utf8') };
}

async function run() {
  const { context, page, errors, dialogs } = await openEditor(browser, site.url);
  page.setDefaultTimeout(10000);
  await openProject(page, frame, 11);

  // 1. Export menu visibility in Plant vs General 3D
  await page.click('#hifi-menu-export-button');
  assert.equal(await page.locator('#hifi-btn-iso-studio').isVisible(), true);
  assert.equal(await page.locator('#hifi-btn-plan-studio').isVisible(), true);
  await page.keyboard.press('Escape');

  await page.click('#hifi-workspace-button');
  await page.click('[data-workspace="general-3d"]');
  await page.waitForFunction(() => document.getElementById('hifi-shell').dataset.workspace === 'general-3d');
  await page.click('#hifi-menu-export-button');
  assert.equal(await page.locator('#hifi-btn-iso-studio').isVisible(), false);
  assert.equal(await page.locator('#hifi-btn-plan-studio').isVisible(), false);
  await page.keyboard.press('Escape');

  await page.click('#hifi-workspace-button');
  await page.click('[data-workspace="plant"]');
  await page.waitForFunction(() => document.getElementById('hifi-shell').dataset.workspace === 'plant');

  // Select one route segment in shared selection
  const firstSel = await page.evaluate(() => {
    const r = window.__viewerShell.getRouteEngine().getRoutes()[0];
    const id = `route:${r.id}:seg:${r.segments[0].id}`;
    window.__viewerShell.setSharedSelection([id], id);
    return id;
  });
  assert.ok(firstSel);

  // 2. ISO Studio Popup (with 2.5D Selection -> Sync Full -> SVG & PDF export)
  const iso = await openPopupTarget(context, page, 'hifi-btn-iso-studio', '.iso-studio-dialog');
  await iso.target.locator('#btnSyncSel').waitFor();
  assert.equal(await iso.target.locator('#btnSyncSel').isVisible(), true);
  assert.equal(await iso.target.locator('#btnSyncAll').isVisible(), true);
  const cvDims = await iso.target.evaluate(() => {
    const c = document.getElementById('preview');
    return { w: c?.width || 0, h: c?.height || 0 };
  });
  assert.ok(cvDims.w > 0 && cvDims.h > 0, 'ISO preview canvas rendered');
  await iso.target.locator('#btnSyncAll').click();
  await iso.target.locator('#sheetTabs .sheet-tab').first().waitFor();
  const isoSvg = await triggerDownload(iso.target, '#btnExportSvg');
  assert.ok(isoSvg.text.includes('<svg') && isoSvg.text.includes('BILL OF MATERIALS'));
  const isoPdf = await triggerDownload(iso.target, '#btnExportPdf');
  assert.ok(isoPdf.text.startsWith('%PDF-1.4') && isoPdf.text.trim().endsWith('%%EOF'));
  assert.deepEqual(iso.popupErrors, []);
  await iso.close();
  done('ISO Studio standalone popup verified with 2.5D sync, SVG, and PDF 1.4 exports');

  // 3. Plan Drawing Studio Popup (Sample 4 parity, UXML v1 upload, 3-sheet A3, PDF/CSV/v2.1 exports)
  const plan = await openPopupTarget(context, page, 'hifi-btn-plan-studio', '.plan-studio-dialog');
  await plan.target.locator('#syncEditorSelBtn').waitFor();
  await plan.target.locator('#sampleSwitch button[data-sample="sample4"]').click();
  const kpiGross = await plan.target.locator('#kpiGross').textContent();
  assert.equal(kpiGross.trim(), '2011.514 kg');

  await plan.target.locator('#modeTabs button[data-mode="pdf"]').click();
  assert.equal(await plan.target.locator('#pdfPreviewStage .cad-sheet').count(), 2);
  assert.equal(await plan.target.locator('#pdfPreviewStage .sht3-page').count(), 1);

  await plan.target.locator('#syncEditorSelBtn').click();
  const badgeText = await plan.target.locator('#schemaVersionBadge').textContent();
  assert.match(badgeText, /UXML v1 -> v2\.1 Upgraded/);

  const planCsv = await triggerDownload(plan.target, '#exportCsvBtn');
  assert.equal(planCsv.text.trim().split(/\r?\n/).length, 17);
  const planUxml = await triggerDownload(plan.target, '#exportUxmlBtn');
  assert.ok(planUxml.text.includes('uxml-topology-v2.1') && planUxml.text.includes('<MtoSnapshot'));
  const planPdf = await triggerDownload(plan.target, '#exportPdfBtn');
  assert.ok(planPdf.text.startsWith('%PDF-1.4') && planPdf.text.includes('/Count 3'));
  assert.deepEqual(plan.popupErrors, []);
  await plan.close();
  done('Plan Drawing Studio standalone popup verified with 2.5D sync, UXML v1->v2.1, A3, CSV, and PDF exports');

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
