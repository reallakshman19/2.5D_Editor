import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { MoveEntitiesCommand } from '../../../core/commands/cad/index.js';
import { CadGripController } from '../../../js/renderer/cad-grip-controller.js';
import { CadPlanarMeshPages } from '../../../js/renderer/cad-planar-mesh-pages.js';
import { publishNativeCadScene } from '../../../js/renderer/native-cad-scene-publication.js';
import { CadDocumentSession } from '../../../js/ui/cad/cad-document-session.js';
import { RenderModel } from '../../../formats/dxf/render/dxf-geometry-sampler.js';

test('dimension redraw retires mixed picture entries without rebuilding unrelated pages', () => {
  const line = (id, sourceEntityId, y) => {
    const start = { x: 0, y, z: 0 }, end = { x: 10, y, z: 0 };
    return { id, sourceEntityId, type: 'line', layer: '0', start, end, points: [start, end] };
  };
  const dimId = 'dimension';
  const unaffected = Array.from({ length: 256 }, (_, i) => line('line-' + i, 'source-' + i, i));
  const oldPicture = line('old-picture', dimId, 300);
  const before = new RenderModel({ sourceDocument: { documentId: 'test', revision: 1 }, primitives: [...unaffected, oldPicture] });
  const renderer = {
    _meshGroup: new THREE.Group(), _labelGroup: new THREE.Group(), _meshIndex: new Map(), _compIndex: new Map(),
    _theme: 'DraftLight', renderCadModel: publishNativeCadScene,
    clear() { this.fullRedraws = (this.fullRedraws ?? 0) + 1; this._meshGroup.clear(); },
    _disposeObjectTree(root) { root.traverse(node => { node.geometry?.dispose(); node.material?.dispose(); }); },
    _syncCadOverlays() {}, _applyControlsForProfile() {}, updateGrid() {}, renderNow() {},
    invalidatePresentation() { this.deferred = true; },
  };
  renderer.renderCadModel(before, { autoFit: false });
  const linePages = renderer._cadLinePages;
  assert.ok(linePages.entries.has(oldPicture.id));
  const unrelatedEntry = linePages.entries.get(unaffected[1].id);

  // Planar pages can also hold the old dimension's label alongside an
  // unrelated label. The survivor's ray hit must still resolve after compaction.
  const planar = new CadPlanarMeshPages();
  const mesh = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial());
  const triangle = [new THREE.Vector3(0, 0, 0), new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0)];
  planar.addPage([dimId, 'other-label'].map(id => ({
    points: triangle, label: true, tex: [0, 0, 1, 0, 0, 1], mesh,
    owner: { userData: { sourceEntityId: id } },
  })), new THREE.Vector3(), () => {});
  mesh.geometry.dispose();mesh.material.dispose();
  renderer._cadPlanarPages = planar;
  renderer._meshGroup.add(planar.root);
  const labelPage = planar.root.children[0];

  const nextLine = line('new-picture-line', dimId, 310);
  const nextPoint = { id: 'new-picture-point', sourceEntityId: dimId, type: 'point', layer: '0', position: { x: 0, y: 320, z: 0 } };
  const nextPicture = [nextLine, nextPoint];
  const after = new RenderModel({ sourceDocument: { documentId: 'test', revision: 2 },
    primitives: [...unaffected, ...nextPicture], primitivesByEntityId: new Map([[dimId, nextPicture]]) });
  renderer.renderCadModel(after, { autoFit: false, incremental: true, deferFrame: true,
    affectedSourceIds: [dimId], affectedDimensionId: dimId });
  assert.equal(renderer.fullRedraws, 1);
  assert.equal(renderer._cadLinePages, linePages);
  assert.equal(linePages.entries.get(unaffected[1].id), unrelatedEntry);
  assert.equal(linePages.entries.has(oldPicture.id), false);
  assert.equal(linePages.entries.get(nextLine.id).prim, nextLine);
  assert.equal(renderer._cadPlanarPages, planar);
  assert.equal(labelPage.geometry.getAttribute('position').count, 3);
  assert.equal(planar.hit({ object: labelPage, faceIndex: 0 }).comp.sourceEntityId, 'other-label');
  assert.equal(planar.bySource.has(dimId), false);
  assert.deepEqual(renderer._meshGroup.getObjectByName('cad-unbatched-root').children.map(node=>node.userData.primitiveId),[nextPoint.id]);
  assert.equal(renderer._lastCadModel.sourceDocument.revision, 2);
  assert.equal(renderer.deferred, true);
  linePages.clear();planar.clear(root=>renderer._disposeObjectTree(root));renderer._disposeObjectTree(renderer._meshGroup);
});

