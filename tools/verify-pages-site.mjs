/**
 * Gate the GitHub Pages payload, rather than accidentally publishing this
 * repository's large CAD / GLB test fixtures or local development tools.
 * Run after staging the static website into _site.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';

const site = path.resolve(process.argv[2] || '_site');

function assertFile(relativePath) {
  const resolved = path.resolve(site, relativePath);
  assert.ok(
    resolved.startsWith(site + path.sep),
    `Page reference escapes the site root: ${relativePath}`,
  );
  assert.ok(existsSync(resolved), `Missing published asset: ${relativePath}`);
  assert.ok(statSync(resolved).isFile(), `Not a published file: ${relativePath}`);
}

for (const file of [
  'index.html',
  '.nojekyll',
  'core/app.js',
  'core/startup.js',
  'vendor/editor-startup/three-LICENSE.txt',
  'vendor/editor-startup/dxf-parser-LICENSE.txt',
  'vendor/editor-startup/loglevel-LICENSE.txt',
  'vendor/editor-startup/three/addons/controls/OrbitControls.js',
  'vendor/editor-startup/three/addons/loaders/GLTFLoader.js',
  'vendor/editor-startup/three/addons/renderers/CSS2DRenderer.js',
  'css/app.css',
  'assets/editor-logo.svg',
  'vendor/pipe-component-data/src/index.js',
  'capabilities-status.json',
  'runtime/engineering/generated-uxml-export.js',
  'benchmarks/bm1-ui-hud-command-contract.js',
  'benchmarks/bm1-ui-hud-surface.js',
]) assertFile(file);

const codecPath = 'runtime/dwg/generated';
const codecDirectory = path.join(site, codecPath);
const codecPayloads = ['codec.mjs', 'codec.wasm', 'codec-source.tar.gz'];
const requiredCodecFiles = [...codecPayloads, 'Emscripten-LICENSE.txt', 'GPL-3.0.txt',
  'index.html', 'musl-COPYRIGHT.txt', 'SHA256SUMS'];
for (const file of requiredCodecFiles) assertFile(`${codecPath}/${file}`);
assert.deepEqual(readdirSync(codecDirectory).sort(), requiredCodecFiles.sort(),
  'Unexpected files in the published DWG codec bundle');

const expectedChecksums = codecPayloads.map(file => {
  const bytes = readFileSync(path.join(codecDirectory, file));
  assert.ok(bytes.length, `Empty DWG codec payload: ${file}`);
  return `${createHash('sha256').update(bytes).digest('hex')}  ${file}`;
});
assert.deepEqual(readFileSync(path.join(codecDirectory, 'SHA256SUMS'), 'utf8').trim().split(/\r?\n/),
  expectedChecksums, 'DWG codec and source checksums must match the packaged files');

const html = readFileSync(path.join(site, 'index.html'), 'utf8');
assert.match(html, /<script\s+type="module"\s+src="core\/startup\.js"/);
assert.match(html, /<script\s+type="importmap">/);
assert.match(html, /href="runtime\/dwg\/generated\/index\.html"/, 'Missing DWG license and source link');

const mapMatch = html.match(/<script\s+type="importmap">([\s\S]*?)<\/script>/);
assert.ok(mapMatch, 'Missing embedded import map');
const importMap = JSON.parse(mapMatch[1]);
for (const id of ['three', 'three/addons/', 'dxf-parser']) {
  assert.ok(importMap.imports[id]?.startsWith('./vendor/editor-startup/'), `Startup dependency must be local: ${id}`);
}
for (const target of Object.values(importMap.imports || {})) {
  if (typeof target === 'string' && target.startsWith('./')) {
    if (target.endsWith('/')) {
      const dir = path.resolve(site, target);
      assert.ok(dir.startsWith(site + path.sep) && existsSync(dir) && statSync(dir).isDirectory(),
        `Missing or invalid published import prefix: ${target}`);
    } else assertFile(target.slice(2));
  }
}

// Root-relative paths would break when hosted under a repository subpath.
for (const match of html.matchAll(/\b(?:src|href)=["']([^"']+)["']/g)) {
  const ref = match[1];
  if (/^(?:https?:|data:|#|mailto:|javascript:|\/\/)/i.test(ref)) continue;
  assert.ok(!ref.startsWith('/'), `Root-relative asset URL: ${ref}`);
  assertFile(ref.split(/[?#]/)[0].replace(/^\.\//, ''));
}

const excluded = ['test', 'tests', 'Comments', '.github', 'node_modules',
  'package.json', 'package-lock.json', 'tools', 'reports', 'docs', 'qa-report-2026-05-01.md'];
for (const name of excluded) {
  assert.ok(!existsSync(path.join(site, name)), `Non-runtime content published: ${name}`);
}

// BM1 is a production browser feature. Its JavaScript modules (including the
// small sample data modules) must be published, but no other benchmark assets.
const benchmarkDir = path.join(site, 'benchmarks');
for (const entry of readdirSync(benchmarkDir, { withFileTypes: true })) {
  assert.ok(entry.isFile() && entry.name.endsWith('.js'),
    `Non-JavaScript benchmark asset published: ${entry.name}`);
  const relativePath = path.join('benchmarks', entry.name);
  const source = readFileSync(path.join(site, relativePath), 'utf8');
  // Resolve static imports and re-exports, including multiline named imports.
  const imports = /^\s*(?:import\s+(?:[^;'"]*?\bfrom\s*)?|export\s+(?:\*[^;'"]*?|\{[^}]*\})\s*from\s*)['"]([^'"]+)['"]/gm;
  for (const [, specifier] of source.matchAll(imports)) {
    if (!specifier.startsWith('.')) continue;
    assertFile(path.normalize(path.join(path.dirname(relativePath), specifier)));
  }
}

function treeBytes(dir) {
  return readdirSync(dir, { withFileTypes: true }).reduce((total, item) => {
    const full = path.join(dir, item.name);
    if (item.isDirectory()) return total + treeBytes(full);
    return total + (item.isFile() ? statSync(full).size : 0);
  }, 0);
}
const bytes = treeBytes(site);
const editorBytes = bytes - treeBytes(codecDirectory);
assert.ok(editorBytes < 25 * 1024 * 1024, `Unexpectedly large editor payload: ${editorBytes} bytes`);
console.log(`GitHub Pages site OK: ${bytes} bytes including verified DWG codec and source.`);
