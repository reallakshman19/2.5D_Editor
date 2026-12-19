import { expect, test } from '@playwright/test';
import { createProject } from '../../core/engineering/project-format.js';

const fixture = process.env.EDITOR_STARTUP_PROJECT;
const route = {
  id: 'startup-route', nodes: [{ id: 'a', x: 0, y: 0, z: 0 }, { id: 'b', x: 3000, y: 0, z: 0 }],
  segments: [{ id: 's', from: 'a', to: 'b', kind: 'PIPE' }],
  spec: { outerDiameter: 219.1, wallThickness: 8.18 }, engineering: [],
};
const project = createProject({ model: { routes: [route], components: [], guides: [] } }, 'Startup test');
const localOnly = (page, baseURL) => {
  const origin = new URL(baseURL).origin;
  return page.route(/https?:/, r => new URL(r.request().url()).origin === origin ? r.continue() : r.abort());
};

test('staged project opens with third-party requests blocked', async ({ page, baseURL }, info) => {
  await localOnly(page, baseURL);
  await page.goto('./index.html', { waitUntil: 'domcontentloaded' });
  const banner = page.locator('#hifi-startup');
  await expect(banner).toHaveAttribute('data-state', 'ready', { timeout: 20000 });
  const open = page.getByRole('button', { name: 'Open project', exact: true });
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), open.click()]);
  await chooser.setFiles(fixture || {
    name: 'startup-test.eng25d', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(project)),
  });
  await expect(page.locator('#hifi-status-text')).toContainText(/Engineering project restored/, { timeout: 20000 });
  const nodes = await page.evaluate(() => window.__viewerShell.getRouteEngine().getState().model.routes[0].nodes.length);
  expect(nodes).toBe(fixture ? 18 : 2);
  if (fixture) {
    await page.getByRole('button', { name: 'Plan', exact: true }).click();
    await page.screenshot({path: info.outputPath('editor-plan.png')});
    await page.getByRole('tab', { name: '3D Edit', exact: true }).click();
    await expect(page.locator('#hifi-panel-three-edit')).toBeVisible();
    await page.screenshot({path: info.outputPath('editor-3d.png')});
  }
});

test('a missing app module never presents a ready or clickable workspace', async ({ page, baseURL }) => {
  await localOnly(page, baseURL);
  await page.route('**/core/app.js', r => r.abort());
  await page.goto('./index.html', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#hifi-startup')).toHaveAttribute('data-state', 'failed');
  await expect(page.getByText('No project was opened.', { exact: false })).toBeVisible();
  await expect(page.locator('#hifi-main')).toHaveAttribute('inert', '');
  await expect(page.getByRole('button', { name: 'Reload editor' })).toBeVisible();
  await expect(page.locator('#hifi-status-text')).toHaveText('Editor not started');
});
