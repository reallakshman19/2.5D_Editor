import path from 'node:path';
import { pathToFileURL } from 'node:url';

async function loadPlaywright() {
  for (const spec of ['@playwright/test', 'playwright/test']) {
    try { return await import(spec); } catch {}
  }
  const fallback = path.join(path.dirname(process.execPath), 'node_modules', 'playwright', 'index.mjs');
  return import(pathToFileURL(fallback).href);
}

const pw = await loadPlaywright();
const defineConfig = pw.defineConfig || ((cfg) => cfg);

export default defineConfig({
  testDir: '.',
  testMatch: ['fid07-dxf-visual-regression.test.js'],
  timeout: 60000,
  use: {
    headless: true,
    viewport: { width: 1600, height: 1000 },
    deviceScaleFactor: 1,
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },
  webServer: {
    command: 'node cad-test-server.mjs',
    env: { CAD_TEST_PORT: '3097' },
    url: 'http://127.0.0.1:3097/index.html',
    reuseExistingServer: true,
    timeout: 30000,
  },
});
