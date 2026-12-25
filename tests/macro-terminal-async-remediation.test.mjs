import test from 'node:test';
import assert from 'node:assert/strict';

import { initMacroTerminal } from '../macro/macro-terminal.js';
import { clearHistory, historyCount } from '../macro/macro-history.js';
import { executeMacro, executeMacroAsync, lintMacroScript, listMacroCommands } from '../macro/macro-engine.js';
import { removeMacroScriptLibraryEntry, saveMacroScriptLibraryToStorage, buildDefaultMacroScriptLibrary } from '../macro/macro-script-library.js';
import { buildMacroScriptExample } from '../macro/macro-script-io.js';
import { createRouteEngine } from '../editor/route-engine.js';
import { createCadDocumentSession } from '../js/ui/cad/cad-document-session.js';
import { CAD_MACRO_COMMANDS } from '../macro/macro-cad-bridge.js';

function createMockDom() {
  const nodes = new Map();
  let removed = false;
  const make = (tag = 'div') => ({
    tagName: tag.toUpperCase(),
    style: {},
    value: '',
    checked: true,
    textContent: '',
    isConnected: true,
    listeners: {},
    removedListeners: [],
    children: [],
    set innerHTML(v) {
      this._innerHTML = v;
      if (v === '') this.children = [];
    },
    get innerHTML() {
      return this._innerHTML || '';
    },
    classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
    addEventListener(type, fn) {
      (this.listeners[type] ||= []).push(fn);
    },
    removeEventListener(type, fn) {
      this.removedListeners.push([type, fn]);
      this.listeners[type] = (this.listeners[type] || []).filter((f) => f !== fn);
    },
    appendChild(child) {
      this.children.push(child);
      return child;
    },
    get firstElementChild() {
      return this.children[0] || null;
    },
    remove() {
      removed = true;
    },
    click() {},
    after() {},
    setAttribute() {},
    querySelectorAll: () => [],
    querySelector(sel) {
      if (!nodes.has(sel)) {
        const el = make();
        if (sel === '#macro-script-lint-before-run' || sel === '#macro-script-stop-on-error') el.checked = true;
        nodes.set(sel, el);
      }
      return nodes.get(sel);
    },
  });
  const doc = {
    createElement: (tag) => {
      const el = make(tag);
      el.remove = () => {
        const out = nodes.get('#macro-output');
        if (out) {
          const idx = out.children.indexOf(el);
          if (idx >= 0) out.children.splice(idx, 1);
        }
      };
      return el;
    },
    body: make('body'),
    getElementById: () => null,
  };
  return { doc, nodes, make, isHostRemoved: () => removed };
}

test('P0: runScriptAsync enforces lint gate, exposes Export Blocked, and disposes cleanly with capped logs', async () => {
  const { doc, nodes } = createMockDom();
  const prevDoc = globalThis.document;
  const prevBlob = globalThis.Blob;
  const prevUrl = globalThis.URL;
  const engine = createRouteEngine();
  const container = { style: {}, children: [], appendChild(c) { this.children.push(c); } };

  globalThis.document = doc;
  globalThis.Blob = class MockBlob { constructor(parts) { this.text = parts.join(''); } };
  globalThis.URL = { createObjectURL: () => 'blob:mock', revokeObjectURL: () => {} };

  try {
    let viewerComps = [];
    const terminal = initMacroTerminal({
      container,
      renderer: { loadComponents(c) { viewerComps = c; } },
      getComponents: () => viewerComps,
      setComponents: (c) => { viewerComps = c; },
      getDomain: () => ({}),
      getRouteEngine: () => engine,
    });

    nodes.get('#macro-script-textarea').value = 'LINE 0,0,0 1000,0,0\nUNKNOWN_BAD_CMD\n';
    nodes.get('#macro-script-lint-before-run').checked = true;
    const blocked = await terminal.runScriptAsync(terminal.getScript(), {
      lintBeforeRun: true,
      stopOnError: true,
      sourceName: 'panel-test',
    });

    assert.equal(blocked.blocked, true);
    assert.equal(engine.getRoutes().length, 0, 'Lint gate prevented any execution');
    assert.ok(terminal.getLastScriptRunBlockedReport(), 'lastScriptRunBlockedReport must stay populated');
    const exported = terminal.exportLastRunBlockedReport();
    assert.equal(exported?.mime, 'application/json;charset=utf-8');
    assert.ok(exported?.text.includes('UNKNOWN_BAD_CMD'));

    // Log cap enforcement
    for (let i = 0; i < 450; i += 1) await terminal.executeInputLineAsync('LIST');
    assert.ok(nodes.get('#macro-output').children.length <= 400, 'Terminal log DOM rows must stay capped');

    terminal.dispose();
    assert.equal((nodes.get('#macro-run-script').listeners.click || []).length, 0, 'dispose() must unbind DOM listeners');
    assert.ok(nodes.get('#macro-run-script').removedListeners.length >= 1);
  } finally {
    engine.dispose();
    globalThis.document = prevDoc;
    globalThis.Blob = prevBlob;
    globalThis.URL = prevUrl;
  }
});

