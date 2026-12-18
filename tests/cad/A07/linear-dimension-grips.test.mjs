import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { Worker } from 'node:worker_threads';
import { GripManager } from '../../../core/grips/grip-manager.js';
import { GripEditCommand } from '../../../core/grips/grip-edit-command.js';
import { EditGeometryCommand, EditTextCommand } from '../../../core/commands/cad/index.js';
import { DxfDocumentParser } from '../../../formats/dxf/parser/dxf-document-parser.js';
import { DxfDocumentWriter } from '../../../formats/dxf/writer/dxf-document-writer.js';
import { DxfRenderAdapter } from '../../../formats/dxf/render/dxf-render-adapter.js';
import { linearDimension, linearDimensionEdit } from '../../../geometry/cad/linear-dimension.js';
import { CadDocumentSession } from '../../../js/ui/cad/cad-document-session.js';
import { formatCadInspectorSections } from '../../../js/ui/cad/cad-inspector-adapter.js';
import { captureRecoveryRecord, restoreRecoveryAuthority } from '../../../runtime/cad/native-recovery-journal.js';

const p = (x, y, z = 0) => ({ x, y, z });
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const tags = [
  0, 'SECTION', 2, 'HEADER', 9, '$ACADVER', 1, 'AC1015', 0, 'ENDSEC',
  0, 'SECTION', 2, 'BLOCKS',
  0, 'BLOCK', 5, '10', 100, 'AcDbEntity', 8, '0', 100, 'AcDbBlockBegin',
  2, '*D1', 70, 1, 10, 0, 20, 0, 30, 0, 3, '*D1', 1, '',
  0, 'LINE', 5, '11', 100, 'AcDbEntity', 8, '0', 100, 'AcDbLine', 10, 0, 20, 0, 11, 0, 21, 8,
  0, 'MTEXT', 5, '12', 100, 'AcDbEntity', 8, '0', 100, 'AcDbMText', 10, 10, 20, 2, 40, 2, 1, '15',
  0, 'ENDBLK', 5, '13', 100, 'AcDbEntity', 8, '0', 100, 'AcDbBlockEnd', 0, 'ENDSEC',
  0, 'SECTION', 2, 'ENTITIES',
  0, 'DIMENSION', 5, '20', 100, 'AcDbEntity', 8, '0', 100, 'AcDbDimension',
  2, '*D1', 10, 10, 20, 8, 30, 0, 11, 10, 21, 2, 31, 0, 70, 160, 1, '15', 42, 8, 3, 'STANDARD',
  100, 'AcDbAlignedDimension', 13, 0, 23, 0, 33, 0, 14, 6, 24, 8, 34, 0, 50, 90,
  100, 'AcDbRotatedDimension',
  0, 'LINE', 5, '21', 100, 'AcDbEntity', 8, '0', 100, 'AcDbLine', 10, 80, 20, 90, 11, 100, 21, 100,
  0, 'ENDSEC', 0, 'EOF', '',
];

test('aligned dimensions stretch along their measured axis and reject collapsed origins', () => {
  const dim = {
    type: 'DIMENSION',
    attributes: { dimType: 33, text: '<> TYP.' },
    geometry: { defPoints: { p10: p(1.4, 5.2, 2), p13: p(0, 0, 2), p14: p(3, 4, 2) } },
  };
  const edit = linearDimensionEdit(dim, { measurement: 10 });
  assert.equal(edit.next.length, 10);
  assert.deepEqual(edit.points.p14, p(6, 8, 2));
  assert.equal(edit.text, '<> TYP.');
  assert.deepEqual(dim.geometry.defPoints.p14, p(3, 4, 2));
  assert.throws(() => linearDimensionEdit(dim, { end: p(0, 0, 2) }), /non-zero measurement/);
  assert.throws(() => linearDimensionEdit(dim, { end: p(3, 4, 3) }), /source plane/);
});

