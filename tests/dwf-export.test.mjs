import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import {
  exportDwf3dFromUxml,
  exportDwf3dFromEditorState,
  normalizeUxmlForDwf,
  sanitizeDwfFilename,
} from '../formats/dwf/export-dwf.js';
import { parseProject } from '../core/engineering/project-format.js';
import { cegToUxmlXml } from '../formats/uxml/ceg-uxml-bridge.js';
import { extractDwfArchive, parseW3dToScene } from '../js/popups/iso/iso-dwf-reader.js';

const encAttr = (v) => JSON.stringify(v).replaceAll('"', '&quot;');

test('portal-frame.solidplan exports to valid 3D DWF 6.0 and round-trips through W3D reader', async () => {
  const raw = readFileSync(new URL('./fixtures/steel/portal-frame.solidplan', import.meta.url), 'utf8');
  const { project } = parseProject(raw);
  const res = exportDwf3dFromEditorState(
    { model: project.model, sourceName: 'portal-frame.solidplan' },
    { includeThumbnail: true, include2dSheet: true }
  );
  assert.equal(res.filename, 'portal-frame.dwf');
  assert.equal(res.mime, 'model/vnd.dwf');
  assert.equal(new TextDecoder().decode(res.bytes.slice(0, 12)), '(DWF V06.01)');
  assert.equal(res.reconciliation.summary.unexportedCount, 0);
  assert.ok(res.reconciliation.summary.exportedSourceCount > 0);

  const archive = await extractDwfArchive(res.bytes);
  assert.ok(archive.w3dBytes?.byteLength > 200);
  assert.ok(archive.entryNames.some((n) => n.endsWith('.w2d')), 'expected ePlot W2D sheet');
  assert.ok(archive.entryNames.some((n) => n.endsWith('_thumbnail.png')), 'expected PNG thumbnail');
  const w3d = parseW3dToScene(archive.w3dBytes);
  assert.equal(w3d.warnings.length, 0);
  assert.equal(w3d.instances.length, res.reconciliation.summary.exportedNodeCount);
});

test('R22-final.uxml.gz exports via Schema Mapping with compact valve fallback, orientation, and reconciliation', async () => {
  const gz = readFileSync(new URL('./fixtures/pr41-benchmark/R22-final.uxml.gz', import.meta.url));
  const xml = gunzipSync(gz).toString('utf8');
  const res = exportDwf3dFromUxml(xml, {
    title: 'R22-Benchmark',
    supportRenderMode: 'symbolic',
    orientation: { preset: 'zUpToYUp', rotationDeg: [0, 0, 0], pivot: 'origin' },
    treeHoverLabels: { piping: 'custom', pipingTemplate: '{NominalBore}-{Pipeline}', support: 'name_and_type' },
  });
  assert.equal(res.filename, 'R22-Benchmark.dwf');
  assert.equal(res.orientationApplied.preset, 'zUpToYUp');
  assert.equal(res.orientationApplied.isIdentity, false);
  assert.equal(res.reconciliation.summary.exportedSourceCount, 20);
  assert.equal(res.reconciliation.summary.unexportedCount, 0);
  assert.ok(res.warnings.some((w) => /compact 5-primitive/i.test(w)));

  const archive = await extractDwfArchive(res.bytes);
  assert.match(archive.xmlText, /eCommon:Property/);
  const w3d = parseW3dToScene(archive.w3dBytes);
  assert.ok(w3d.instances.length >= 20);
});

