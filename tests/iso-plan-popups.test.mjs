import test from 'node:test';
import assert from 'node:assert/strict';

import {
  applyDwfXmlMetadataToScene,
  captureEditorSelectionToIsoScene,
  parseDxfTextToScene,
  splitLayerName,
} from '../js/popups/iso/iso-scene-ingest.js';
import { getProjectedSegments, scoreCamera, snapNearestZeroClash } from '../js/popups/iso/iso-hlr-math.js';
import {
  buildActiveSheetMtoCsv,
  buildActiveSheetSvg,
  buildMultiSheetPdfBytes,
  buildPlanJsonObject,
} from '../js/popups/iso/iso-layout-export.js';
import { createInitialIsoState, mountIsoStudioApp } from '../js/popups/iso/iso-studio-app.js';
import { buildIsoStudioBodyHtml } from '../js/popups/iso/iso-studio-template.js';

import {
  parseUxmlToPlanDocument,
  resolveSectionProps,
  serializePlanDocToFullUxmlV21,
  validateUxmlV21Doc,
} from '../js/popups/plan/uxml-universal-parser.js';
import { computeDynamicPlanMTO, getPlanMeta, makeInitialPlanState } from '../js/popups/plan/plan-mto-engine.js';
import { renderThreeSheetA3Html } from '../js/popups/plan/plan-svg-sheets.js';
import { buildPlanMtoCsv, buildPlanPdfBytes } from '../js/popups/plan/plan-export-writers.js';
import { capturePlanUxmlFromEditor } from '../js/popups/plan-studio-popup.js';

function makeBoxPolyfaceDxf(layer = 'WT01_A_PIPE') {
  const verts = [
    [0, -50, -50], [1000, -50, -50], [1000, 50, -50], [0, 50, -50],
    [0, -50, 50], [1000, -50, 50], [1000, 50, 50], [0, 50, 50],
  ];
  const faces = [
    [1, 2, 3, 4], [5, 6, 7, 8], [1, 2, 6, 5],
    [2, 3, 7, 6], [3, 4, 8, 7], [4, 1, 5, 8],
  ];
  const out = ['0', 'SECTION', '2', 'BLOCKS', '0', 'BLOCK', '2', 'BOX1'];
  for (const [x, y, z] of verts) {
    out.push('0', 'VERTEX', '70', '192', '10', String(x), '20', String(y), '30', String(z));
  }
  for (const f of faces) {
    out.push('0', 'VERTEX', '70', '128', '71', String(f[0]), '72', String(f[1]), '73', String(f[2]), '74', String(f[3]));
  }
  out.push('0', 'ENDBLK', '0', 'ENDSEC', '0', 'SECTION', '2', 'ENTITIES');
  out.push('0', 'INSERT', '2', 'BOX1', '8', layer, '10', '0', '20', '0', '30', '0', '41', '1', '42', '1', '43', '1', '50', '0');
  out.push('0', 'INSERT', '2', 'BOX1', '8', 'WT01_A_REST', '10', '500', '20', '0', '30', '0', '41', '0.2', '42', '2', '43', '2', '50', '0');
  out.push('0', 'ENDSEC', '0', 'EOF');
  return out.join('\n');
}

function makeSubDMeshDxf(layer = 'PIPE_LINE_1_PIPE') {
  const verts = [
    [0, 0, 0], [1200, 0, 0], [1200, 80, 0], [0, 80, 0],
    [0, 0, 80], [1200, 0, 80], [1200, 80, 80], [0, 80, 80],
  ];
  const faces = [
    [0, 1, 2, 3], [4, 5, 6, 7], [0, 1, 5, 4],
    [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7],
  ];
  const out = ['0', 'SECTION', '2', 'ENTITIES', '0', 'MESH', '8', layer, '100', 'AcDbSubDMesh', '92', String(verts.length)];
  for (const [x, y, z] of verts) out.push('10', String(x), '20', String(y), '30', String(z));
  const fl = faces.flatMap(f => [4, ...f]);
  out.push('93', String(fl.length));
  for (const n of fl) out.push('90', String(n));
  out.push('0', 'ENDSEC', '0', 'EOF');
  return out.join('\n');
}

