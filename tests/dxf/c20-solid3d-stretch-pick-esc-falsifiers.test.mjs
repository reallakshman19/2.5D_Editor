/**
 * tests/dxf/c20-solid3d-stretch-pick-esc-falsifiers.test.mjs
 *
 * Adversarial falsifier suite (F30-F34) for Solid 3D blank workspace initialization,
 * crossing-marquee STRETCH step progression & post-drag click suppression, perspective
 * raycast threshold scaling, single-Escape cmdInput selection clear, and snapbar ARIA roles.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { CadMarqueeController } from '../../js/renderer/cad-marquee-controller.js';
import { computeRendererPickThreshold } from '../../js/renderer/cad-camera-fit.js';
import { handleCadEscapeKey } from '../../js/tabs/viewer-cad-esc.js';
import { createCadDocumentSession } from '../../js/ui/cad/cad-document-session.js';
import { DxfEntity } from '../../formats/dxf/model/dxf-entity.js';
import { AddEntityCommand } from '../../core/commands/cad/index.js';
import { VIEWER_UI_MODES } from '../../js/ui/viewer-ui-state.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '../..');

async function withMiniDom(fn) {
  const prevWin = globalThis.window;
  const prevDoc = globalThis.document;
  const makeEl = (tag = 'div') => {
    const cls = new Set();
    return {
      tagName: tag.toUpperCase(),
      style: {},
      children: [],
      classList: { add: (c) => cls.add(c), remove: (c) => cls.delete(c), toggle: (c, f) => (f ? cls.add(c) : cls.delete(c)), contains: (c) => cls.has(c) },
      addEventListener() {}, removeEventListener() {}, setAttribute() {},
      appendChild(c) { this.children.push(c); return c; },
      removeChild(c) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); },
      remove() {}, contains: () => false, closest: () => null, querySelector: () => null, querySelectorAll: () => [],
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 1000, height: 800, right: 1000, bottom: 800 }),
      setPointerCapture() {}, releasePointerCapture() {}, focus() {}, blur() {},
    };
  };
  globalThis.window = { innerWidth: 1280, innerHeight: 800, addEventListener() {}, removeEventListener() {}, location: { search: '' } };
  globalThis.document = {
    activeElement: null, head: makeEl('head'), body: makeEl('body'),
    createElement: (t) => makeEl(t), getElementById: () => null, querySelector: () => null, querySelectorAll: () => [],
  };
  try { return await fn(makeEl); } finally { globalThis.window = prevWin; globalThis.document = prevDoc; }
}

function makeMockThree() {
  const Vec3 = class { constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; } set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; } };
  const Group = class { constructor() { this.children = []; this.visible = true; this.position = { set() {} }; this.scale = { set() {} }; } add(c) { this.children.push(c); } remove(c) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); } };
  const Obj = class { constructor(g, m) { this.geometry = g; this.material = m; this.position = { set() {} }; this.scale = { set() {} }; this.userData = {}; } };
  return {
    MOUSE: { PAN: 1, ROTATE: 2, DOLLY: 3 },
    Vector3: Vec3, Group,
    Box3: class { constructor(min, max) { this.min = min; this.max = max; } },
    PlaneGeometry: class { dispose() {} },
    BufferGeometry: class { setFromPoints() { return this; } dispose() {} },
    MeshBasicMaterial: class { constructor() { this.color = { setHex() {} }; } dispose() {} },
    LineBasicMaterial: class { dispose() {} },
    Mesh: Obj, LineLoop: Obj, LineSegments: Obj, Line: Obj,
  };
}

test('F30: newBlankDocument({ preserveMode: true }) preserves Solid 3D preset & viewer-tab allows mode3d workspace creation', async () => {
  await withMiniDom(async (makeEl) => {
    const { ViewerCadCoordinator } = await import('../../js/tabs/viewer-cad-coordinator.js');
    const modeCalls = [];
    const viewCalls = [];
    const presetUi = [];
    const fitCalls = [];
    const THREE = makeMockThree();
    const renderer = {
      _activeViewPreset: 'iso-ne',
      _camera: { isOrthographicCamera: false },
      getThree: () => THREE,
      setView: (p) => { renderer._activeViewPreset = p; viewCalls.push(p); },
      fitBox: (_b, _m, opts) => fitCalls.push(opts),
      renderCadModel() {}, addOverlayGroup() {}, highlightEntityIds() {}, highlightHoverEntity() {},
      clearSnapGlyph() {}, updateLayerVisibility() {},
    };
    const coord = new ViewerCadCoordinator();
    coord.init({
      container: makeEl('div'), sidePanel: makeEl('div'), renderer,
      selectComponent() {}, setViewerStatus() {}, clearActiveToolUi() {}, setActiveToolUi() {}, syncCadHud() {}, emit() {},
      resetNonCadModel() {}, setViewerMode: (m) => modeCalls.push(m),
      setActiveViewPresetUi: (p) => presetUi.push(p), emitModelLoaded() {},
    });

    coord.newBlankDocument('drawing-2d.dxf', { preserveMode: true });
    assert.deepEqual(modeCalls, [], 'preserveMode must NOT force draft2d');
    assert.equal(viewCalls.at(-1), 'iso-ne', 'preserveMode must keep non-plan 3D preset');
    assert.equal(fitCalls.at(-1)?.preserveOrientation, true);
    assert.equal(typeof coord.modifyController.shouldSuppressClick(), 'boolean', 'Coordinator must wire shouldSuppressCanvasClick cleanly');

    coord.newBlankDocument('drawing-2d.dxf');
    assert.equal(modeCalls.at(-1), VIEWER_UI_MODES.draft2d, 'Explicit New 2D resets to draft2d');
    assert.equal(viewCalls.at(-1), 'plan');
    coord.destroy();
  });

  const viewerTabSrc = fs.readFileSync(path.join(ROOT, 'js/tabs/viewer-tab.js'), 'utf8');
  assert.match(viewerTabSrc, /VIEWER_UI_MODES\.mode3d/, 'ensureCadWorkspace supports Solid 3D mode');
  assert.match(viewerTabSrc, /preserveMode:\s*mode\s*===\s*VIEWER_UI_MODES\.mode3d/, 'Solid 3D preserves mode on auto-workspace create');
});

test('F31: STRETCH crossing marquee sets crossingBox + advances tc.step=1 + suppresses trailing click, and yields at step>=1', async () => {
  await withMiniDom(async (makeEl) => {
    const { CadModifyController } = await import('../../js/renderer/cad-modify-controller.js');
    const { CadGripController } = await import('../../js/renderer/cad-grip-controller.js');
    const session = createCadDocumentSession();
    session.createBlankDocument('stretch-3d.dxf');
    const line = new DxfEntity({ type: 'LINE', layerId: '0', geometry: { start: { x: 0, y: 0, z: 0 }, end: { x: 1000, y: 0, z: 0 } } });
    session.executeCommand(new AddEntityCommand(line));

    const container = makeEl('div');
    // Isometric camera direction (dir.z = -0.577 => _isPlanView() === false)
    const THREE = makeMockThree();
    const renderer = {
      _camera: { getWorldDirection(v) { v.x = -0.577; v.y = -0.577; v.z = -0.577; return v; } },
      getThree: () => THREE,
      projectWorldToNdc: (x, y) => ({ x: (x - 500) / 1000, y: y / 1000 }), // line.start -> ndc (-0.5, 0), line.end -> ndc (+0.5, 0)
      pickViewPlane: (_nx, _ny, anchor) => (anchor && anchor.x !== undefined ? { x: 1000, y: 0, z: 0 } : null),
      pick: () => null, clearSnapGlyph() {},
    };
    const prompts = [];
    const coord = { hasRecentDragInteraction: null };
    const mod = new CadModifyController({
      container, renderer, cadSession: session, standaloneKeyEvents: false,
      shouldSuppressClick: () => coord.hasRecentDragInteraction(),
      onPromptChange: (p) => prompts.push(p),
    });
    const marquee = new CadMarqueeController({
      container, renderer, cadSession: session, modifyController: mod, standaloneKeyEvents: false,
      onSelectionChange() {},
    });
    coord.hasRecentDragInteraction = () => marquee.consumePostDragClick();

    mod.activateTool('STRETCH');
    const tc = mod.transformController;
    assert.equal(tc.step, 0);

    // Right-to-left crossing marquee only around (1000,0) -> ndc x in [0.4..0.6] (screen x 700..800)
    marquee.handlePointerDown({ button: 0, clientX: 800, clientY: 380, pointerId: 1 });
    marquee.handlePointerMove({ button: 0, clientX: 700, clientY: 420 });
    marquee.handlePointerUp({ button: 0, clientX: 700, clientY: 420, pointerId: 1 });

    assert.equal(tc.step, 1, 'Crossing marquee advances STRETCH directly to base-point step 1');
    assert.equal(tc.crossingBox?.mode, 'projected-ndc');
    assert.deepEqual(tc.targetEntityIds, [line.id]);
    assert.match(prompts.at(-1) || '', /base point/i);

    // Trailing browser synthetic click right after pointerup must NOT advance step 1 -> step 2!
    mod.handlePointerClick({ clientX: 700, clientY: 420 });
    assert.equal(tc.step, 1, 'Trailing click after marquee drag must be suppressed');

    // While tc.step === 1, marquee controller must yield (never start a drag box)
    marquee.handlePointerDown({ button: 0, clientX: 600, clientY: 380, pointerId: 2 });
    assert.equal(marquee.isDragging, false, 'Marquee must yield when transformController.step > 0');

    // Now set base point & displacement via transformController: only enclosed end moves!
    tc.processAction(null, { x: 1000, y: 0, z: 0 });
    assert.equal(tc.step, 2);
    tc.processAction(null, { x: 1300, y: 200, z: 0 });
    assert.equal(line.geometry.start.x, 0, 'Unenclosed start vertex stays pinned');
    assert.equal(line.geometry.end.x, 1300, 'Enclosed end vertex stretches in X');
    assert.equal(line.geometry.end.y, 200, 'Enclosed end vertex stretches in Y');

    // Single click (distPx < 4) during MOVE step 0 must NOT be suppressed by marquee controller
    session.selectionManager.clear();
    renderer.pick = () => ({ comp: { sourceEntityId: line.id } });
    mod.activateTool('MOVE');
    assert.equal(mod.transformController.step, 0);
    marquee.handlePointerDown({ button: 0, clientX: 500, clientY: 400, pointerId: 3 });
    marquee.handlePointerUp({ button: 0, clientX: 501, clientY: 400, pointerId: 3 });
    mod.handlePointerClick({ clientX: 501, clientY: 400, stopPropagation() {} });
    assert.equal(mod.transformController.step, 1, 'Single click in MOVE step 0 advances directly to step 1');

    // Grip controller yields pointerdown/pointermove while any command tool is active
    let allowGrips = false;
    const gripCtrl = new CadGripController({
      container, renderer, cadSession: session, standaloneKeyEvents: false,
      shouldAllowDeselect: () => allowGrips,
    });
    gripCtrl.setSelectedEntities([line], session.document);
    renderer.pickViewPlane = () => ({ x: 1300, y: 200, z: 0 });
    gripCtrl.handlePointerDown({ button: 0, clientX: 700, clientY: 400, pointerId: 4, preventDefault() {}, stopPropagation() {} });
    assert.equal(gripCtrl.isDragging, false, 'GripController yields while command tool is active');
    allowGrips = true;
    gripCtrl.handlePointerDown({ button: 0, clientX: 700, clientY: 400, pointerId: 5, preventDefault() {}, stopPropagation() {} });
    assert.equal(gripCtrl.isDragging, true, 'GripController activates grip when idle');
  });
});



test('F32: computeRendererPickThreshold scales perspective pick threshold with camera distance and FOV', () => {
  const container = { clientHeight: 800 };
  const controlsNear = { target: { x: 0, y: 0, z: 0 } };
  const perspNear = { isOrthographicCamera: false, fov: 45, zoom: 1, position: { distanceTo: () => 500 } };
  const perspFar = { isOrthographicCamera: false, fov: 45, zoom: 1, position: { distanceTo: () => 5000 } };

  const tNear = computeRendererPickThreshold(perspNear, controlsNear, container);
  const tFar = computeRendererPickThreshold(perspFar, controlsNear, container);
  assert.ok(Math.abs(tFar / tNear - 10) < 1e-6, 'Perspective threshold scales 10x at 10x camera distance');
  assert.ok(tNear < 8, 'Close perspective camera is sharper than old hardcoded 8mm');
  assert.ok(tFar > 30, 'Zoomed-out perspective camera expands pick radius proportionally');

  const ortho = { isOrthographicCamera: true, top: 400, bottom: -400, zoom: 2 };
  assert.ok(Math.abs(computeRendererPickThreshold(ortho, controlsNear, container) - 4) < 1e-6);
});

test('F33 & F34: Single Esc blurs empty cmdInput and clears idle selection; snapbar toggles have ARIA role="button"', () => {
  let selCount = 2;
  let cleared = false;
  let blurred = false;
  const cmdInput = { value: '', blur() { blurred = true; }, closest: (s) => (s?.includes?.('cmdbar') ? { id: 'hifi-cad-cmdbar' } : null) };
  const coord = {
    commandBar: { inputEl: cmdInput },
    isAnyToolActive: () => false,
    _deactivateAllTools() {},
    _ctx: { clearActiveToolUi() {}, syncCadHud() {}, setViewerStatus() {} },
    gripController: { activeGrips: [], clearSelection() {} },
    marqueeController: { onSelectionChange() {} },
    session: { selectionManager: { get count() { return selCount; }, clear() { selCount = 0; cleared = true; } } },
  };

  // First Esc when empty cmdInput + idle selection: blurs cmdInput AND clears selection in 1 step
  const ev = { key: 'Escape', preventDefault() {}, stopPropagation() {}, stopImmediatePropagation() {} };
  assert.equal(handleCadEscapeKey(coord, ev, { isTyping: true, target: cmdInput }), true);
  assert.equal(blurred, true);
  assert.equal(cleared, true);
  assert.equal(selCount, 0);

  // BM1 visible panel with !isTyping still returns false without ReferenceError
  const bm1Target = { closest: (s) => (s.includes('.hifi-bm1-dashboard-panel') ? { classList: { contains: () => false } } : null) };
  assert.equal(handleCadEscapeKey(coord, ev, { isTyping: false, target: bm1Target }), false);

  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  for (const id of ['hifi-snap-mode', 'hifi-ortho-mode', 'hifi-polar-mode', 'hifi-esc-mode', 'hifi-active-layer-pill']) {
    const re = new RegExp(`id="${id}"[^>]*role="button"`);
    assert.match(html, re, `${id} in index.html must expose role="button"`);
  }
});