test('phase08 CEG and multi-discipline UXML (pipe + support + steel) normalize and export cleanly', async () => {
  const ceg = JSON.parse(readFileSync(new URL('./fixtures/phase08-editor-native-ceg.json', import.meta.url), 'utf8'));
  const cegRes = exportDwf3dFromUxml(cegToUxmlXml(ceg), { title: 'phase08' });
  assert.equal(cegRes.reconciliation.summary.exportedSourceCount, 3);

  const mdXml = `<UXML schemaVersion="uxml-topology-v1">
    <Units data="${encAttr({ coordinates: 'MM', bore: 'MM', length: 'MM' })}"/>
    <Anchors>
      <Item data="${encAttr({ id: 'p1_a1', componentId: 'P1', role: 'EP1', point: { x: 0, y: 0, z: 500 } })}"/>
      <Item data="${encAttr({ id: 'p1_a2', componentId: 'P1', role: 'EP2', point: { x: 2000, y: 0, z: 500 } })}"/>
      <Item data="${encAttr({ id: 's1_a1', componentId: 'S1', role: 'SUPPORT_POINT', point: { x: 1000, y: 0, z: 500 } })}"/>
      <Item data="${encAttr({ id: 'b1_a1', componentId: 'B1', role: 'EP1', point: { x: 1000, y: -800, z: 400 } })}"/>
      <Item data="${encAttr({ id: 'b1_a2', componentId: 'B1', role: 'EP2', point: { x: 1000, y: 800, z: 400 } })}"/>
    </Anchors>
    <Components>
      <Item data="${encAttr({ id: 'P1', type: 'PIPE', bore: 150, pipelineRef: '150-WT-01', anchorIds: ['p1_a1', 'p1_a2'] })}"/>
      <Item data="${encAttr({ id: 'S1', type: 'SUPPORT', name: 'SUP-01', pipelineRef: '150-WT-01', rawAttributes: { KIND: 'REST' }, anchorIds: ['s1_a1'] })}"/>
      <Item data="${encAttr({ id: 'B1', type: 'STEEL-MEMBER', name: 'B-101', rawAttributes: { 'STEEL-SECTION': 'UB 150' }, anchorIds: ['b1_a1', 'b1_a2'] })}"/>
    </Components>
  </UXML>`;

  const normalized = normalizeUxmlForDwf(mdXml);
  assert.equal(normalized.components.length, 3);
  const res = exportDwf3dFromUxml(mdXml, {
    title: 'MultiDiscipline',
    supportRenderMode: 'hybrid',
    orientation: { preset: 'custom', rotationDeg: [0, 0, 90], pivot: 'bounds_center' },
  });
  assert.equal(res.reconciliation.summary.exportedSourceCount, 3);
  assert.equal(res.reconciliation.summary.unexportedCount, 0);
  const archive = await extractDwfArchive(res.bytes);
  const w3d = parseW3dToScene(archive.w3dBytes);
  assert.ok(w3d.instances.length >= 3);
});

test('selection scoping exports only selected routes and supports CAD drawing fallback', async () => {
  const twoRoutesModel = {
    routes: [
      {
        id: 'R1',
        nodes: [{ id: 'n1', x: 0, y: 0, z: 0 }, { id: 'n2', x: 1500, y: 0, z: 0 }],
        segments: [{ id: 's1', from: 'n1', to: 'n2' }],
        spec: { pipeline: 'L-100', nominalBore: 100 },
      },
      {
        id: 'R2',
        nodes: [{ id: 'n3', x: 0, y: 1000, z: 0 }, { id: 'n4', x: 2500, y: 1000, z: 0 }],
        segments: [{ id: 's2', from: 'n3', to: 'n4' }],
        spec: { pipeline: 'L-200', nominalBore: 200 },
      },
    ],
    components: [],
    guides: [],
  };
  const scoped = exportDwf3dFromEditorState(
    { model: twoRoutesModel, selectionIds: ['route:R1:seg:s1'], sourceName: 'sel-test' },
    { scope: 'selection' }
  );
  assert.equal(scoped.reconciliation.summary.exportedSourceCount, 1);
  assert.equal(scoped.reconciliation.itemAudits[0].groupKey, 'L-100');

  const cadRes = exportDwf3dFromEditorState({
    cadDoc: {
      entities: [
        { id: 'l1', type: 'LINE', layer: 'PLAN', p1: { x: 0, y: 0, z: 0 }, p2: { x: 1200, y: 0, z: 0 } },
        { id: 'p1', type: 'LWPOLYLINE', layer: 'PLAN', points: [{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 400 }], closed: true },
        { id: 'c1', type: 'CIRCLE', layer: 'PLAN', center: { x: 600, y: 200, z: 0 }, radius: 100 },
      ],
    },
    sourceName: 'my cad*file.dxf',
  });
  assert.equal(cadRes.filename, 'my_cad_file.dwf');
  assert.equal(cadRes.reconciliation.summary.exportedNodeCount, 28);
  const w3d = parseW3dToScene((await extractDwfArchive(cadRes.bytes)).w3dBytes);
  assert.equal(w3d.instances.length, 28);

  assert.equal(sanitizeDwfFilename('  spec / test.uxml '), 'spec_test.dwf');
  assert.throws(() => exportDwf3dFromEditorState({}), /needs an engineering model/i);
});