test('ISO ingest: splitLayerName preserves underscores and parses both BLOCK/INSERT and AcDbSubDMesh DXF', () => {
  assert.deepEqual(splitLayerName('PIPE_LINE_1_REST'), { layer: 'PIPE_LINE_1_REST', line: 'PIPE_LINE_1', comp: 'REST' });

  const scene = parseDxfTextToScene(makeBoxPolyfaceDxf('WT01_A_PIPE'), 'box.dxf');
  assert.equal(scene.instances.length, 2);
  assert.equal(scene.instances[0].line, 'WT01_A');
  assert.equal(scene.instances[0].comp, 'PIPE');
  assert.equal(scene.instances[1].comp, 'REST');

  const xml = `<Objects><Object><Property category="Identity" name="Pipeline" value="WT01-A"/><Property category="Identity" name="ComponentId" value="P-101"/><Property category="Identity" name="Type" value="PIPE"/><Property category="Identity" name="NominalBore" value="200"/></Object></Objects>`;
  const matched = applyDwfXmlMetadataToScene(scene, xml);
  assert.ok(matched >= 1);
  assert.equal(scene.instances[0].meta.ComponentId, 'P-101');
  assert.equal(scene.instances[0].meta.NominalBore, '200');

  const meshScene = parseDxfTextToScene(makeSubDMeshDxf(), 'native.dxf');
  assert.equal(meshScene.instances.length, 1);
  assert.equal(meshScene.instances[0].line, 'PIPE_LINE_1');
  assert.equal(meshScene.instances[0].comp, 'PIPE');
  assert.ok(meshScene.instances[0].pipe.lengthMm > 1000);
});

test('ISO 2.5D selection capture, camera scoring, HLR, SVG, CSV, and PDF 1.4 export', () => {
  const geo = {
    positions: new Float32Array([
      0, -0.05, -0.05, 1, -0.05, -0.05, 1, 0.05, -0.05, 0, 0.05, -0.05,
      0, -0.05, 0.05, 1, -0.05, 0.05, 1, 0.05, 0.05, 0, 0.05, 0.05,
    ]),
    indices: new Uint16Array([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7]),
  };
  const idMat = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  const offMat = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 2, 0, 0, 1];
  const snapshot = {
    geometries: [geo],
    entities: [
      { id: 'c1', ownerId: 'c1', type: 'PIPE', parts: [{ geometry: 0, matrix: idMat }] },
      { id: 'c2', ownerId: 'c2', type: 'STEEL-MEMBER', parts: [{ geometry: 0, matrix: offMat }] },
    ],
  };
  const components = [
    { id: 'c1', type: 'PIPE', attributes: { 'PIPELINE-REFERENCE': 'L-100', SIZE: '150' }, geometry: { ep1: { x: 0, y: 0, z: 0 }, ep2: { x: 1000, y: 0, z: 0 }, odMm: 168.3 } },
    { id: 'c2', type: 'STEEL-MEMBER', attributes: { 'PIPELINE-REFERENCE': 'ST-01', 'STEEL-SECTION': 'TRAY 300x50x1.5' }, geometry: { ep1: { x: 2000, y: 0, z: 0 }, ep2: { x: 3000, y: 0, z: 0 } } },
  ];

  const fullScene = captureEditorSelectionToIsoScene({ components, snapshot, selectionIds: [], title: 'Full' });
  assert.equal(fullScene.instances.length, 2);
  assert.equal(fullScene.instances[1].comp, 'CABLE-TRAY');

  const selScene = captureEditorSelectionToIsoScene({ components, snapshot, selectionIds: ['c1'], title: 'Sel' });
  assert.equal(selScene.instances.length, 1);
  assert.equal(selScene.instances[0].line, 'L-100');

  const state = createInitialIsoState();
  state.sheets = [{ id: 's1', title: 'S1', subtitle: 'L-100', focusLine: 'L-100', includeIds: null, overrides: {}, panX: 0, panY: 0, zoomMul: 1, labelOffsets: {}, continuations: [] }];
  state.lineVisible = { 'L-100': true, 'ST-01': true };
  state.compVisible = { PIPE: true, 'CABLE-TRAY': true };
  state.compColors = { PIPE: '#2e7dc7', 'CABLE-TRAY': '#8c5215' };

  const hlrCache = new Map();
  const snap = snapNearestZeroClash(fullScene, -135, 35.264, 'Y', null);
  assert.ok(typeof snap.ang === 'number' && typeof snap.hardCount === 'number');
  assert.ok(scoreCamera(fullScene, -135, 35.264, 'Y').score >= 0);
  const proj = getProjectedSegments(fullScene, hlrCache, -135, 35.264, 'Y', true, 3.0);
  assert.ok(proj.segs.length > 0);

  const svg = buildActiveSheetSvg(fullScene, hlrCache, state);
  assert.ok(svg.startsWith('<?xml') && svg.includes('<svg') && svg.includes('BILL OF MATERIALS'));
  const csv = buildActiveSheetMtoCsv(fullScene, state);
  assert.ok(csv.includes('BILL OF MATERIALS') && csv.includes('TOTAL WEIGHT (kg)'));
  const pdfText = new TextDecoder().decode(buildMultiSheetPdfBytes(fullScene, hlrCache, state));
  assert.ok(pdfText.startsWith('%PDF-1.4') && pdfText.includes('/Count 1') && pdfText.trim().endsWith('%%EOF'));
  const plan = buildPlanJsonObject(fullScene, state);
  assert.equal(plan.schemaVersion, 'iso3d-plan-v7');
  assert.ok(buildIsoStudioBodyHtml().includes('btnSyncSel'));
  assert.equal(typeof mountIsoStudioApp, 'function');
});

