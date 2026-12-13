import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { CadDocumentSession } from '../../js/ui/cad/cad-document-session.js';
import { DxfEntity } from '../../formats/dxf/model/dxf-entity.js';
import { AddEntityCommand, CreateLayerCommand, SetLayerStateCommand } from '../../core/commands/cad/index.js';
import { CadLayerManager } from '../../js/ui/cad/cad-layer-manager.js';
import { isolateLayers, turnOffLayers, turnAllLayersOn } from '../../js/ui/cad/cad-layer-quick-ops.js';
import { openInlineBlockCreatePrompt } from '../../js/ui/cad/cad-text-edit-helper.js';
import { entitiesToCsvString } from '../../js/ui/cad/cad-property-exporter.js';
import { DxfDocumentWriter } from '../../formats/dxf/writer/dxf-document-writer.js';
import { pickEventWorldPoint } from '../../js/renderer/cad-camera-fit.js';
import { CadInputRouter } from '../../js/renderer/cad-input-router.js';

function makeDomStub() {
  const listeners = new Map();
  function makeEl(tag = 'div') {
    const children = [];
    const attrs = {};
    return {
      tagName: tag.toUpperCase(),
      style: {},
      dataset: {},
      className: '',
      value: '',
      textContent: '',
      innerHTML: '',
      children,
      parentNode: null,
      get options() { return children.filter((c) => c.tagName === 'OPTION'); },
      classList: {
        _s: new Set(),
        add(...a) { a.forEach((x) => this._s.add(x)); },
        remove(...a) { a.forEach((x) => this._s.delete(x)); },
        toggle(k, v) { if (v) this._s.add(k); else this._s.delete(k); },
        contains(k) { return this._s.has(k); },
      },
      appendChild(c) { if (typeof c === 'string') return c; c.parentNode = this; children.push(c); return c; },
      append(...nodes) { for (const n of nodes) this.appendChild(n); },
      remove() {
        if (this.parentNode) {
          const idx = this.parentNode.children.indexOf(this);
          if (idx >= 0) this.parentNode.children.splice(idx, 1);
          this.parentNode = null;
        }
      },
      addEventListener(k, fn) { if (!listeners.has(k)) listeners.set(k, []); listeners.get(k).push(fn); },
      removeEventListener(k, fn) {
        const arr = listeners.get(k) || [];
        const idx = arr.indexOf(fn);
        if (idx >= 0) arr.splice(idx, 1);
      },
      setAttribute(k, v) { attrs[k] = String(v); },
      getAttribute(k) { return attrs[k]; },
      focus() { globalThis.document.activeElement = this; },
      select() {},
      setSelectionRange() {},
      closest() { return null; },
      getBoundingClientRect() { return { left: 0, top: 0, width: 800, height: 600 }; },
      querySelectorAll(sel) {
        const out = [];
        const walk = (n) => {
          for (const c of n.children || []) {
            if (c.tagName === sel.toUpperCase()) out.push(c);
            walk(c);
          }
        };
        walk(this);
        return out;
      },
      querySelector(sel) { return this.querySelectorAll(sel)[0] || null; },
    };
  }
  const body = makeEl('body');
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevStyle = globalThis.getComputedStyle;
  const prevRaf = globalThis.requestAnimationFrame;
  globalThis.document = { body, activeElement: null, createElement: (t) => makeEl(t), head: makeEl('head'), getElementById: () => null };
  globalThis.window = { innerWidth: 1200, innerHeight: 800, addEventListener() {}, removeEventListener() {} };
  globalThis.getComputedStyle = () => ({ position: 'static' });
  globalThis.requestAnimationFrame = () => 0;
  return {
    makeEl,
    restore() {
      globalThis.document = prevDoc;
      globalThis.window = prevWin;
      globalThis.getComputedStyle = prevStyle;
      globalThis.requestAnimationFrame = prevRaf;
    },
  };
}