test('worker dimension stretch and Properties rebuild an owned picture and round-trip through DXF', async () => {
  const source = new TextEncoder().encode(tags.join('\n'));
  const session = new CadDocumentSession({ transactionWorkerFactory: () =>
    new Worker(new URL('../A04/real-worker-entry.mjs', import.meta.url), { workerData: 'document' }) });
  session.interactiveWorkerTransactions = true;
  try {
    session.loadDxf(source);
    const id = session.document.modelSpace[0].id;
    const entity = () => session.getEntity(id);
    const grips = () => new GripManager().updateGripsForEntities([entity()], session.document);
    const [start, end, middle] = grips();
    assert.deepEqual([start.role, end.role, middle.role], ['START', 'END', 'MID']);
    assert.equal(linearDimension(entity()).length, 8);
    const nativeDocument = session.document, spatial = session.spatialIndex, root = entity();
    const unrelated = session.renderModel.getPrimitivesForEntity(session.document.getEntity('21').id)[0];
    const edit = new GripEditCommand({ entityId: id, grip: end, newPosition: p(7, 14) });
    const receipt = await session.submitCommand(edit);
    assert.equal(receipt.execution, 'worker-lease');
    assert.equal(receipt.checkpointPublication, 'dimension-grip');
    assert.equal(receipt.changedCount, 1);
    assert.equal(session.document, nativeDocument);
    assert.equal(entity(), root);
    assert.equal(session.spatialIndex, spatial);
    assert.equal(spatial.itemMap.get(id).entity, root);
    assert.equal(session.renderModel.getPrimitivesForEntity(unrelated.sourceEntityId)[0], unrelated);
    assert.deepEqual(entity().geometry.defPoints.p13, p(0, 0));
    assert.deepEqual(entity().geometry.defPoints.p14, p(7, 14));
    const firstPicture = entity().attributes.blockName;
    assert.equal(entity().attributes.text, '15');
    assert.equal(session.document.getBlock(firstPicture).entities.find(e => e.type === 'MTEXT').attributes.text, '15');
    assert.ok(session.document.getBlock('*D1'));

    const rows = formatCadInspectorSections(entity(), null, session.document).flatMap(section => section.rows);
    assert.equal(rows.find(row => row.field === 'measurement').rawValue, 14);
    assert.equal(rows.find(row => row.field === 'text').rawValue, '15');
    const shifted = grips().find(grip => grip.role === 'MID');
    const previousBlock = session.document.getBlock(firstPicture);
    const warm = await session.submitCommand(new GripEditCommand({ entityId: id, grip: shifted,
      newPosition: p(shifted.point.x + 2, shifted.point.y) }));
    assert.equal(warm.checkpointPublication, 'dimension-grip');
    assert.equal(session.document.getBlock(firstPicture), null);
    assert.equal(session.commandHistory.undoStack.at(-1).dimensionPicture.previous, previousBlock);
    const rebuilt = DxfRenderAdapter.buildRenderModel(session.document);
    assert.deepEqual(session.renderModel, rebuilt);
    const recovery = structuredClone(captureRecoveryRecord(session, 'dimension-grip'));
    assert.equal(recovery.gripCheckpoints.length, 2);
    const restored = restoreRecoveryAuthority(recovery);
    const recoveredBytes = digest(DxfDocumentWriter.writeBytes(session.document));
    assert.equal(digest(DxfDocumentWriter.writeBytes(restored.document)), recoveredBytes);
    restored.undo(restored.sourceRevision);
    const recoveredRoot = restored.document.getEntity(id);
    assert.equal(restored.document.getBlock(recoveredRoot.attributes.blockName),
      restored.commandHistory.undoStack.at(-1).dimensionPicture.block);
    restored.redo(restored.sourceRevision);
    assert.equal(digest(DxfDocumentWriter.writeBytes(restored.document)), recoveredBytes);

    const origin = entity().geometry.defPoints.p14;
    await session.submitCommand(new EditGeometryCommand(id, { measurement: 20 }));
    assert.ok(Math.abs(entity().geometry.defPoints.p14.x - origin.x) < 1e-10);
    assert.equal(entity().geometry.actualMeasurement, 20);
    assert.equal(session.document.getBlock(firstPicture), null);

    const midpoint = grips().find(grip => grip.role === 'MID');
    await session.submitCommand(new GripEditCommand({ entityId: id, grip: midpoint,
      newPosition: p(midpoint.point.x + 10, midpoint.point.y) }));
    assert.ok(Math.abs(entity().geometry.defPoints.p10.x - 22) < 1e-10);
    assert.equal(linearDimension(entity()).length, 20);
    await session.submitCommand(new EditTextCommand(id, { text: '' }));
    assert.equal(entity().attributes.text, '');
    assert.equal(session.document.getBlock(entity().attributes.blockName).entities.find(e => e.type === 'MTEXT').attributes.text, '20');

    const autoEnd = grips().find(grip => grip.role === 'END');
    await session.submitCommand(new GripEditCommand({ entityId: id, grip: autoEnd,
      newPosition: p(autoEnd.point.x, autoEnd.point.y + 6) }));
    assert.equal(entity().geometry.actualMeasurement, 26);
    assert.equal(session.document.getBlock(entity().attributes.blockName).entities.find(e => e.type === 'MTEXT').attributes.text, '26');

    const edited = DxfDocumentWriter.writeBytes(session.document);
    const reopened = DxfDocumentParser.parse(edited);
    const saved = reopened.getEntity('20');
    assert.equal(saved.geometry.rotation, 90);
    assert.equal(saved.geometry.actualMeasurement, 26);
    assert.equal(saved.attributes.text, '');
    const savedPicture = reopened.getBlock(saved.attributes.blockName);
    assert.equal(savedPicture.entities.find(e => e.type === 'MTEXT').attributes.text, '26');
    assert.ok(savedPicture.entities.every(e => e.ownerHandle === savedPicture.ownerHandle));
    assert.equal(reopened.getBlock('*D1').entities[1].attributes.text, '15');
    assert.equal(digest(DxfDocumentWriter.writeBytes(reopened)), digest(edited));

    for (let i = 0; i < 6; i++) await session.submitUndo();
    assert.equal(digest(DxfDocumentWriter.writeBytes(session.document)), digest(source));
    for (let i = 0; i < 6; i++) await session.submitRedo();
    assert.equal(digest(DxfDocumentWriter.writeBytes(session.document)), digest(edited));
  } finally {
    session.clear();
  }
});

