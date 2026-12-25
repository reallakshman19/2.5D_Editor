import test from 'node:test';
import assert from 'node:assert/strict';

import {
  applyDwfXmlMetadataToScene,
  captureEditorSelectionToIsoScene,
  parseDxfTextToScene,
  splitLayerName,
} from '../js/popups/iso/iso-scene-ingest.js';
import { extractDwfArchive, parseW3dToScene } from '../js/popups/iso/iso-dwf-reader.js';
import { DEFAULT_PAGE_STYLE, getProjectedSegments, scoreCamera, snapNearestZeroClash } from '../js/popups/iso/iso-hlr-math.js';
import { buildMtoRows } from '../js/popups/iso/iso-annotations.js';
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
import { getDetailCards, renderBentSvg, renderThreeSheetA3Html } from '../js/popups/plan/plan-svg-sheets.js';
import {
  buildStandardUxmlZ,
  buildUxmlZip,
  checkJsonKeys,
  gunzipUxml,
  gzipUxml,
  isUxmlContainerFilename,
  openUxmlZip,
  readUxmlContainer,
} from '../js/popups/shared/uxml-transport.js';
import { uxmlBlobToCeg, uxmlToCeg } from '../formats/uxml/ceg-uxml-bridge.js';
import { hydrateEditableUxml } from '../formats/uxml/editable-uxml-import.js';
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
  for (const [x, y, z] of verts) out.push('0', 'VERTEX', '70', '192', '10', String(x), '20', String(y), '30', String(z));
  for (const f of faces) out.push('0', 'VERTEX', '70', '128', '71', String(f[0]), '72', String(f[1]), '73', String(f[2]), '74', String(f[3]));
  out.push('0', 'ENDBLK', '0', 'ENDSEC', '0', 'SECTION', '2', 'ENTITIES');
  out.push('0', 'INSERT', '2', 'BOX1', '8', layer, '10', '0', '20', '0', '30', '0', '41', '1', '42', '1', '43', '1', '50', '0');
  out.push('0', 'INSERT', '2', 'BOX1', '8', 'WT01_A_REST', '10', '500', '20', '0', '30', '0', '41', '0.2', '42', '2', '43', '2', '50', '45');
  out.push('0', 'ENDSEC', '0', 'EOF');
  return out.join('\n');
}

function makeSubDMeshDxf(layer = 'PIPE_LINE_1_PIPE') {
  const verts = [
    [0, 0, 0], [1200, 0, 0], [1200, 80, 0], [0, 80, 0],
    [0, 0, 80], [1200, 0, 80], [1200, 80, 80], [0, 80, 80],
  ];
  const faces = [[0, 1, 2, 3], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]];
  const out = ['0', 'SECTION', '2', 'ENTITIES', '0', 'MESH', '8', layer, '100', 'AcDbSubDMesh', '92', String(verts.length)];
  for (const [x, y, z] of verts) out.push('10', String(x), '20', String(y), '30', String(z));
  const fl = faces.flatMap(f => [4, ...f]);
  out.push('93', String(fl.length));
  for (const n of fl) out.push('90', String(n));
  out.push('0', 'ENDSEC', '0', 'EOF');
  return out.join('\n');
}

