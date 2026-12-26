import { defineConfig } from '@playwright/test';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const port = process.env.DWG_PAGES_PORT || '3110';
const basePath = '/cad-editor';
const deployedURL = process.env.DWG_PAGES_URL;
const baseURL = deployedURL || `http://127.0.0.1:${port}${basePath}/`;

export default defineConfig({
  testMatch: 'pages-open.test.js',
  timeout: 90_000,
  workers: 1,
  use: {
    baseURL,
    browserName: 'chromium',
    serviceWorkers: deployedURL ? 'block' : 'allow',
    launchOptions: {
      executablePath: process.env.CHROMIUM_EXECUTABLE,
      args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
    },
  },
  webServer: deployedURL ? undefined : {
    command: 'node tests/cad-test-server.mjs',
    cwd: root,
    env: {
      CAD_TEST_PORT: port,
      CAD_TEST_BASE_PATH: basePath,
      CAD_TEST_ROOT: resolve(root, process.env.DWG_PAGES_SITE || '_site'),
    },
    url: baseURL,
  },
});