test('P0: runScriptAsync rollback leaves zero orphaned viewer/history/log state when failing mid-script', async () => {
  clearHistory();
  const { doc, nodes } = createMockDom();
  const prevDoc = globalThis.document;
  const engine = createRouteEngine();
  const container = { style: {}, children: [], appendChild() {} };
  globalThis.document = doc;

  try {
    let viewerComps = [];
    const terminal = initMacroTerminal({
      container,
      renderer: { loadComponents(c) { viewerComps = c; } },
      getComponents: () => viewerComps,
      setComponents: (c) => { viewerComps = c; },
      getDomain: () => ({}),
      getRouteEngine: () => engine,
    });
    const out = nodes.get('#macro-output');
    const startCount = out.children.length;

    const report = await terminal.runScriptAsync(
      'LINE 0,0,0 1000,0,0\nFAILING_CMD_AT_LINE_2',
      { lintBeforeRun: false, stopOnError: true, sourceName: 'rollback-test' },
    );

    assert.equal(report.ok, false);
    assert.equal(report.rolledBack, true);
    assert.equal(engine.getRoutes().length, 0);
    assert.equal(viewerComps.length, 0);
    assert.equal(historyCount(), 0);
    const logged = out.children.slice(startCount).map((n) => n.textContent);
    assert.ok(logged.some((t) => t.includes('rolled back')));
    assert.equal(logged.some((t) => t.startsWith('✓')), false);
    terminal.dispose();
  } finally {
    clearHistory();
    engine.dispose();
    globalThis.document = prevDoc;
  }
});

test('P0: executeMacroInContext restores ALL captureSession fields in standalone/CAD mode without routeEngine', async () => {
  const { registerCommand } = await import('../macro/macro-engine.js');
  registerCommand('__TEST_MUTATE_AND_FAIL', (_args, c) => {
    c.workingOrigin = { x: 999, y: 999, z: 999 };
    c.workingAlignment = 'UP';
    c.pipeline = 'BROKEN';
    c.defaultOD = 999;
    c.defaultMat = 'SS';
    c.__macroIdCounters.pipe = 99;
    throw new Error('Synthetic mid-execution failure');
  });

  const session = createCadDocumentSession();
  session.createBlankDocument('rollback-cad.dxf');
  const cadCtx = {
    workingOrigin: { x: 100, y: 200, z: 0 },
    workingAlignment: 'NORTH',
    pipeline: 'P-100',
    defaultOD: 168.3,
    defaultMat: 'CS',
    lastPoint: { x: 5, y: 5, z: 0 },
    lastEntities: [],
    __macroIdCounters: { pipe: 2 },
    cadSession: session,
  };
  await assert.rejects(() => executeMacroAsync('__TEST_MUTATE_AND_FAIL', cadCtx), /Synthetic/);
  assert.deepEqual(cadCtx.workingOrigin, { x: 100, y: 200, z: 0 });
  assert.equal(cadCtx.workingAlignment, 'NORTH');
  assert.equal(cadCtx.pipeline, 'P-100');
  assert.equal(cadCtx.defaultOD, 168.3);
  assert.equal(cadCtx.defaultMat, 'CS');
  assert.equal(cadCtx.__macroIdCounters.pipe, 2);
});

