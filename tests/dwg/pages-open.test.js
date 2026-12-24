import { expect, test } from '@playwright/test';
import {throughMenus} from '../menu-clicks.mjs';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

// LibreDWG's 2010 line drawing from the checkout pinned by deploy-pages.yml.
const fixture = process.env.DWG_PAGES_FIXTURE || fileURLToPath(
  new URL('../../.pages-libredwg/test/test-data/2010/Line.dwg', import.meta.url),
);

test.beforeEach(({page})=>throughMenus(page));
test('the staged Pages build opens the AC1024 line drawing as editable geometry', async ({ page }) => {
  const bytes = await readFile(fixture);
  expect(bytes.subarray(0, 6).toString('ascii')).toBe('AC1024');
  expect(createHash('sha256').update(bytes).digest('hex')).toBe(
    '315729e57328ea09fc0e3530540294144fb1217922ca28ba076936bf52a9d0ec',
  );

  await page.goto('./index.html', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => Boolean(window.__cadCoordinator?.session));
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByRole('button', { name: 'Open PCF/DXF/DWG', exact: true }).click(),
  ]);
  await chooser.setFiles(fixture);

  await expect(page.locator('#hifi-status-text')).toHaveText(/DWG AC1024 .*editable projection entities/, {
    timeout: 45_000,
  });
  const opened = await page.evaluate(() => {
    const { document, dwgBinding } = window.__cadCoordinator.session;
    const line = document.getEntity('1CA');
    return { version: dwgBinding.version, readerOnly: dwgBinding.readerOnly, geometry: line?.geometry };
  });
  expect(opened.version).toBe('AC1024');
  expect(opened.readerOnly).toBe(false);
  expect(opened.geometry.start.x).toBeCloseTo(21.60776672302099, 8);
  expect(opened.geometry.start.y).toBeCloseTo(2.811923503435004, 8);
  expect(opened.geometry.end.x).toBeCloseTo(11.03073729285443, 8);
  expect(opened.geometry.end.y).toBeCloseTo(16.63754473799148, 8);
});
