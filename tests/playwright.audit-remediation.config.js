import path from 'node:path';
import { pathToFileURL } from 'node:url';

async function loadPlaywright() {
  for (const spec of ['@playwright/test', 'playwright/test']) {
    try { return await import(spec); } catch {}
  }
  const fallback = path.join(process.env.ENGINEERING_TEST_DEPS || path.dirname(process.execPath), 'node_modules', 'playwright', 'test.mjs');
  return import(pathToFileURL(fallback).href);
}

const pw = await loadPlaywright();
const defineConfig = pw.defineConfig || ((cfg) => cfg);

export default defineConfig({
  testDir: '.',
  testMatch: ['audit-remediation-browser.test.js','geometry-uxml-export-browser.test.js','generic-assembly-canvas-browser.test.js'],
  timeout: 300000,
  use: {
    headless: true,
    launchOptions: { args: ['--use-angle=swiftshader','--enable-unsafe-swiftshader'], ...(process.env.CHROMIUM_EXECUTABLE_PATH?{executablePath:process.env.CHROMIUM_EXECUTABLE_PATH}:{}) },
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 1,
    screenshot: 'only-on-failure',
    video: 'off',
  },
  webServer: {
    command: 'node cad-test-server.mjs',
    url: 'http://127.0.0.1:3098/index.html',
    reuseExistingServer: false,
    timeout: 30000,
  },
});