test('a superseded dimension checkpoint leaves its displayed block and handles intact', async () => {
  const source = new TextEncoder().encode(tags.join('\n'));
  let replace = false;
  const session = new CadDocumentSession({ transactionWorkerFactory: () => {
    const worker = new Worker(new URL('../A04/real-worker-entry.mjs', import.meta.url), { workerData: 'document' });
    worker.on('message', message => {
      if (replace && message.data?.kind === 'dimension-grip/v1') {
        replace = false;
        session.loadDxf(source, 'replacement.dxf');
      }
    });
    return worker;
  } });
  try {
    session.loadDxf(source);
    const stretch = (entity, y) => new GripEditCommand({ entityId: entity.id,
      grip: new GripManager().extractEntityGrips(entity).find(g=>g.role==='END'), newPosition: p(6, y) });
    await session.submitCommand(stretch(session.getEntity('20'), 16));
    const original = session.document, root = session.getEntity('20');
    const oldPicture = original.getBlock(root.attributes.blockName), handles = [...original.handles.knownHandles];
    const previousBytes = digest(DxfDocumentWriter.writeBytes(original));
    replace = true;
    await assert.rejects(session.submitCommand(stretch(root, 22)), { code: 'CAD_TRANSACTION_SUPERSEDED' });
    assert.equal(original.revision, 1);
    assert.equal(original.getBlock(root.attributes.blockName), oldPicture);
    assert.deepEqual([...original.handles.knownHandles], handles);
    assert.equal(digest(DxfDocumentWriter.writeBytes(original)), previousBytes);
    assert.equal(session.document.revision, 0);
    assert.equal(digest(DxfDocumentWriter.writeBytes(session.document)), digest(source));
  } finally {
    session.clear();
  }
});
