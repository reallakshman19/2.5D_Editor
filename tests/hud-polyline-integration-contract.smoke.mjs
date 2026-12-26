import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRouteEngine} from '../editor/route-engine.js';
import {addPolylineAbsolutePoint,createPolylineDraft} from '../hud/hud-polyline-professional.js';
import {createPipeDrawing} from '../hud/pipe-drawing.js';

const orchestrator = fs.readFileSync('hud/hud-orchestrator.js', 'utf8');
const pipeDrawing = fs.readFileSync('hud/pipe-drawing.js', 'utf8');
const overlay = fs.readFileSync('hud/hud-overlay.js', 'utf8');
const pkg = fs.readFileSync('package.json', 'utf8');

function mustContain(source, text, label = text) {
  assert.ok(source.includes(text), `Missing ${label}`);
}

[
  'hud-polyline-professional.js',
  'createPolylineDraft',
  'addPolylineAbsolutePoint',
  'addPolylineSegment',
  'undoPolylineSegment',
  'closePolylineDraft',
  'pipeDrawing.finishPolyline()',
  'updatePolylineDraftField',
  'POLYLINE_SEGMENT_ADDED',
  'POLYLINE_UNDO',
  'POLYLINE_CLOSE',
].forEach((text) => mustContain(orchestrator, text, `orchestrator ${text}`));

mustContain(pipeDrawing, 'setPolylinePreviewPoint(', 'pipe drawing preview');

[
  'polylineSegmentTableRows',
  'segmentTable',
  'poly-add',
  'poly-undo',
  'poly-close',
  'poly-finish',
  'handlers.addPolylineSegment',
  'handlers.undoPolylineSegment',
  'handlers.closePolyline',
  'handlers.finishPolyline',
].forEach((text) => mustContain(overlay, text, `overlay ${text}`));

[
  'test:hud-polyline-professional',
  'test:hud-polyline-integration',
  'test:slice7',
].forEach((text) => mustContain(pkg, text, `package script ${text}`));

const engine = createRouteEngine();
try {
  const start = { x: 0, y: 0, z: 200 };
  const end = { x: 1000, y: 0, z: 200 };
  let state = { mode: 'polyline-draw', draft: addPolylineAbsolutePoint(createPolylineDraft(start), end) };
  const committed = [];
  const drawing = createPipeDrawing({
    shellApi: { getRouteEngine: () => engine },
    store: { getState: () => state, patch: changes => { state = { ...state, ...changes }; } },
    pipeSnaps: { busy: () => false, startAt: () => null },
    getGeneration: () => 1,
    isCadActive: () => false,
    trace: (name, payload, ok) => { if (name === 'POLYLINE_COMMIT') committed.push({ payload, ok }); },
  });

  await drawing.finishPolyline();

  const routes = engine.getRoutes();
  assert.equal(routes.length, 1);
  assert.deepEqual(routes[0].nodes.map(({ x, y, z }) => ({ x, y, z })), [start, end]);
  assert.equal(state.mode, 'idle');
  assert.deepEqual(committed, [{ payload: { points: 2, segments: 1 }, ok: true }]);
} finally {
  engine.dispose();
}

console.log('PASS hud-polyline-integration-contract.smoke.mjs');