test('F30: SetLayerStateCommand Undo/Redo symmetry & CadLayerManager renderer synchronization', () => {
  const session = new CadDocumentSession();
  session.createBlankDocument('f30-layer-state.dxf');
  const ent = new DxfEntity({
    type: 'LINE',
    layerId: '0',
    geometry: { start: { x: 0, y: 0, z: 0 }, end: { x: 100, y: 0, z: 0 } },
  });
  session.executeCommand(new AddEntityCommand(ent));

  let lastRenderedPrimitives = null;
  const renderer = {
    renderCadModel(rm) {
      lastRenderedPrimitives = rm?.primitives?.length ?? 0;
    },
  };
  const mgr = new CadLayerManager({ cadSession: session, renderer });

  mgr.cycleLayerColor('0');
  assert.equal(session.document.getLayer('0').colorIndex, 8);
  assert.equal(session.renderModel.primitives[0].style.color, 0x414141);
  assert.equal(lastRenderedPrimitives, 1);

  session.undo();
  assert.equal(session.document.getLayer('0').colorIndex, 7);
  assert.equal(session.renderModel.primitives[0].style.color, 0xffffff);

  session.redo();
  assert.equal(session.document.getLayer('0').colorIndex, 8);
  assert.equal(session.renderModel.primitives[0].style.color, 0x414141);

  mgr.setLayerVisibility('0', false);
  assert.equal(session.document.getLayer('0').off, true);
  assert.equal(lastRenderedPrimitives, 0, 'Hide layer syncs renderer without leaving stale visible primitives');

  mgr.setLayerVisibility('0', true);
  assert.equal(session.document.getLayer('0').off, false);
  assert.equal(lastRenderedPrimitives, 1, 'Show layer restores primitives on renderer');

  session.executeCommand(new SetLayerStateCommand([{ layerName: '0', frozen: true, locked: true }]));
  assert.equal(session.document.getLayer('0').frozen, true);
  assert.equal(session.document.getLayer('0').locked, true);
  session.undo();
  assert.equal(session.document.getLayer('0').frozen, false);
  assert.equal(session.document.getLayer('0').locked, false);
  session.redo();
  assert.equal(session.document.getLayer('0').frozen, true);
  assert.equal(session.document.getLayer('0').locked, true);
});

test('F31: CadLayerManager no-op actions preserve implicit DXF layers & byte-identical untouched Save', () => {
  const minimalImplicit = [
    '  0', 'SECTION', '  2', 'ENTITIES',
    '  0', 'LINE', '  8', 'GT_1',
    ' 10', '0', ' 20', '0', ' 11', '25', ' 21', '0',
    '  0', 'ENDSEC', '  0', 'EOF', '',
  ].join('\n');
  const session = new CadDocumentSession();
  session.loadDxf(minimalImplicit, 'implicit-noop.dxf');
  const mgr = new CadLayerManager({ cadSession: session, renderer: { renderCadModel() {} } });

  mgr.unlockAll();
  mgr.turnAllOn();
  mgr.isolateLayer('GT_1');
  mgr.setLayerVisibility('GT_1', true);
  mgr.setLayerFrozen('GT_1', false);
  mgr.setLayerLocked('GT_1', false);
  assert.equal(session.commandHistory.undoCount, 0, 'No-op layer operations must not push phantom Undo entries');
  assert.equal(session.isDirty(), false, 'No-op layer operations must not mark untouched DXF dirty');
  assert.equal(session.document.getLayer('GT_1'), null, 'GT_1 remains implicit until actually mutated');

  // Actual mutation (hide -> undo -> redo)
  mgr.setLayerVisibility('GT_1', false);
  assert.equal(session.document.getLayer('GT_1')?.off, true);
  assert.equal(session.commandHistory.undoCount, 1);
  session.undo();
  assert.equal(session.document.getLayer('GT_1'), null);
  session.redo();
  assert.equal(session.document.getLayer('GT_1')?.off, true);

  // Real STD-98 byte-identity preservation when present
  const stdPath = 'Comments/dxf-1/STD-98-103440-MP-2343-00001-0018-GG1000SR0523-01.dxf';
  if (fs.existsSync(stdPath)) {
    const rawBytes = fs.readFileSync(stdPath);
    const s98 = new CadDocumentSession();
    s98.loadDxf(rawBytes, 'STD-98.dxf');
    const m98 = new CadLayerManager({ cadSession: s98, renderer: { renderCadModel() {} } });
    m98.unlockAll();
    m98.turnAllOn();
    m98.isolateLayer('GT_1');
    assert.equal(s98.isDirty(), false);
    assert.equal(Buffer.compare(rawBytes, DxfDocumentWriter.writeBytes(s98.document)), 0);
  }

  // Verify quick-ops on multi-layer implicit doc also Undo cleanly
  const sMulti = new CadDocumentSession();
  sMulti.loadDxf(minimalImplicit.replace('  0\nENDSEC', '  0\nLINE\n  8\nAUX\n 10\n0\n 20\n10\n 11\n10\n 21\n10\n  0\nENDSEC'), 'multi.dxf');
  isolateLayers(sMulti.document, ['GT_1'], sMulti);
  assert.equal(sMulti.document.getLayer('AUX')?.off, true);
  assert.equal(sMulti.document.getLayer('GT_1'), null, 'Unchanged implicit target GT_1 stays implicit during isolateLayers');
  turnAllLayersOn(sMulti.document, sMulti);
  assert.equal(sMulti.document.getLayer('AUX')?.off, false);
  turnOffLayers(sMulti.document, ['AUX'], sMulti);
  assert.equal(sMulti.document.getLayer('AUX')?.off, true);
  sMulti.undo();
  assert.equal(sMulti.document.getLayer('AUX')?.off, false);
});

