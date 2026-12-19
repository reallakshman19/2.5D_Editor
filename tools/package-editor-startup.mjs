// Package the viewer's eager browser dependencies from the npm lockfile.
import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { build } from 'esbuild';

const require = createRequire(import.meta.url);
const site = resolve(process.argv[2] || '_site');
const vendor = join(site, 'vendor/editor-startup');
const three = resolve(dirname(require.resolve('three')), '..');
const dxf = resolve(dirname(require.resolve('dxf-parser')), '..');
await mkdir(join(vendor, 'three/build'), { recursive: true });
await cp(join(three, 'build/three.module.min.js'), join(vendor, 'three/build/three.module.js'));
const addons = [
  'controls/OrbitControls.js', 'exporters/GLTFExporter.js', 'lines/Line2.js',
  'lines/LineGeometry.js', 'lines/LineMaterial.js', 'loaders/GLTFLoader.js',
  'renderers/CSS2DRenderer.js', 'utils/BufferGeometryUtils.js', 'utils/SkeletonUtils.js',
];
const addonRoot = join(three, 'examples/jsm');
await build({
  entryPoints: addons.map(file => join(addonRoot, file)),
  outbase: addonRoot, outdir: join(vendor, 'three/addons'),
  bundle: true, splitting: true, format: 'esm', platform: 'browser',
  external: ['three'], minify: true, legalComments: 'eof',
});
await cp(join(three, 'LICENSE'), join(vendor, 'three-LICENSE.txt'));
await cp(join(dxf, 'LICENSE'), join(vendor, 'dxf-parser-LICENSE.txt'));
await cp(join(dxf, '../loglevel/LICENSE-MIT'), join(vendor, 'loglevel-LICENSE.txt'));
await build({
  stdin: { contents: "export { default } from 'dxf-parser';", resolveDir: process.cwd() },
  bundle: true, format: 'esm', platform: 'browser', minify: true, legalComments: 'eof',
  outfile: join(vendor, 'dxf-parser.js'),
});
const index = join(site, 'index.html');
const html = await readFile(index, 'utf8');
const marker = /(<script type="importmap">)([\s\S]*?)(<\/script>)/;
if (!marker.test(html)) throw Error('Missing editor import map');
await writeFile(index, html.replace(marker, (_, open, json, close) => {
  const map = JSON.parse(json);
  Object.assign(map.imports, {
    three: './vendor/editor-startup/three/build/three.module.js',
    'three/addons/': './vendor/editor-startup/three/addons/',
    'dxf-parser': './vendor/editor-startup/dxf-parser.js',
  });
  return open + '\n' + JSON.stringify(map, null, 2) + '\n' + close;
}));