test('P1: atomic commands pass linter & execute async, library/storage bugs fixed, no null labels', async () => {
  const cmds = listMacroCommands();
  for (const c of ['SET_DRY_MASS', 'ENGINEERING_DIM_LINEAR', 'ENGINEERING_DIM_ALIGNED']) {
    assert.ok(cmds.includes(c), `${c} must appear in listMacroCommands()`);
  }
  const lint = lintMacroScript([
    'SET_DRY_MASS ROUTE=R-1 ID=S-1 KG=12.5',
    'ENGINEERING_DIM_LINEAR 0,0,0 1000,0,0 0,-50,0 ID=d1 HEIGHT=25',
    'ENGINEERING_DIM_ALIGNED 0,0,0 1000,500,0 0,-50,0 ID=d2 HEIGHT=25',
  ].join('\n'));
  assert.equal(lint.ok, true, JSON.stringify(lint.issues));

  // Cross-mode warning advisory (non-blocking)
  const warnLint = lintMacroScript('OCR_CONVERT', { mode: 'engineering' });
  assert.equal(warnLint.ok, true);
  assert.equal(warnLint.warningCount, 1);

  // Library removal with unsanitized ID & quota-safe save
  const lib = [{ id: 'My Script!', name: 'S', script: 'ROUTES', tags: [] }];
  const res = removeMacroScriptLibraryEntry(lib, 'My Script!');
  assert.ok(res.removed);
  assert.equal(res.entries.length, 0);
  assert.doesNotThrow(() => saveMacroScriptLibraryToStorage({ setItem() { throw new Error('QuotaExceededError'); } }, lib));

  // Null-safe TEE and REDUCER live formatting (executeMacroAsync enables live engineering mode)
  const engRe = createRouteEngine();
  const engCtx = { getRouteEngine: () => engRe };
  try {
    const tee = await executeMacroAsync('TEE 0,0,0 1000,0,0 500,500,0 OD=168.3', engCtx);
    assert.equal(tee.comp.label.includes('null'), false);
    assert.equal(tee.comp.attributes['BRANCH-BORE'], undefined);

    const red = await executeMacroAsync('REDUCER 0,0,0 500,0,0', engCtx);
    assert.equal(red.comp.label.includes('null'), false);
    assert.equal(red.message.includes('null'), false);
    assert.equal(red.comp.attributes.OD1, undefined);
    assert.equal(red.comp.attributes.OD2, undefined);

    const flg = await executeMacroAsync('FLANGE 0,0,0', engCtx);
    assert.equal(flg.comp.label.includes('null'), false);
    assert.equal(flg.message.includes('undefined'), false);

    // Example script works even when another route already exists!
    const routeRe = createRouteEngine();
    const routeCtx = { getRouteEngine: () => routeRe };
    try {
      executeMacro('LINE 0,0,0 500,0,0', routeCtx);
      for (const line of buildMacroScriptExample().split('\n')) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith(';')) continue;
        const out = executeMacro(trimmed, routeCtx);
        assert.ok(out);
      }
    } finally {
      routeRe.dispose();
    }
    assert.ok(buildDefaultMacroScriptLibrary()[0].script.includes('USE_ROUTE LAST'));
  } finally {
    engRe.dispose();
  }
});

