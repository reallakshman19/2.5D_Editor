import assert from 'node:assert/strict';
import fs from 'node:fs';
import { ComponentRootIndex } from '../js/renderer/component-root-index.js';

const sceneRenderer = fs.readFileSync('js/renderer/scene-renderer.js', 'utf8');
const viewerTab = fs.readFileSync('js/tabs/viewer-tab.js', 'utf8');
const pkg = fs.readFileSync('package.json', 'utf8');

function mustContain(source, text, label = text) {
  assert.ok(source.includes(text), `Missing ${label}`);
}

[
  '_disposeObjectTree',
  '_componentRoots.remove(compId,this)',
  'removeComponentById',
  'replaceComponent',
  'reconcileComponents',
  'options.allComponents',
].forEach((text) => mustContain(sceneRenderer, text, `scene-renderer ${text}`));

[
  '../renderer/route-render-reconciler.js',
  '../renderer/route-group-reconciler.js',
  '_routeRenderSnapshot = new RouteGroupReconciler()',
  '_sceneRenderer.reconcileComponents?.(diff, domain',
  'summarizeRouteRenderDiff',
  'ROUTE_RENDER_RECONCILE',
  'route-engine-reconcile',
].forEach((text) => mustContain(viewerTab, text, `viewer-tab ${text}`));

assert.ok(
  !viewerTab.includes('const newComps = allDerived.filter(c => !_knownRouteCompIds.has(c.id));'),
  'viewer-tab must not use add-only route sync after Slice 10'
);

[
  'test:route-render-reconciler',
  'test:scene-renderer-reconcile-contract',
  'test:slice10',
].forEach((text) => mustContain(pkg, text, `package ${text}`));

// Removal by ID: an indexed root goes alone, and an imported tree is still found by its nested ID.
{
  const disposed = [], group = (...children) => ({ children, remove(c) { this.children = this.children.filter((x) => x !== c); } });
  const tree = (uuid, compId) => ({ uuid, traverse(visit) { visit({ userData: {} }); visit({ userData: { compId } }); } });
  const imported = tree('t1', 'IMPORTED'), other = tree('t2', 'OTHER');
  const renderer = { _meshGroup: group(imported, other), _symbolGroup: group(), _labelGroup: group(), _previewGroup: group(), _meshIndex: new Map([['t1', { id: 'IMPORTED' }], ['t2', { id: 'OTHER' }]]), _compIndex: new Map([['IMPORTED', {}], ['OTHER', {}]]), _disposeObjectTree: (o) => disposed.push(o) };
  assert.equal(new ComponentRootIndex().remove('IMPORTED', renderer), 1);
  assert.deepEqual(renderer._meshGroup.children, [other]);
  assert.deepEqual(disposed, [imported]);
  assert.deepEqual([...renderer._meshIndex.keys()], ['t2']);
  assert.deepEqual([...renderer._compIndex.keys()], ['OTHER']);
}

console.log('PASS scene-renderer-reconcile-contract.smoke.mjs');