test('grip release uses a matching scene revision and ignores a superseded acknowledgement', async () => {
  const source = [0, 'SECTION', 2, 'ENTITIES'];
  for (let i = 0; i < 256; i++) {
    source.push(0, 'LINE', 5, (i + 16).toString(16), 8, '0', 10, 0, 20, 20 * i, 11, 10, 21, 20 * i);
  }
  source.push(0, 'ENDSEC', 0, 'EOF', '');
  const session = new CadDocumentSession();
  const submitCommand = session.submitCommand.bind(session);
  // Exercise real document edits and render pages without depending on worker acquisition.
  session.submitCommand = async (...args) => ({ ...(await submitCommand(...args)), publication: 'patch' });
  const container = {
    style: {},
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }),
  };
  const renderer = {
    _meshGroup: new THREE.Group(),
    _labelGroup: new THREE.Group(),
    _meshIndex: new Map(),
    _compIndex: new Map(),
    _theme: 'DraftLight',
    clear() {
      this._cadLinePages?.clear();
      this._cadLinePages = null;
      this._meshGroup.clear();
    },
    renderCadModel: publishNativeCadScene,
    projectWorldToNdc(x, y) { return { x: x / 100, y: y / 100, z: 0 }; },
    pickPlane(x, y, z) { return { x: x * 100, y: y * 100, z }; },
    _syncCadOverlays() {},
    _applyControlsForProfile() {},
    updateGrid() {},
    renderNow() {},
    invalidatePresentation() {},
  };
  const controller = new CadGripController({ cadSession: session, container, renderer, standaloneKeyEvents: false });
  const pointer = (clientX, clientY) => ({ clientX, clientY, pointerId: 1, button: 0, preventDefault() {}, stopPropagation() {} });

  try {
    session.loadDxf(source.join('\n'));
    const [edited, other] = session.document.entities;
    renderer.renderCadModel(session.renderModel, { autoFit: false });
    const pages = renderer._cadLinePages;
    assert.ok(pages);

    controller.setSelectedEntity(session.getEntity(edited.id));
    controller.handlePointerDown(pointer(400, 300));
    assert.equal(controller.isDragging, true);
    await controller.handlePointerUp(pointer(408, 288));
    assert.ok(Math.abs(session.getEntity(edited.id).geometry.start.x - 2) < 1e-9);
    assert.equal(renderer._cadLinePages, pages);
    assert.deepEqual(pages.publicationStats, { full: 1, sparse: 1, lastTouched: 1 });

    // Deliberately leave the other line's next revision unpublished.
    await session.submitCommand(new MoveEntitiesCommand([other.id], 1, 0, 0));
    controller.setSelectedEntity(session.getEntity(edited.id));
    controller.handlePointerDown(pointer(408, 288));
    assert.equal(controller.isDragging, true);
    await controller.handlePointerUp(pointer(416, 276));
    assert.ok(Math.abs(session.getEntity(edited.id).geometry.start.x - 4) < 1e-9);
    assert.notEqual(renderer._cadLinePages, pages);
    assert.equal([...renderer._cadLinePages.bySource.get(other.id)][0].prim.start.x, 1);
    assert.equal(renderer._lastCadModel.sourceDocument.revision, session.document.revision);

    // A later edit can publish before the grip continuation sees its acknowledgement.
    const submitPatch = session.submitCommand.bind(session);
    session.submitCommand = async (...args) => {
      const gripResult = await submitPatch(...args);
      const newerResult = session.executeCommand(new MoveEntitiesCommand([other.id], 1, 0, 0));
      assert.equal(newerResult.document, gripResult.document);
      renderer.renderCadModel(newerResult.renderModel, { autoFit: false });
      return gripResult;
    };
    controller.setSelectedEntity(session.getEntity(edited.id));
    controller.handlePointerDown(pointer(416, 276));
    assert.equal(controller.isDragging, true);
    await controller.handlePointerUp(pointer(424, 264));
    assert.ok(Math.abs(session.getEntity(edited.id).geometry.start.x - 6) < 1e-9);
    assert.equal([...renderer._cadLinePages.bySource.get(other.id)][0].prim.start.x, 2);
    assert.equal(renderer._lastCadModel.sourceDocument.revision, session.document.revision);
  } finally {
    controller.destroy();
    renderer.clear();
    session.clear();
  }
});