test('P1/P2: CAD multi-segment LINE is 1 composite undo, MIRROR/COPY report actual count, OCR_CONVERT uses submitCommand, insertController receives attrs pre-commit', async () => {
  const session = createCadDocumentSession();
  session.createBlankDocument('cad-remediation.dxf');
  const insertedCalls = [];
  const coordinator = {
    session,
    hasDocument: () => session.hasDocument(),
    insertController: {
      computeAlignment: (pt) => ({ point: pt, angleDeg: 0 }),
      insertComponent(type, pt, deg, attrs) {
        insertedCalls.push({ type, pt, deg, attrs });
        return { id: 'ins-1', type: 'INSERT', attributes: { componentType: type, ...attrs } };
      },
    },
  };
  const ctx = { getCadCoordinator: () => coordinator };

  // Multi-segment LINE => 1 composite command on undoStack
  const undoBefore = session.commandHistory.undoCount;
  const lineRes = await executeMacroAsync('LINE 0,0 1000,0 1000,500 0,500', ctx);
  assert.equal(lineRes.cadEntities.length, 3);
  assert.equal(session.commandHistory.undoCount, undoBefore + 1);
  assert.ok(session.undo());
  assert.equal(session.document.entities.filter((e) => !e.state?.deleted).length, 0);

  // COPY & MIRROR report post-exec createdEntities.length accurately (2 copied -> 2, even when ids passed)
  const l1 = (await executeMacroAsync('LINE 0,0 500,0', ctx)).cadEntities[0];
  const l2 = (await executeMacroAsync('LINE 0,200 500,200', ctx)).cadEntities[0];
  const copyRes = await executeMacroAsync(`COPY ${l1.id},${l2.id} 1000,0`, ctx);
  assert.match(copyRes.message, /COPY created 2 entity\(s\)/);
  const mirRes = await executeMacroAsync(`MIRROR ${l1.id},${l2.id} 0,-100 1000,-100`, ctx);
  assert.match(mirRes.message, /MIRROR created 2 entity\(s\)/);

  // VALVE passes { size, rating, subtype } into insertComponent() pre-commit
  const valveRes = await executeMacroAsync('VALVE 200,0 SIZE=150 RATING=300 TYPE=BALL', ctx);
  assert.equal(insertedCalls[0].attrs.size, '150');
  assert.equal(insertedCalls[0].attrs.rating, '300');
  assert.equal(insertedCalls[0].attrs.subtype, 'BALL');
  assert.equal(valveRes.cadEntities[0].attributes.size, '150');

  // OCR_CONVERT goes through session.submitCommand in async mode
  await executeMacroAsync('LINE 5000,0 5200,0', ctx);
  await executeMacroAsync('LINE 5200.5,0 5500,0', ctx);
  let submitted = 0;
  const origSubmit = session.submitCommand.bind(session);
  session.submitCommand = (cmd, meta) => {
    submitted += 1;
    return origSubmit(cmd, meta);
  };
  const ocrRes = await executeMacroAsync('OCR_CONVERT GAP=2 TOLERANCE=fixed', ctx);
  assert.equal(submitted, 1, 'OCR_CONVERT must commit via commitNativeMacro / session.submitCommand in async mode');
  assert.match(ocrRes.message, /^OCR_CONVERT:/);

  // CAD_MACRO_COMMANDS must contain unique entries without duplicates
  assert.equal(new Set(CAD_MACRO_COMMANDS).size, CAD_MACRO_COMMANDS.length);
});

