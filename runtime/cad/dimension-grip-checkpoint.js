import { isModelDimensionGrip } from '../../core/grips/grip-edit-command.js';
import { restoreEntityState } from '../../core/commands/cad/change-set.js';
import { attachBlockDefinition, detachBlockDefinition } from '../../core/commands/cad/edit-commands/generated-entity.js';
import { DxfBlock } from '../../formats/dxf/model/dxf-block.js';
import { normalizeHandle } from '../../formats/dxf/model/dxf-handle-registry.js';
import { same } from '../../formats/dxf/writer/dxf-field-overlays.js';
import { captureGripGraph, restoreGripGraph } from './native-authority-checkpoint.js';

const kind = 'dimension-grip/v1';
const modelTypes = new Set(['LINE', 'INSERT', 'SOLID', 'TEXT', 'MTEXT', 'POINT']);
const matches = (a, b) => a && b && a.documentId === b.documentId &&
  a.revision === b.revision && a.contentStateId === b.contentStateId;
const identity = doc => ({ documentId: doc.id, revision: doc.revision, contentStateId: doc.contentStateId });
const numericHandle = value => BigInt('0x' + value);
const fork = (value, fields) => Object.assign(Object.create(Object.getPrototypeOf(value)), value, fields);

function pictureOnly(state, entity, picture) {
  const plan = state?.plan, change = state?.changeSet;
  if (!plan || !change || !picture || state.hatchBefore.length || plan.localOnly) return false;
  const { block, previous } = picture;
  const names = previous ? [block.name, previous.name] : [block.name];
  return block instanceof DxfBlock && block.dimensionOwnerId === entity.id && block.isAnonymous &&
    block.entities.length > 0 && block.entities.every(e => modelTypes.has(e.type) && e.state.generated &&
      !e.state.deleted && !e.attributes.attribs?.length && !e.attributes.subEntities?.length) &&
    plan.addedBlocks.length === 1 && plan.addedBlocks[0] === block && !plan.replacedBlocks.length &&
    plan.removedBlocks.length === names.length - 1 && (!previous || plan.removedBlocks[0] === previous) &&
    !plan.addedLayers.length && !plan.added.length && !plan.removed.length &&
    plan.images.length === 1 && plan.images[0][0] === entity &&
    plan.images[0][1].attributes.blockName === block.name &&
    !change.added.length && !change.deleted.length && change.modified.length === 1 &&
    change.modified[0].entityId === entity.id && change.affectedIds.length === 1 && change.affectedIds[0] === entity.id &&
    change.resources.length === names.length && change.resources.every((r, i) => r.kind === 'BLOCK' && r.name === names[i]);
}

export function captureDimensionGripCheckpoint(authority, last, base) {
  const { document, commandHistory } = authority;
  if (!last || !matches(last.base, base) || document.revision !== base.revision + 1 || !document.tokenStream) return null;
  const { command, allocationSeed } = last;
  const entity = document.entityIndex.get(command.entityId), picture = command.dimensionPicture;
  const state = commandHistory._states.get(command);
  if (command !== commandHistory.undoStack.at(-1) || !pictureOnly(state, entity, picture)) return null;
  // The grip has no layer effects. Keeping the unchanged layer table out of the
  // replay image also keeps the local layer objects authoritative across Undo.
  const history = { ...state, plan: { ...state.plan, layerStates: [] } };
  return {
    kind, base, revision: document.revision, contentStateId: document.contentStateId, entityId: entity.id,
    previousName: picture.previous?.name ?? null, allocationSeed,
    graph: captureGripGraph(document, entity, { command, state: history }, picture.previous),
  };
}

function pictureHandles(document, block, packet, state) {
  const table = document.tables.blockRecords;
  const modern = Number(String(document.source.acadVersion).replace('AC', '')) >= 1012;
  const handles = [block.handle, block.endBlkHandle, ...block.entities.map(e => e.handle)];
  if (modern) {
    handles.push(block._blockRecordHandle);
    if (!table.handle) handles.push(block._generatedTableHandle);
    const record = block._addedBlockRecord;
    if (!record || record.name !== block.name || record.handle !== block._blockRecordHandle ||
      block.ownerHandle !== record.handle || record.ownerHandle !== (table.handle || block._generatedTableHandle) ||
      block.entities.some(e => e.ownerHandle !== record.handle)) throw Error('Invalid dimension picture ownership');
  }
  const low = document.handles.nextNumericHandle;
  if (packet.allocationSeed !== document.handles.handseed || !normalizeHandle(state.seedAfter)) {
    throw Error('Dimension grip allocator basis differs');
  }
  const high = numericHandle(state.seedAfter);
  if (high - low !== BigInt(handles.length) || new Set(handles).size !== handles.length ||
    handles.some(h => !h || normalizeHandle(h) !== h || numericHandle(h) < low ||
      numericHandle(h) >= high || document.handles.has(h))) throw Error('Invalid dimension picture handles');
  for (const child of block.entities) {
    if (child.id !== document.id + ':committed:' + child.handle || document.entityIndex.has(child.id)) {
      throw Error('Dimension picture entity identity already exists');
    }
  }
  return handles;
}