function buildSample4UxmlV1() {
  const mkPt = (id, compId, role, x, y, z) => ({ id, componentId: compId, role, point: { x, y, z } });
  const anchors = [];
  const comps = [];
  const colPts = [[0, 0], [6000, 0], [0, 4000], [6000, 4000]];
  colPts.forEach(([x, y], i) => {
    const id = `COL-${i + 1}`, a1 = `${id}:A1`, a2 = `${id}:A2`;
    anchors.push(mkPt(a1, id, 'EP1', x, y, 0), mkPt(a2, id, 'EP2', x, y, 4500));
    comps.push({ id, type: 'STEEL-MEMBER', name: id, pipelineRef: 'RACK', anchorIds: [a1, a2], rawAttributes: { 'STEEL-SECTION': 'UC 203x203x46', MATERIAL: 'S355' } });
  });
  const beamDefs = [
    ['BM-X1-B', [0, 0, 2500], [6000, 0, 2500]],
    ['BM-X2-B', [0, 4000, 2500], [6000, 4000, 2500]],
    ['BM-Y1-B', [6000, 0, 2500], [6000, 4000, 2500]],
    ['BM-X1-T', [0, 0, 4500], [6000, 0, 4500]],
    ['BM-X2-T', [0, 4000, 4500], [6000, 4000, 4500]],
    ['BM-Y1-T', [0, 0, 4500], [0, 4000, 4500]],
    ['BM-Y2-T', [6000, 0, 4500], [6000, 4000, 4500]],
    ['BM-SEC-T', [0, 2000, 4500], [6000, 2000, 4500]], // frames into BM-Y1-T / BM-Y2-T
  ];
  for (const [id, p1, p2] of beamDefs) {
    const a1 = `${id}:A1`, a2 = `${id}:A2`;
    anchors.push(mkPt(a1, id, 'EP1', ...p1), mkPt(a2, id, 'EP2', ...p2));
    comps.push({ id, type: 'STEEL-MEMBER', name: id, pipelineRef: 'RACK', anchorIds: [a1, a2], rawAttributes: { 'STEEL-SECTION': 'UB 254x146x31', MATERIAL: 'S355' } });
  }
  const aT1 = 'CT1:A1', aT2 = 'CT1:A2';
  anchors.push(mkPt(aT1, 'CT1', 'EP1', 0, 1000, 4640), mkPt(aT2, 'CT1', 'EP2', 6000, 1000, 4640));
  comps.push({ id: 'CT1', type: 'STEEL-MEMBER', name: 'CT1', pipelineRef: 'TRAY', anchorIds: [aT1, aT2], rawAttributes: { 'STEEL-SECTION': 'TRAY 300x50x1.5', 'STEEL-CATALOGUE': 'generic-tray/1' } });
  const enc = o => JSON.stringify(o).replace(/'/g, '&apos;');
  return [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<UXML schemaVersion="uxml-topology-v1">',
    `  <Header data='${enc({ projectId: 'PLANT-SAMPLE-4' })}'/>`,
    `  <Components>\n${comps.map(c => `    <Item data='${enc(c)}'/>`).join('\n')}\n  </Components>`,
    `  <Anchors>\n${anchors.map(a => `    <Item data='${enc(a)}'/>`).join('\n')}\n  </Anchors>`,
    '</UXML>',
  ].join('\n');
}

test('Plan Studio: Sample 4 MTO parity, UXML v1 upgrade, full v2.1 round-trip, validation rules, and PDF 1.4 output', () => {
  const state = makeInitialPlanState();
  const baseMto = computeDynamicPlanMTO(state, null);
  assert.equal(baseMto.rows.length, 16);
  assert.ok(Math.abs(baseMto.mGross - 2011.514) < 0.002, `Expected ~2011.514 kg, got ${baseMto.mGross}`);

  const docV1 = parseUxmlToPlanDocument(buildSample4UxmlV1(), 'sample4_v1.uxml');
  assert.equal(docV1.detectedMajor, 'v1');
  assert.equal(docV1.columns.length, 4);
  assert.equal(docV1.beams.length, 8);
  assert.equal(docV1.trays.length, 1);
  assert.ok(docV1.Connections.some(c => c.detailRef === 'D3' && c.resolvedGeometry?.cope));
  assert.equal(docV1.validation.ok, true, docV1.validation.errors.join('; '));

  const upState = makeInitialPlanState();
  upState.sample = 'uploaded';
  const meta = getPlanMeta(upState, docV1);
  const mto = computeDynamicPlanMTO(upState, docV1);
  assert.ok(mto.mGross > 1000 && mto.rows.length === 16);

  const v21Xml = serializePlanDocToFullUxmlV21(upState, docV1, meta, mto);
  for (const tag of ['Header', 'Units', 'Adapter', 'GridSystem', 'SectionCatalog', 'Pipelines', 'Components', 'Anchors', 'ConnectionTemplates', 'Connections', 'Supports', 'DrawingContract', 'HoldLedger', 'MtoSnapshot']) {
    assert.ok(v21Xml.includes(`<${tag}`), `Missing v2.1 section <${tag}>`);
  }
  const docV21 = parseUxmlToPlanDocument(v21Xml, 'roundtrip_v2.1.uxml');
  assert.equal(docV21.detectedMajor, 'v2.1');
  assert.equal(docV21.validation.ok, true, docV21.validation.errors.join('; '));

  const secWarn = [];
  assert.equal(resolveSectionProps('UB 150', secWarn).D_mm, 150);
  assert.ok(secWarn.length >= 1);

  const badDoc = structuredClone(docV21);
  badDoc.Connections.push({
    id: 'bad-conn', templateId: 'TPL-FIN-MAJOR-3M20', detailRef: 'D2A',
    supportingComponentId: 'COL-1', supportedComponentId: 'BM-Y1-T',
    entryFace: 'COLUMN_FLANGE_MAJOR', overrides: { bolts: 4 },
    designForces: { basis: 'GENERAL_NOTE_DEFAULT', showOnGaPlan: true },
  });
  const badRes = validateUxmlV21Doc(badDoc);
  assert.equal(badRes.ok, false);
  assert.ok(badRes.errors.length >= 2);

  const a3Html = renderThreeSheetA3Html(upState, meta, mto);
  assert.ok(a3Html.includes('SHT-01') && a3Html.includes('SHT-02') && a3Html.includes('SHT-03'));
  const csv = buildPlanMtoCsv(mto);
  assert.equal(csv.trim().split('\n').length, 17);
  const pdf = new TextDecoder().decode(buildPlanPdfBytes(upState, meta, mto, docV1));
  assert.ok(pdf.startsWith('%PDF-1.4') && pdf.includes('/Count 3') && pdf.trim().endsWith('%%EOF'));
});

test('Plan popup bridge: captures selected routes cleanly vs full snapshot', async () => {
  const emptyRes = await capturePlanUxmlFromEditor({
    getExportSnapshot: () => ({ sourceGraph: null, sourceComponents: [], model: { routes: [], components: [] } }),
    getSelectionIds: () => [],
    projectName: () => 'Blank.eng25d',
  }, true, { allowEmptyNull: true });
  assert.equal(emptyRes.xml, null);

  const snapshot = {
    sourceGraph: null,
    sourceComponents: [],
    model: {
      routes: [
        {
          id: 'R1', spec: { pipeline: 'L-SEL', bore: 150 },
          nodes: [{ id: 'n1', x: 0, y: 0, z: 0 }, { id: 'n2', x: 2000, y: 0, z: 0 }],
          segments: [{ id: 's1', from: 'n1', to: 'n2', kind: 'PIPE', bore: 150 }],
          engineering: [],
        },
        {
          id: 'R2', spec: { pipeline: 'L-OTHER', bore: 100 },
          nodes: [{ id: 'n3', x: 0, y: 3000, z: 0 }, { id: 'n4', x: 2000, y: 3000, z: 0 }],
          segments: [{ id: 's2', from: 'n3', to: 'n4', kind: 'PIPE', bore: 100 }],
          engineering: [],
        },
      ],
      components: [],
      connections: [],
      guides: [],
    },
  };
  const selOut = await capturePlanUxmlFromEditor({
    getExportSnapshot: () => snapshot,
    getSelectionIds: () => ['route:R1:s1'],
    projectName: () => 'TwoLines.eng25d',
  }, true);
  assert.ok(selOut.xml.includes('L-SEL'));
  assert.equal(selOut.xml.includes('L-OTHER'), false);
  assert.equal(selOut.name, 'TwoLines_sel_1.uxml');

  const fullOut = await capturePlanUxmlFromEditor({
    getExportSnapshot: () => snapshot,
    getSelectionIds: () => ['route:R1:s1'],
    projectName: () => 'TwoLines.eng25d',
  }, false);
  assert.ok(fullOut.xml.includes('L-SEL') && fullOut.xml.includes('L-OTHER'));
});