test('UX Parity: HELP/CLEAR/UNDO/REDO/FIT in 3D, Ctrl+Y, aliases, 2D coords in Engineering, bare CIRCLE radius, ARC validation, selection fallbacks, LIST truncation', async () => {
  const { doc, nodes } = createMockDom();
  const prevDoc = globalThis.document;
  globalThis.document = doc;
  const engine = createRouteEngine();
  const container = { style: {}, children: [], appendChild(c) { this.children.push(c); } };
  let fitted = 0;
  let viewerComps = [];

  try {
    const terminal = initMacroTerminal({
      container,
      renderer: {
        loadComponents(c) { viewerComps = c; },
        fitAll() { fitted += 1; },
      },
      getComponents: () => viewerComps,
      setComponents: (c) => { viewerComps = c; },
      getDomain: () => ({}),
      getRouteEngine: () => engine,
    });

    // Mode-aware HELP & F1 + topic filtering covering omitted commands
    const hAll = await terminal.executeInputLineAsync('HELP ALL');
    assert.equal(hAll.ok, true);
    const helpJoined = hAll.result.lines.join('\n');
    for (const token of ['PIPE_ATTACHMENT', 'FLANGE_PAIR', 'OCR_CONVERT', 'LAYISO', 'SET_DRY_MASS', 'ENGINEERING_DIM_LINEAR', 'SECTIONPROPS', 'EXPORTCSV']) {
      assert.ok(helpJoined.includes(token), `HELP must document ${token}`);
    }
    const hAlias = executeMacro('? PIPE_ATTACHMENT', terminal.ctx);
    assert.ok(hAlias.lines.some((l) => l.includes('PIPE_ATTACHMENT')));

    // CLEAR / CLS empties terminal output
    assert.ok(nodes.get('#macro-output').children.length > 0);
    await terminal.executeInputLineAsync('CLEAR');
    assert.equal(nodes.get('#macro-output').children.length, 0);

    // 2D coordinates in Engineering mode + bare scalar CIRCLE radius + ARC radius guard
    const cRes = await terminal.executeInputLineAsync('CIRCLE 0,0 500');
    assert.equal(cRes.ok, true);
    assert.equal(cRes.result.comp.geometry.radius, 500);
    assert.equal(cRes.result.comp.geometry.origin.z, 0);

    const aGood = executeMacro('ARC 0,0 500,0 0,500', terminal.ctx);
    assert.equal(aGood.comp.geometry.radius, 500);
    assert.throws(() => executeMacro('ARC 0,0 500,0 0,800', terminal.ctx), /end point radius/);

    // Alias + 2D route line + UNDO / REDO / Ctrl+Y / FIT in 3D Engineering mode
    const l2d = await terminal.executeInputLineAsync('L 0,0 1000,0');
    assert.equal(l2d.ok, true);
    assert.equal(engine.getRoutes().length, 1);

    const u1 = await terminal.executeInputLineAsync('UNDO');
    assert.equal(u1.ok, true);
    assert.equal(engine.getRoutes().length, 0);

    const r1 = await terminal.executeInputLineAsync('REDO');
    assert.equal(r1.ok, true);
    assert.equal(engine.getRoutes().length, 1);

    // Ctrl+Z then Ctrl+Y keydown handlers on #macro-input
    const onKeyDown = nodes.get('#macro-input').listeners.keydown[0];
    onKeyDown({ key: 'z', ctrlKey: true, preventDefault() {} });
    await new Promise((r) => setTimeout(r, 25));
    assert.equal(engine.getRoutes().length, 0);
    onKeyDown({ key: 'y', ctrlKey: true, preventDefault() {} });
    await new Promise((r) => setTimeout(r, 25));
    assert.equal(engine.getRoutes().length, 1);

    const fitRes = await terminal.executeInputLineAsync('FIT');
    assert.equal(fitRes.ok, true);
    assert.equal(fitted, 1);

    const sched = executeMacro('BOM', terminal.ctx);
    assert.match(sched.message, /^SCHEDULE:/);

    // 2D CAD parity: selection fallback for SECTIONPROPS & LAYISO/LAYOFF, utilities, LIST truncation, ROUTE warning
    const session = createCadDocumentSession();
    session.createBlankDocument('ux-parity.dxf');
    const cadCoordinator = {
      session,
      hasDocument: () => session.hasDocument(),
      undo: () => session.undo(),
      redo: () => session.redo(),
      layerManager: { refresh() {}, toggle() {} },
    };
    const cadCtx = { getCadCoordinator: () => cadCoordinator, getRouteEngine: () => engine };

    // ROUTE while 2D CAD open emits explicit hybrid-mode warning, and CAD_NEW clears stale routeState
    const routeWarn = executeMacro('ROUTE PIPELINE=P-1', cadCtx);
    assert.ok(routeWarn.warnings.some((w) => w.includes('2D CAD document active')));
    executeMacro('END', cadCtx);

    const rect = executeMacro('REC 0,0 1000,500', cadCtx).cadEntity;
    executeMacro('LAYER_NEW PIPING COLOR=3', cadCtx);
    const l2 = executeMacro('L 0,0 500,0 LAYER=PIPING', cadCtx).cadEntities[0];

    // LAYISO without args uses selected entity's layer (PIPING), isolating layer 0 off
    session.selectionManager.select([l2.id]);
    const isoRes = executeMacro('LAYISO', cadCtx);
    assert.deepEqual(isoRes.layers, ['PIPING']);
    assert.equal(session.document.getLayer('0').off, true);
    executeMacro('LAYON', cadCtx);

    // SECTIONPROPS without IDs falls back to active selection
    session.selectionManager.select([rect.id]);
    const secRes = executeMacro('SECTIONPROPS', cadCtx);
    assert.ok(secRes.report?.properties?.area > 0);

    // Aliases ERASE/MT/LE/SPL/SCHEDULE/EXPORTCSV/SELALL/LA/CUT in CAD
    executeMacro('SPL 0,0 250,200 500,0', cadCtx);
    const mt = executeMacro('MT 100,100 "NOTE"', cadCtx).cadEntity;
    assert.equal(mt.type, 'MTEXT');
    assert.match(executeMacro('SCHEDULE', cadCtx).message, /^SCHEDULE:/);
    assert.match(executeMacro('EXPORTCSV', cadCtx).message, /^EXPORTCSV:/);
    assert.match(executeMacro('SELALL', cadCtx).message, /^SELALL:/);
    assert.equal(session.selectionManager.getIds().length > 0, true);
    assert.match(executeMacro('LA', cadCtx).message, /^CAD Layers:/);

    // LIST > 50 reports truncation cleanly
    for (let i = 0; i < 55; i++) executeMacro(`L ${i * 10},0 ${i * 10},100`, cadCtx);
    const listRes = executeMacro('LIST LINE', cadCtx);
    assert.equal(listRes.truncated, true);
    assert.match(listRes.message, /showing first 50/);

    // CUT deletes selected entities cleanly when headless, and CAD_NEW resets stale routeState
    executeMacro('ROUTE PIPELINE=P-STALE', cadCtx);
    assert.equal(Boolean(cadCtx.routeState?.active), true);
    cadCoordinator.newBlankDocument = (name) => session.createBlankDocument(name);
    executeMacro('CAD_NEW fresh.dxf', cadCtx);
    assert.equal(cadCtx.routeState, null);

    terminal.dispose();
  } finally {
    engine.dispose();
    globalThis.document = prevDoc;
  }
});