/** Stage the acknowledged root and resource closure while the visible revision is intact. */
export function readDimensionGripCheckpoint(authority, packet) {
  const { document, commandHistory } = authority;
  if (packet?.kind !== kind || !matches(identity(document), packet.base) || packet.revision !== document.revision + 1 ||
    packet.contentStateId !== document.id + ':content:revision:' + packet.revision || commandHistory._batch ||
    (commandHistory._document && commandHistory._document !== document)) throw Error('Stale dimension grip checkpoint');
  const entity = document.entityIndex.get(packet.entityId);
  if (!entity) throw Error('Dimension grip target is missing');
  const previous = packet.previousName == null ? null : document.getBlock(packet.previousName);
  if (packet.previousName != null && (previous?.dimensionOwnerId !== entity.id ||
    entity.attributes.blockName !== previous.name || !document.blockRecords.includes(previous))) {
    throw Error('Dimension picture predecessor differs');
  }
  const { command, state } = restoreGripGraph(document, entity, packet.graph, previous);
  const picture = command?.dimensionPicture, before = command?.preSnapshot;
  if (!isModelDimensionGrip(command, document) || command.entityId !== entity.id || !command.executed || command.transactionId ||
    !pictureOnly(state, entity, picture) || picture.previous !== previous ||
    state.before !== packet.base.contentStateId || state.after !== packet.contentStateId ||
    state.changeSet.resultRevision !== packet.revision || state.plan.layerStates.length ||
    !before || before.layerId !== entity.layerId || before.state.modified !== entity.state.modified ||
    !same(before.geometry, entity.geometry) || !same(before.attributes, entity.attributes)) {
    throw Error('Invalid dimension grip checkpoint');
  }

  const { block } = picture;
  if (document.getBlock(block.name) || document.tables.blockRecords.hasRecord(block.name)) {
    throw Error('Dimension picture name collision');
  }
  const handles = pictureHandles(document, block, packet, state);
  const root = fork(entity);
  restoreEntityState(root, state.plan.images[0][1]);
  if (root.type !== 'DIMENSION' || root.space !== entity.space || root.layerId !== entity.layerId) {
    throw Error('Dimension grip changes the source owner or layer');
  }
  const table = document.tables.blockRecords;
  const entityIndex = new Map(document.entityIndex).set(entity.id, root);
  const staged = fork(document, {
    revision: packet.revision, contentStateId: packet.contentStateId, entityIndex, entitiesById: entityIndex,
    blocks: new Map(document.blocks), blockRecords: [...document.blockRecords],
    handles: fork(document.handles, { knownHandles: new Set(document.handles.knownHandles) }),
    tables: { ...document.tables, blockRecords: fork(table, { records: new Map(table.records), orderedRecords: [...table.orderedRecords] }) },
  });
  for (const handle of handles) staged.handles.register(handle);
  attachBlockDefinition(staged, block);
  if (previous) {
    const stagedPrevious = fork(previous);
    staged.blockRecords[staged.blockRecords.indexOf(previous)] = stagedPrevious;
    detachBlockDefinition(staged, stagedPrevious);
  }
  return { entity, root, staged, previous, command, state };
}

/** Preserve aliases to the root and predecessor held by earlier undo entries. */
export function applyDimensionGripCheckpoint(authority, edit) {
  const { document, commandHistory } = authority;
  const { entity, root, staged, previous, command, state } = edit;
  Object.assign(entity, root);
  staged.entityIndex.set(entity.id, entity);
  document.entityIndex = document.entitiesById = staged.entityIndex;
  document.blocks = staged.blocks;
  document.blockRecords = staged.blockRecords;
  Object.assign(document.handles, staged.handles);
  Object.assign(document.tables.blockRecords, staged.tables.blockRecords);
  if (previous) previous._addedBlockRecord = null;
  commandHistory.adoptGrip(document, command, state);
  authority.sourceRevision = document.revision;
  authority._lastChange = null;
}
