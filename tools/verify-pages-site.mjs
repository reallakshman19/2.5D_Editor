/**
 * Gate the GitHub Pages payload, rather than accidentally publishing this
 * repository's large CAD / GLB test fixtures or local development tools.
 * Run after tools/build-site.mjs has packed the static website into _site.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';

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
  'sw.js',
  'licenses.txt',
  'site-start.json',
  'assets/editor-logo.svg',
  'capabilities-status.json',
  'data/catalogue/snapshot/manifest.json',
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
assert.match(html, /<script\s+type="module"\s+src="a\/app-[A-Z0-9]{8}\.js"/, 'The page must start the packed editor');
assert.match(html, /href="runtime\/dwg\/generated\/index\.html"/, 'Missing DWG license and source link');

// The start must stay small and must not need any other server.
const LIMIT = { files: 50, gzipBytes: 1.3 * 1024 * 1024 };
const start = JSON.parse(readFileSync(path.join(site, 'site-start.json'), 'utf8'));
const startBytes = start.files.reduce((total, file) => {
  assertFile(file);
  return total + gzipSync(readFileSync(path.join(site, file)), { level: 9 }).length;
}, 0);
assert.ok(start.files.length <= LIMIT.files, `The page needs ${start.files.length} files to start; the limit is ${LIMIT.files}`);
assert.ok(startBytes <= LIMIT.gzipBytes, `The page needs ${Math.round(startBytes / 1024)} KB (gzip) to start; load new parts on first use`);
assert.doesNotMatch(html, /<script\s+type="importmap">/, 'An import map would bring back separate module files');
for (const [, source] of html.matchAll(/<(?:script|link)\b[^>]*?\b(?:src|href)="(https?:[^"]+)"/g)) assert.fail(`Outside server at start: ${source}`);
for (const folder of ['a', 'w']) {
  for (const name of readdirSync(path.join(site, folder))) {
    if (!name.endsWith('.js')) continue;
    const code = readFileSync(path.join(site, folder, name), 'utf8');
    assert.doesNotMatch(code, /(?:\bfrom|\bimport|\bimport\()\s*["'](?:https?:|three|dxf-parser)/, `Outside import in ${folder}/${name}`);
  }
}
for (const worker of Object.values(start.workers)) assertFile(worker);
assert.ok(readdirSync(path.join(site, 'w')).some(name => name.startsWith('codec.worker-')), 'Missing DWG worker');
const allCode = ['a', 'w'].flatMap(folder => readdirSync(path.join(site, folder)).filter(name => name.endsWith('.js'))
  .map(name => readFileSync(path.join(site, folder, name), 'utf8'))).join('\n');
assert.match(allCode, /BM1/, 'Missing BM1 dashboard');

// Root-relative paths would break when hosted under a repository subpath.
for (const match of html.matchAll(/\b(?:src|href)=["']([^"']+)["']/g)) {
  const ref = match[1];
  if (/^(?:https?:|data:|#|mailto:|javascript:|\/\/)/i.test(ref)) continue;
  assert.ok(!ref.startsWith('/'), `Root-relative asset URL: ${ref}`);
  assertFile(ref.split(/[?#]/)[0].replace(/^\.\//, ''));
}

const excluded = ['core', 'js', 'formats', 'editor', 'vendor', 'benchmarks', 'test', 'tests', 'Comments', '.github', 'node_modules',
  'package.json', 'package-lock.json', 'tools', 'reports', 'docs', 'qa-report-2026-05-01.md'];
for (const name of excluded) {
  assert.ok(!existsSync(path.join(site, name)), `Non-runtime content published: ${name}`);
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
console.log(`GitHub Pages site OK: starts with ${start.files.length} files, ${Math.round(startBytes / 1024)} KB (gzip); ${bytes} bytes including verified DWG codec and source.`);