test('F32: openInlineBlockCreatePrompt commits block & CSV formula sanitization neutralizes active prefixes', () => {
  const dom = makeDomStub();
  try {
    const session = new CadDocumentSession();
    session.createBlankDocument('f32-block-csv.dxf');
    const line = new DxfEntity({
      type: 'LINE',
      layerId: '0',
      geometry: { start: { x: 0, y: 0, z: 0 }, end: { x: 20, y: 0, z: 0 } },
    });
    const mtext = new DxfEntity({
      type: 'MTEXT',
      layerId: '0',
      geometry: { position: { x: 5, y: 5, z: 0 } },
      attributes: { text: '=CMD("calc")' },
    });
    session.executeCommand(new AddEntityCommand(line));
    session.executeCommand(new AddEntityCommand(mtext));
    session.selectionManager.set([line.id], 'replace');

    const container = dom.makeEl('div');
    let created = null;
    const opened = openInlineBlockCreatePrompt({
      container,
      session,
      _ctx: { setViewerStatus() {} },
      createBlockFromSelection(name) {
        created = name;
        session.executeCommand(new CreateLayerCommand({ name: `BLK_${name}` }));
      },
    });
    assert.equal(opened, true);
    const popup = container.children.at(-1);
    const input = popup.querySelector('input') || popup.querySelector('textarea');
    input.value = 'VALVE_UNIT';
    popup.querySelectorAll('button').find((b) => b.textContent.includes('Apply')).onclick();
    assert.equal(created, 'VALVE_UNIT');

    const csv = entitiesToCsvString([line, mtext], session.document);
    assert.ok(csv.includes(`'=CMD(`), `CSV must neutralize '=' prefix, got:\n${csv}`);
  } finally {
    dom.restore();
  }
});

test('F33: pickEventWorldPoint uses 3D pickViewPlane & CadInputRouter maps C to draft circle', () => {
  const viewCalls = [];
  const renderer = {
    pickViewPlane(ndcX, ndcY, anchor) {
      viewCalls.push({ ndcX, ndcY, anchor });
      return { x: 120, y: 40, z: 15 };
    },
    pickPlane() {
      throw new Error('Should not call XY plane fallback when pickViewPlane succeeds');
    },
  };
  const container = { getBoundingClientRect: () => ({ left: 100, top: 50, width: 400, height: 200 }) };
  const pt = pickEventWorldPoint(renderer, container, { clientX: 300, clientY: 150 }, { x: 10, y: 20, z: 15 });
  assert.deepEqual(pt, { x: 120, y: 40, z: 15 });
  assert.equal(viewCalls.length, 1);

  const activated = [];
  const coord = {
    hasDocument: () => true,
    isAnyToolActive: () => false,
    activateDraftTool: (t) => activated.push(['draft', t]),
    activateModifyTool: (t) => activated.push(['modify', t]),
    modifyController: { shouldAllowShortcut: () => true },
  };
  const router = new CadInputRouter(coord);
  const origWin = globalThis.window;
  globalThis.window = undefined;
  try {
    router.handleKeyDown({ key: 'c', target: { tagName: 'CANVAS' }, preventDefault() {}, stopPropagation() {} });
    router.handleKeyDown({ key: 'm', target: { tagName: 'CANVAS' }, preventDefault() {}, stopPropagation() {} });
    assert.deepEqual(activated, [['draft', 'circle'], ['modify', 'MOVE']]);
  } finally {
    globalThis.window = origWin;
  }
});