test('ISO ingest: inverse-transpose normals on skewed INSERT, loose LINE entities, strict DWF metadata match', () => {
  assert.deepEqual(splitLayerName('PIPE_LINE_1_REST'), { layer: 'PIPE_LINE_1_REST', line: 'PIPE_LINE_1', comp: 'REST' });
  assert.ok(DEFAULT_PAGE_STYLE.dimFontSizeMm <= 3.5 && DEFAULT_PAGE_STYLE.suppFontSizeMm <= 3.5 && DEFAULT_PAGE_STYLE.supportScale === 1.0);

  const scene = parseDxfTextToScene(makeBoxPolyfaceDxf('WT01_A_PIPE'), 'box.dxf');
  assert.equal(scene.instances.length, 2);
  // Check transformed face normal of skewed INSERT (scale 0.2,2,2 rotated 45 deg) is orthogonal to triangle edges
  const rest = scene.instances[1];
  for (let fi = 0; fi < rest.tris.length / 3; fi++) {
    const ia = rest.tris[fi * 3] * 3, ib = rest.tris[fi * 3 + 1] * 3, ic = rest.tris[fi * 3 + 2] * 3;
    const e1 = [rest.vw[ib] - rest.vw[ia], rest.vw[ib + 1] - rest.vw[ia + 1], rest.vw[ib + 2] - rest.vw[ia + 2]];
    const n = [rest.fnw[fi * 3], rest.fnw[fi * 3 + 1], rest.fnw[fi * 3 + 2]];
    const dot = Math.abs(e1[0] * n[0] + e1[1] * n[1] + e1[2] * n[2]) / (Math.hypot(...e1) || 1);
    assert.ok(dot < 1e-4, `Transformed normal must be orthogonal to transformed face (dot=${dot})`);
  }

  // Strict DWF XML match: unrelated ComponentId returns 0 (no ordinal array corruption)
  const unrelatedXml = `<Objects><Object><Property category="Identity" name="ComponentId" value="NO-MATCH"/><Property category="Identity" name="Type" value="VALVE"/></Object></Objects>`;
  assert.equal(applyDwfXmlMetadataToScene(scene, unrelatedXml), 0);
  // Exact match by ComponentId / Name works
  rest.meta.ComponentId = 'S-01';
  const exactXml = `<Objects><Object><Property category="Identity" name="ComponentId" value="S-01"/><Property category="Identity" name="Type" value="SUPPORT"/><Property category="Identity" name="RESTRAINT_FAMILY" value="LINE_STOP"/></Object></Objects>`;
  assert.equal(applyDwfXmlMetadataToScene(scene, exactXml), 1);
  assert.equal(rest.meta.SupportKind, 'LINESTOP');

  // DXF loose LINE entities produce geometry
  const lineDxf = ['0', 'SECTION', '2', 'ENTITIES', '0', 'LINE', '8', 'L-LINE_PIPE', '10', '0', '20', '0', '30', '0', '11', '1500', '21', '0', '31', '0', '0', 'ENDSEC', '0', 'EOF'].join('\n');
  const lineScene = parseDxfTextToScene(lineDxf, 'lines.dxf');
  assert.equal(lineScene.instances.length, 1);
  assert.equal(lineScene.instances[0].pipe.lengthMm, 1500);

  const meshScene = parseDxfTextToScene(makeSubDMeshDxf(), 'native.dxf');
  assert.equal(meshScene.instances.length, 1);
  assert.ok(meshScene.instances[0].pipe.lengthMm > 1000);
});

test('ISO MTO derives real descriptions without fabrication, renders LEGEND box, HLR, SVG, CSV, and PDF 1.4', () => {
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
      { id: 'c2', ownerId: 'c2', type: 'VALVE', parts: [{ geometry: 0, matrix: offMat }] },
    ],
  };
  const components = [
    { id: 'c1', type: 'PIPE', attributes: { 'PIPELINE-REFERENCE': 'L-100', SIZE: '150' }, geometry: { ep1: { x: 0, y: 0, z: 0 }, ep2: { x: 1000, y: 0, z: 0 }, odMm: 168.3 } },
    { id: 'c2', type: 'VALVE', attributes: { 'PIPELINE-REFERENCE': 'L-100', RATING: '300', Subtype: 'BALL VALVE', 'END-TYPE': 'RF' }, geometry: { ep1: { x: 2000, y: 0, z: 0 }, ep2: { x: 2400, y: 0, z: 0 } } },
  ];
  const scene = captureEditorSelectionToIsoScene({ components, snapshot, selectionIds: [], title: 'Full' });
  scene.instances[1].meta.Subtype = 'BALL VALVE';
  scene.instances[1].meta['END-TYPE'] = 'RF';
  const mto = buildMtoRows(scene, null, DEFAULT_PAGE_STYLE, { 'L-100': true });
  const valveRow = mto.find(r => r.desc.includes('BALL VALVE'));
  assert.ok(valveRow && valveRow.desc.includes('#300') && !valveRow.desc.includes('GATE VALVE FLGD #150'));

  const state = createInitialIsoState();
  state.sheets = [{ id: 's1', title: 'S1 <A&B>', subtitle: 'L-100', focusLine: 'L-100', includeIds: null, overrides: {}, panX: 0, panY: 0, zoomMul: 1, labelOffsets: {}, continuations: [] }];
  state.lineVisible = { 'L-100': true };
  state.compVisible = { PIPE: true, VALVE: true };
  state.compColors = { PIPE: '#2e7dc7', VALVE: '#d13030' };

  const hlrCache = new Map();
  assert.ok(snapNearestZeroClash(scene, -135, 35.264, 'Y', null).ang !== undefined);
  assert.ok(getProjectedSegments(scene, hlrCache, -135, 35.264, 'Y', true, 1.0).segs.length > 0);
  const svg = buildActiveSheetSvg(scene, hlrCache, state);
  assert.ok(svg.includes('<svg') && svg.includes('LEGEND') && svg.includes('&lt;A&amp;B&gt;'));
  const csv = buildActiveSheetMtoCsv(scene, state);
  assert.ok(csv.includes('BALL VALVE') && csv.includes('TOTAL WEIGHT (kg)'));
  const pdf = new TextDecoder().decode(buildMultiSheetPdfBytes(scene, hlrCache, state));
  assert.ok(pdf.startsWith('%PDF-1.4') && pdf.trim().endsWith('%%EOF'));
  assert.equal(buildPlanJsonObject(scene, state).schemaVersion, 'iso3d-plan-v7');
  assert.ok(buildIsoStudioBodyHtml().includes('btnCloseStudio') && typeof mountIsoStudioApp === 'function');
});