test('Audit: unknown bore is never written as text, DELETE follows the selection, CSV cells are escaped, a failed library save is reported', async () => {
  const engine = createRouteEngine();
  try {
    // An engine without prepared runs takes the component path, where the unknown bore was written out.
    const plain = Object.create(engine, { executePrepared: { value: undefined } });
    const ctx = { getRouteEngine: () => plain };
    await executeMacroAsync('ROUTE PIPELINE=P-1', ctx);
    await executeMacroAsync('START 0,0,0', ctx);
    const run = await executeMacroAsync('RUN 1000,0,0', ctx);
    const pipe = (run.comps || [run.comp]).find((c) => c.type === 'PIPE');
    assert.notEqual(pipe.attributes.BORE, 'null');
    assert.equal(/null|NaN/.test(JSON.stringify([pipe.attributes, pipe.label, run.message])), false);
    await executeMacroAsync('END', ctx);
  } finally { engine.dispose(); }

  const other = createRouteEngine();
  try {
    const ctx = { getRouteEngine: () => other };
    executeMacro('LINE 0,0,0 1000,0,0', ctx);
    executeMacro('LINE 0,5000,0 1000,5000,0', ctx);
    const [first, second] = other.getRoutes();
    ctx.lastEntities = [{ routeId: second.id, segmentId: second.segments[0].id }];
    const state = other.getState();
    const view = Object.create(other, { getState: { value: () => ({ ...state, selection: { ...state.selection, activeRouteId: first.id, selectedSegmentId: first.segments[0].id } }) } });
    const picked = executeMacro('DELETE', { ...ctx, getRouteEngine: () => view });
    assert.equal(picked.targetId, first.segments[0].id, 'the selected item is deleted, not the one drawn last');
    const none = Object.create(other, { getState: { value: () => ({ ...other.getState(), selection: {} }) } });
    assert.throws(() => executeMacro('DELETE', { ...ctx, getRouteEngine: () => none }), /select an item/);
  } finally { other.dispose(); }

  const csv = executeMacro('EXPORTCSV', { getComponents: () => [{ id: 'P,1"x', type: 'PIPE', label: '=2+3' }] }).csv.split('\r\n')[1];
  assert.equal(csv, '"P,1""x",PIPE,\'=2+3');

  const failures = [];
  const lib = [{ id: 's', name: 'S', script: 'ROUTES', tags: [] }];
  saveMacroScriptLibraryToStorage({ setItem() { throw new Error('QuotaExceededError'); } }, lib, undefined, (e) => failures.push(e.message));
  assert.deepEqual(failures, ['QuotaExceededError']);
});