function buildTwoBayUxmlV1({ tray = false } = {}) {
  const mkPt = (id, compId, role, x, y, z) => ({ id, componentId: compId, role, point: { x, y, z } });
  const anchors = [], comps = [];
  // 2 bays (X=0, 5000, 10000), Y=0, 4000 -> 6 columns
  [[0, 0], [5000, 0], [10000, 0], [0, 4000], [5000, 4000], [10000, 4000]].forEach(([x, y], i) => {
    const id = `COL-${i + 1}`, a1 = `${id}:A1`, a2 = `${id}:A2`;
    anchors.push(mkPt(a1, id, 'EP1', x, y, 0), mkPt(a2, id, 'EP2', x, y, 4500));
    comps.push({ id, type: 'STEEL-MEMBER', name: id, pipelineRef: 'RACK>BAY', anchorIds: [a1, a2], rawAttributes: { 'STEEL-SECTION': 'UC 203x203x46', MATERIAL: 'S355' } });
  });
  const beams = [
    ['BM-X1', [0, 0, 4500], [5000, 0, 4500]],
    ['BM-X2', [5000, 0, 4500], [10000, 0, 4500]],
    ['BM-Y1', [0, 0, 4500], [0, 4000, 4500]],
    ['BM-Y2', [5000, 0, 4500], [5000, 4000, 4500]],
    ['BM-Y3', [10000, 0, 4500], [10000, 4000, 4500]],
    // Secondary beam framing accurately between BM-Y2 and BM-Y3 (NOT BM-Y1!)
    ['BM-SEC-B2', [5000, 2000, 4500], [10000, 2000, 4500]],
    // Floating cantilever not touching any beam (must NOT assign host beams[0])
    ['BM-CANT', [12000, 1000, 4500], [14000, 1000, 4500]],
  ];
  for (const [id, p1, p2] of beams) {
    const a1 = `${id}:A1`, a2 = `${id}:A2`;
    anchors.push(mkPt(a1, id, 'EP1', ...p1), mkPt(a2, id, 'EP2', ...p2));
    comps.push({ id, type: 'STEEL-MEMBER', name: id, pipelineRef: 'RACK', anchorIds: [a1, a2], rawAttributes: { 'STEEL-SECTION': 'UB 254x146x31', MATERIAL: 'S355' } });
  }
  if (tray) {
    anchors.push(mkPt('CT-1:A1', 'CT-1', 'EP1', 0, 1000, 4640), mkPt('CT-1:A2', 'CT-1', 'EP2', 10000, 1000, 4640));
    comps.push({ id: 'CT-1', type: 'CABLE-TRAY', name: 'CT-1', anchorIds: ['CT-1:A1', 'CT-1:A2'], rawAttributes: { 'STEEL-SECTION': 'TRAY 300x50x1.5' } });
  }
  const enc = o => JSON.stringify(o).replace(/'/g, '&apos;');
  return [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<UXML schemaVersion="uxml-topology-v1">',
    `  <Header data='${enc({ projectId: 'TWO<BAY>RACK' })}'/>`,
    `  <Components>\n${comps.map(c => `    <Item data='${enc(c)}'/>`).join('\n')}\n  </Components>`,
    `  <Anchors>\n${anchors.map(a => `    <Item data='${enc(a)}'/>`).join('\n')}\n  </Anchors>`,
    '</UXML>',
  ].join('\n');
}

test('Plan Studio: XML `>` handling, segment-host accuracy, H2/H5/H6 sync across MTO/SVG/PDF/UXML', () => {
  const st0 = makeInitialPlanState();
  assert.ok(Math.abs(computeDynamicPlanMTO(st0, null).mGross - 2011.514) < 0.002);

  // Attributes contain literal '>' inside JSON ("TWO<BAY>RACK" & "RACK>BAY")
  const docV1 = parseUxmlToPlanDocument(buildTwoBayUxmlV1(), 'twobay.uxml');
  assert.equal(docV1.columns.length, 6);
  const secHosts = docV1.Connections.filter(c => c.supportedComponentId === 'BM-SEC-B2').map(c => c.supportingComponentId);
  assert.deepEqual(secHosts.sort(), ['BM-Y2', 'BM-Y3']);
  assert.equal(docV1.Connections.some(c => c.supportedComponentId === 'BM-CANT'), false);

  // Wire H2, H5, H6 into MTO + SHT-02 bolt grids + exported UXML v2.1
  const st = makeInitialPlanState(); st.sample = 'uploaded';
  const baseMto = computeDynamicPlanMTO(st, docV1);

  st.decisions.H2.value = 'UNISTRUT_41MM_RAISE_TRAY';
  // Three Y beams carry the tray, so three supports are allowed for; a model without a tray gets none.
  const docTray = parseUxmlToPlanDocument(buildTwoBayUxmlV1({ tray: true }), 'tray.uxml');
  assert.equal(docTray.Connections.filter(c => c.detailRef === 'D4').length, 3);
  assert.ok(Math.abs(computeDynamicPlanMTO(st, docTray).rolledMass - baseMto.rolledMass - 3 * 0.8 * 2.4) < 1e-6);
  assert.equal(computeDynamicPlanMTO(st, docV1).rolledMass, baseMto.rolledMass);

  st.decisions.H6.value = 'MOMENT_FRAME_X_AND_Y';
  const momMeta = getPlanMeta(st, docV1);
  const momMto = computeDynamicPlanMTO(st, docV1);
  assert.ok(momMto.totalBolts > baseMto.totalBolts && momMto.mGross > baseMto.mGross);
  const cards = getDetailCards(st, momMeta, momMto, docV1);
  assert.equal(cards[0].rows * cards[0].cols, 8);
  assert.equal(cards[1].rows * cards[1].cols, 6);

  // Rotate columns 90 deg (H5) and export UXML v2.1: exported UXML must reflect H5 & H6 cleanly!
  st.decisions.H5.value = 'WEB_PARALLEL_TO_Y_GRID_12';
  const rotXml = serializePlanDocToFullUxmlV21(st, docV1, momMeta, momMto);
  assert.ok(rotXml.includes('TPL-MOMENT-ENDPLATE-6M20') && rotXml.includes('TPL-BP-STIFF-8M24'));
  const docRot = parseUxmlToPlanDocument(rotXml, 'rot.uxml');
  assert.equal(docRot.validation.ok, true, docRot.validation.errors.join('; '));

  // Verify H6 = INTENT_ONLY_FABRICATOR zeroes shop plates/bolts
  st.decisions.H6.value = 'INTENT_ONLY_FABRICATOR';
  const intentMto = computeDynamicPlanMTO(st, docV1);
  assert.equal(intentMto.mPl, 0);
  assert.equal(intentMto.totalBolts, 0);

  // Data-driven SVG & PDF contain all uploaded columns (COL-5 / COL-6) and escape '<' '>'
  const a3Html = renderThreeSheetA3Html(st, momMeta, momMto, docV1);
  assert.ok(a3Html.includes('COL-6') && a3Html.includes('TWO&lt;BAY&gt;RACK'));
  assert.equal(a3Html.includes('SYNC CAD PROOF'), false);
  const bentSvg = renderBentSvg(st, momMeta, docV1);
  assert.ok(bentSvg.includes('MODEL CROSS-SECTION'));
  assert.equal(buildPlanMtoCsv(momMto).trim().split('\n').length, momMto.rows.length + 1);
  assert.equal(buildPlanMtoCsv(computeDynamicPlanMTO(st0, null)).trim().split('\n').length, 17);
  const pdf = new TextDecoder().decode(buildPlanPdfBytes(st, momMeta, momMto, docV1));
  assert.ok(pdf.startsWith('%PDF-1.4') && pdf.includes('/Count 3') && pdf.trim().endsWith('%%EOF'));

  const secWarn = [];
  // Not a catalogue size: nothing about it is known, so nothing is made up.
  assert.equal(resolveSectionProps('UB 150', secWarn).D_mm, null);
  assert.equal(secWarn.length, 1);
  assert.equal(validateUxmlV21Doc(docRot).ok, true);
});

test('Plan popup bridge: captures selected routes cleanly vs full snapshot', async () => {
  const emptyRes = await capturePlanUxmlFromEditor({
    getExportSnapshot: () => ({ sourceGraph: null, sourceComponents: [], model: { routes: [], components: [] } }),
    getSelectionIds: () => [],
    projectName: () => 'Blank.solidplan',
  }, true, { allowEmptyNull: true });
  assert.equal(emptyRes.xml, null);

  const snapshot = {
    sourceGraph: null, sourceComponents: [],
    model: {
      routes: [
        { id: 'R1', spec: { pipeline: 'L-SEL', bore: 150 }, nodes: [{ id: 'n1', x: 0, y: 0, z: 0 }, { id: 'n2', x: 2000, y: 0, z: 0 }], segments: [{ id: 's1', from: 'n1', to: 'n2', kind: 'PIPE', bore: 150 }], engineering: [] },
        { id: 'R2', spec: { pipeline: 'L-OTHER', bore: 100 }, nodes: [{ id: 'n3', x: 0, y: 3000, z: 0 }, { id: 'n4', x: 2000, y: 3000, z: 0 }], segments: [{ id: 's2', from: 'n3', to: 'n4', kind: 'PIPE', bore: 100 }], engineering: [] },
      ],
      components: [], connections: [], guides: [],
    },
  };
  const selOut = await capturePlanUxmlFromEditor({ getExportSnapshot: () => snapshot, getSelectionIds: () => ['route:R1:s1'], projectName: () => 'TwoLines.solidplan' }, true);
  assert.ok(selOut.xml.includes('L-SEL') && !selOut.xml.includes('L-OTHER'));
});

function buildStoredZip(files) {
  const enc = new TextEncoder(), locals = [], centrals = [];
  let off = 0;
  for (const [name, data] of files) {
    const nb = enc.encode(name), db = data instanceof Uint8Array ? data : enc.encode(data);
    const lfh = new Uint8Array(30 + nb.length), ldv = new DataView(lfh.buffer);
    ldv.setUint32(0, 0x04034b50, true); ldv.setUint16(4, 20, true); ldv.setUint32(18, db.length, true); ldv.setUint32(22, db.length, true); ldv.setUint16(26, nb.length, true);
    lfh.set(nb, 30); locals.push(lfh, db);
    const cd = new Uint8Array(46 + nb.length), cdv = new DataView(cd.buffer);
    cdv.setUint32(0, 0x02014b50, true); cdv.setUint16(4, 20, true); cdv.setUint16(6, 20, true);
    cdv.setUint32(20, db.length, true); cdv.setUint32(24, db.length, true); cdv.setUint16(28, nb.length, true); cdv.setUint32(42, off, true);
    cd.set(nb, 46); centrals.push(cd); off += lfh.length + db.length;
  }
  const cdOff = off, cdSize = centrals.reduce((s, a) => s + a.length, 0), eocd = new Uint8Array(22), edv = new DataView(eocd.buffer);
  edv.setUint32(0, 0x06054b50, true); edv.setUint16(8, files.length, true); edv.setUint16(10, files.length, true); edv.setUint32(12, cdSize, true); edv.setUint32(16, cdOff, true);
  const out = new Uint8Array(cdOff + cdSize + 22); let p = 0; for (const c of [...locals, ...centrals, eocd]) { out.set(c, p); p += c.length; }
  return out;
}

function buildMinimalW3dBytes() {
  const bytes = [], push = b => bytes.push(b), ascii = s => { for (let i = 0; i < s.length; i++) push(s.charCodeAt(i)); };
  const i32 = v => { const a = new ArrayBuffer(4); new DataView(a).setInt32(0, v, true); bytes.push(...new Uint8Array(a)); };
  const f32 = v => { const a = new ArrayBuffer(4); new DataView(a).setFloat32(0, v, true); bytes.push(...new Uint8Array(a)); };
  const seg = (name, fn) => { push(0x28); push(name.length); ascii(name); fn(); push(0x29); };
  ascii(';; HSF V10.00 \n');
  seg('?Include Library/P1', () => {
    push(0x53); push(0x10); push(0x00); i32(8);
    for (const [x, y, z] of [[0, -40, -40], [900, -40, -40], [900, 40, -40], [0, 40, -40], [0, -40, 40], [900, -40, 40], [900, 40, 40], [0, 40, 40]]) { f32(x); f32(y); f32(z); }
    const fl = [3, 0, 1, 2, 3, 0, 2, 3, 3, 4, 5, 6, 3, 4, 6, 7, 3, 0, 1, 5, 3, 0, 5, 4, 3, 1, 2, 6, 3, 1, 6, 5, 3, 2, 3, 7, 3, 2, 7, 6, 3, 3, 0, 4, 3, 3, 4, 7];
    push(1); i32(1 + fl.length); push(8); for (const idx of fl) push(idx);
  });
  seg('Model', () => { push(0x71); seg('LINE_A', () => { push(0x71); seg('P-10', () => { push(0x71); push(0x7e); push(1); push(46); push(125); push(199); push(0x25); for (const v of [1, 0, 0, 0, 1, 0, 0, 0, 1, 100, 500, 0]) f32(v); push(0x3c); const t = '?Include Library/P1'; push(t.length); ascii(t); }); }); });
  push(0x00);
  return new Uint8Array(bytes);
}

test('ISO DWF archive extraction and standalone W3D + XML 3D geometry loading', async () => {
  const xml = `<eModel:SpaceObjectDefinition xmlns:eModel="DWF-eModel:1.0" xmlns:eCommon="DWF-eCommon:1.0"><eModel:Objects><eModel:Object id="obj_2"><eCommon:Property category="Identity" name="ComponentId" value="P-10"/><eCommon:Property category="Identity" name="Pipeline" value="LINE-W3D"/><eCommon:Property category="Identity" name="Type" value="PIPE"/><eCommon:Property category="Identity" name="NominalBore" value="100"/></eModel:Object></eModel:Objects></eModel:SpaceObjectDefinition>`;
  const dwfBytes = buildStoredZip([['manifest.xml', '<manifest/>'], ['com.autodesk.dwf.eModel_test/model.xml', xml], ['com.autodesk.dwf.eModel_test/model.w3d', buildMinimalW3dBytes()]]);
  const extracted = await extractDwfArchive(dwfBytes);
  assert.ok(extracted.xmlText.includes('LINE-W3D') && extracted.w3dBytes.length > 50);
  const scene = parseW3dToScene(extracted.w3dBytes, extracted.xmlText, 'test_3d.dwf');
  assert.equal(scene.instances.length, 1);
  assert.equal(scene.instances[0].line, 'LINE-W3D');
  assert.ok(scene.instances[0].bmin[0] >= 99 && scene.instances[0].bmax[0] <= 1001);
});

test('UXML.GZ and UXMLZ containers round-trip cleanly and reject tampering', async () => {
  const xml = `<?xml version="1.0" encoding="utf-8"?>\n<UXML schemaVersion="uxml-topology-v1"><Header data='{"modelId":"CONT-1"}'/><Components/><Anchors/></UXML>`;
  assert.equal(isUxmlContainerFilename('a.uxmlgz'), true);
  assert.equal(isUxmlContainerFilename('a.uxml.gz'), true);
  assert.equal(isUxmlContainerFilename('a.uxmlz'), true);
  assert.equal(isUxmlContainerFilename('a.dxf'), false);

  // .uxmlgz round-trip via Blob
  const gzBytes = await gzipUxml(xml);
  assert.equal(gzBytes[0], 0x1f);
  assert.equal(gzBytes[1], 0x8b);
  assert.equal(gzBytes[2], 8);
  const unzipped = await gunzipUxml(gzBytes);
  assert.equal(new TextDecoder().decode(unzipped), xml);
  const gzRead = await readUxmlContainer(new Blob([gzBytes], { type: 'application/gzip' }));
  assert.equal(gzRead.format, 'GZIP');
  assert.equal(gzRead.text, xml);

  // .uxmlz round-trip with companions + SHA-256 verification
  const pkg = await buildStandardUxmlZ(xml, {
    sourceName: 'cont1.uxml',
    scope: 'TEST_UXMLZ',
    extraEntries: [
      { path: 'drawings/plan.svg', role: 'drawing', mediaType: 'image/svg+xml', label: 'Plan SVG', bytes: '<svg/>' },
      { path: 'mto/mto.csv', role: 'mto', mediaType: 'text/csv', label: 'MTO CSV', bytes: 'a,b\n1,2\n' },
    ],
  });
  assert.equal(pkg.manifest.format, 'steel-sections/uxmlz-v1');
  const opened = await openUxmlZip(pkg.bytes);
  assert.equal(new TextDecoder().decode(await opened.readEntry('model.uxml')), xml);
  assert.equal(new TextDecoder().decode(await opened.readEntry('drawings/plan.svg')), '<svg/>');
  const zRead = await readUxmlContainer(pkg.bytes);
  assert.equal(zRead.format, 'UXMLZ');
  assert.equal(zRead.text, xml);

  // Duplicate JSON key rejection + byte tampering rejection
  assert.throws(() => checkJsonKeys('{"a":1,"a":2}'), /duplicate JSON property/);
  const tampered = new Uint8Array(pkg.bytes);
  const modelHdrOff = Buffer.from(tampered).indexOf('model.uxml');
  assert.ok(modelHdrOff >= 0);
  tampered[modelHdrOff + 'model.uxml'.length + 2] ^= 0xff;
  await assert.rejects(() => readUxmlContainer(tampered), /CRC|SHA-256|mismatch|decompression|invalid/i);
  await assert.rejects(() => buildUxmlZip([{ path: '../evil.uxml', role: 'model', mediaType: 'application/xml', label: 'bad', bytes: xml }]), /unsafe/);
});

test('UXML importers handle any schema version without blockers and proceed with warnings', async () => {
  // 1) Plan Studio v2.1 serialization + v3/compat schema parsing (with steel + cable tray + piping + unknown sections)
  const v21Doc = parseUxmlToPlanDocument(`<?xml version="1.0" encoding="utf-8"?>
<UXML schemaVersion="uxml-topology-v2.1" profile="UXML-STRUCTURAL-CAD-FULL">
  <Header data='{"projectId":"V21-PROJ","modelId":"SKID-21","axes":{"version":"uxml-axes/2.1","stored":{"id":"PSI116_XYZ_MM","up":"+Z","unit":"mm","handedness":"RIGHT_HANDED"}}}'/>
  <Units data='{"coordinates":"MM","length":"MM","weight":"KG"}'/>
  <GridSystem data='{"xGrids":[{"label":"1","coordMm":0}],"yGrids":[{"label":"A","coordMm":0}],"levels":[]}'/>
  <SectionCatalog><Item data='{"sectionId":"UB 254x146x31","profileShape":"I_SECTION","D_mm":251.4,"B_mm":146.1,"tw_mm":6,"tf_mm":8.6,"massKgPerM":31.1}'/></SectionCatalog>
  <Anchors>
    <Item data='{"id":"B1:EP1","componentId":"B1","role":"EP1","point":{"x":0,"y":0,"z":4500}}'/>
    <Item data='{"id":"B1:EP2","componentId":"B1","role":"EP2","point":{"x":6000,"y":0,"z":4500}}'/>
    <Item data='{"id":"CT1:EP1","componentId":"CT1","role":"EP1","point":{"x":0,"y":500,"z":4600}}'/>
    <Item data='{"id":"CT1:EP2","componentId":"CT1","role":"EP2","point":{"x":6000,"y":500,"z":4600}}'/>
  </Anchors>
  <Components>
    <Item data='{"id":"B1","type":"STEEL-MEMBER","sectionRef":"UB 254x146x31","material":"S355","anchorIds":["B1:EP1","B1:EP2"],"rawAttributes":{"STEEL-SECTION":"UB 254x146x31","STEEL-MARK":"B1"}}'/>
    <Item data='{"id":"CT1","type":"CABLE-TRAY","sectionRef":"TRAY 300x50x1.5","material":"Galvanised steel","anchorIds":["CT1:EP1","CT1:EP2"],"rawAttributes":{"STEEL-SECTION":"TRAY 300x50x1.5"}}'/>
  </Components>
  <HoldLedger><Item data='{"holdId":"H1","status":"RESOLVED"}'/></HoldLedger>
  <CustomFutureBlock data='{"custom":true}'/>
</UXML>`, 'v21.uxml');
  assert.equal(v21Doc.detectedMajor, 'v2.1');
  assert.equal(v21Doc.beams.length, 1);
  assert.equal(v21Doc.trays.length, 1);

  // Plan Studio handles arbitrary future v9 / missing schemaVersion cleanly
  const v9PlanDoc = parseUxmlToPlanDocument(`<uxml schemaVersion="uxml-future-v9.4"><Anchors><Item id="A1" x="0" y="0" z="0"/><Item id="A2" x="4000" y="0" z="0"/></Anchors><Components><Item data='{"id":"M1","type":"STEEL-MEMBER","sectionRef":"UB 254x146x31","anchorIds":["A1","A2"]}'/></Components></uxml>`, 'future.uxml');
  assert.equal(v9PlanDoc.detectedMajor, 'compat');
  assert.ok(v9PlanDoc.warnings.some(w => w.includes('uxml-future-v9.4')));
  assert.equal(v9PlanDoc.beams.length, 1);

  // 2) Main editor UXML importer handles v2.1 + future v9 + missing schema + unknown tags + bad single item with ZERO blockers!
  const v21State = Object.assign(makeInitialPlanState({ forSource: true }), { sample: 'uploaded' });
  const v21Xml = serializePlanDocToFullUxmlV21(v21State, v21Doc, getPlanMeta(v21State, v21Doc), computeDynamicPlanMTO(v21State, v21Doc));
  const cegV21Text = uxmlToCeg(v21Xml, { skipCatalogueEnrichment: true });
  const cegV21Blob = await uxmlBlobToCeg(new Blob([v21Xml]), { skipCatalogueEnrichment: true });
  assert.ok(cegV21Text.ceg.uxmlDocument.issues.some(i => i.includes('uxml-topology-v2.1') || i.includes('AXES_SCHEMA_COMPAT')));
  assert.ok(cegV21Blob.ceg.uxmlDocument.issues.length > 0);
  const hydratedV21 = hydrateEditableUxml(cegV21Text, 'v21.uxml');
  assert.equal(hydratedV21.project.model.routes.length, 2, 'Both STEEL-MEMBER and CABLE-TRAY import into editable Smart 2D routes');

  const weirdFutureXml = `<?xml version="1.0"?><!DOCTYPE UXML><UXML schemaVersion="custom-plant-v99"><!-- ok --><FutureMeta data='{"note":1}'/><Anchors><Item data='{"id":"P1:1","componentId":"P1","role":"EP1","x":0,"y":0,"z":0}'/><Item data='{"id":"P1:2","componentId":"P1","role":"EP2","x":2500,"y":0,"z":0}'/></Anchors><Components><Item data='{broken-json'/><Item data='{"id":"P1","type":"PIPE","bore":100,"anchorIds":["P1:1","P1:2"]}'/><AlienTag foo="1"/></Components></UXML>`;
  const cegFuture = await uxmlBlobToCeg(new Blob([weirdFutureXml]), { skipCatalogueEnrichment: true });
  assert.equal(cegFuture.components.length, 1);
  assert.ok(cegFuture.ceg.uxmlDocument.issues.some(w => /custom-plant-v99/.test(w)));
  assert.ok(cegFuture.ceg.uxmlDocument.issues.some(w => /Malformed JSON/i.test(w)));
});
