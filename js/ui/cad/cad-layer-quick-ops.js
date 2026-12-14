/**
 * js/ui/cad/cad-layer-quick-ops.js
 *
 * Pure & coordinator helpers for fast AutoCAD-style layer visibility operations
 * (LAYISO, LAYOFF, LAYON, LAYCUR), BLOCK creation, and Cut selection.
 * Keeps viewer-cad-coordinator.js concise and well under the 600-line gate.
 */

import { DxfRenderAdapter } from '../../../formats/dxf/render/dxf-render-adapter.js';
import { DxfEntity } from '../../../formats/dxf/model/dxf-entity.js';
import {
  AddEntityCommand,
  CompositeCadCommand,
  CreateBlockCommand,
  CreateLayerCommand,
  DeleteEntitiesCommand,
  SetLayerStateCommand,
} from '../../../core/commands/cad/index.js';
import { attachLayerDefinition } from '../../../core/commands/cad/edit-commands/generated-entity.js';
import { collectDocumentLayerEntries, hasDocumentLayerOrImplicit } from './cad-layer-closure.js';
import { cloneNativeValue } from '../../../core/commands/cad/change-set.js';
import { applyTranslation } from '../../../core/commands/cad/transform-commands.js';

function ensureDocLayerForOp(document, layerName, session = null) {
  if (!document || !layerName || document.getLayer(layerName)) return document?.getLayer?.(layerName) || null;
  if (session?.document === document && typeof session.executeCommand === 'function') {
    session.executeCommand(new CreateLayerCommand({ name: layerName }));
    return document.getLayer(layerName);
  }
  return attachLayerDefinition(document, { name: layerName });
}

export function runLayerStateUpdates(document, session, updates = [], description = null) {
  const list = (Array.isArray(updates) ? updates : [updates]).filter((u) => u && u.layerName);
  if (!document || !list.length) return false;
  if (session?.document === document && typeof session.executeCommand === 'function') {
    const seen = new Set();
    const createCmds = [];
    for (const u of list) {
      const key = String(u.layerName).trim().toUpperCase();
      if (!seen.has(key) && !document.getLayer(u.layerName)) {
        seen.add(key);
        createCmds.push(new CreateLayerCommand({ name: u.layerName }));
      }
    }
    const setCmd = new SetLayerStateCommand(list, description);
    const cmd = createCmds.length
      ? new CompositeCadCommand([...createCmds, setCmd], 'SET_LAYER_STATE', description || setCmd.description)
      : setCmd;
    session.executeCommand(cmd);
    return true;
  }
  for (const u of list) {
    ensureDocLayerForOp(document, u.layerName, session);
    if (u.visible !== undefined) document.setLayerVisibility(u.layerName, Boolean(u.visible));
    if (u.frozen !== undefined) document.setLayerFrozen(u.layerName, Boolean(u.frozen));
    if (u.locked !== undefined) document.setLayerLocked(u.layerName, Boolean(u.locked));
    if (u.colorIndex !== undefined) document.setLayerColor(u.layerName, Number(u.colorIndex), u.trueColor ?? null);
  }
  return true;
}

export function isolateLayers(document, layerNames = [], session = null) {
  if (!document) return { visibleLayers: [], changed: 0 };
  const rawNames = Array.isArray(layerNames) && layerNames.length
    ? layerNames
    : [session?.activeLayer || '0'];
  const keepSet = new Set(rawNames.map((n) => String(n || '0').trim().toUpperCase()));
  const updates = [];
  let firstKept = null;

  for (const layer of collectDocumentLayerEntries(document)) {
    const keep = keepSet.has(String(layer.name || '').trim().toUpperCase());
    if (keep && !firstKept) firstKept = layer.name;
    const wasVisible = layer.isVisible ? layer.isVisible() : !layer.off;
    if (wasVisible !== keep || document.getLayer(layer.name)) {
      if (wasVisible !== keep) updates.push({ layerName: layer.name, visible: keep });
    }
  }
  runLayerStateUpdates(document, session, updates, `Isolate layer(s)`);

  if (session && firstKept && !keepSet.has(String(session.activeLayer || '0').trim().toUpperCase())) {
    session.setActiveLayer?.(firstKept);
  }
  return { visibleLayers: [...keepSet], changed: updates.length };
}

export function turnOffLayers(document, layerNames = [], session = null) {
  if (!document) return { turnedOff: [], changed: 0 };
  const rawNames = Array.isArray(layerNames) && layerNames.length
    ? layerNames
    : [session?.activeLayer || '0'];
  const offSet = new Set(rawNames.map((n) => String(n || '0').trim().toUpperCase()));
  const updates = [];
  let fallbackVisible = null;

  for (const layer of collectDocumentLayerEntries(document)) {
    const key = String(layer.name || '').trim().toUpperCase();
    if (offSet.has(key)) {
      const wasVisible = layer.isVisible ? layer.isVisible() : !layer.off;
      if (wasVisible) updates.push({ layerName: layer.name, visible: false });
    } else if (!fallbackVisible && !layer.frozen && !layer.off) {
      fallbackVisible = layer.name;
    }
  }
  runLayerStateUpdates(document, session, updates, `Turn off layer(s)`);

  if (session && offSet.has(String(session.activeLayer || '0').trim().toUpperCase())) {
    if (fallbackVisible) session.setActiveLayer?.(fallbackVisible);
    else if (!offSet.has('0') && hasDocumentLayerOrImplicit(document, '0')) session.setActiveLayer?.('0');
  }
  return { turnedOff: [...offSet], changed: updates.length };
}

export function turnAllLayersOn(document, session = null) {
  if (!document) return { count: 0 };
  const entries = collectDocumentLayerEntries(document);
  const updates = entries
    .filter((l) => document.getLayer(l.name) && (l.off || l.frozen))
    .map((l) => ({ layerName: l.name, visible: true, frozen: false }));
  runLayerStateUpdates(document, session, updates, 'Turn all layers on');
  return { count: entries.length };
}

export function setCurrentLayerFromEntity(session, entity) {
  if (!session?.document || !entity) return null;
  const target = String(entity.layerId || '0').trim() || '0';
  if (!hasDocumentLayerOrImplicit(session.document, target)) return null;
  session.setActiveLayer?.(target);
  return target;
}

export function syncSessionRenderAfterLayerOp(coordinator, message) {
  const session = coordinator?.session;
  if (!session?.document) return;
  if (!session.renderModel) session.renderModel = DxfRenderAdapter.buildRenderModel(session.document);
  coordinator._ctx?.renderer?.renderCadModel?.(session.renderModel, { autoFit: false });
  coordinator.layerManager?.refresh?.();
  coordinator._syncLayerPill?.();
  if (message) coordinator._ctx?.setViewerStatus?.(message, 'ok');
}

export function getNamedBlockNames(doc) {
  const b = doc?.blocks;
  if (!b) return [];
  const raw = typeof b.entries === 'function'
    ? [...b.entries()].map(([key, blk]) => blk?.name || key)
    : Object.keys(b);
  return raw.filter((n) => n && !String(n).startsWith('*'));
}

export function createBlockFromSelectionOp(coordinator, blockName, basePoint = null, options = {}) {
  const session = coordinator?.session;
  if (!session?.hasDocument?.()) return null;
  const ids = (session.selectionManager?.getIds?.() || []).filter((id) => session.getEntity(id));
  if (!ids.length) {
    coordinator._ctx?.setViewerStatus?.('BLOCK: Select source entities first', 'idle');
    return null;
  }
  const entities = ids.map((id) => session.getEntity(id)).filter(Boolean);
  let base = basePoint;
  if (!base) {
    const b = session.spatialIndex?.getEntityBounds?.(entities[0].id);
    if (b?.valid) base = { x: b.minX, y: b.minY, z: 0 };
    else {
      const g = entities[0].geometry || {};
      const p = g.start || g.center || g.insertionPoint || g.point || g.vertices?.[0] || { x: 0, y: 0, z: 0 };
      base = { x: p.x || 0, y: p.y || 0, z: p.z || 0 };
    }
  }
  const cmd = new CreateBlockCommand(blockName, ids, base, options);
  const res = session.executeCommand(cmd);
  coordinator._ctx?.renderer?.renderCadModel?.(res.renderModel, { autoFit: false });
  const nextSel = cmd.createdEntity ? [cmd.createdEntity] : [];
  coordinator._applySelection?.(nextSel, `BLOCK '${cmd.createdBlock.name}' created (${ids.length} entities)`);
  return cmd.createdBlock;
}

export function cutSelectionOp(coordinator) {
  if (!coordinator?.hasDocument?.()) return false;
  const ids = (coordinator.session?.selectionManager?.getIds?.() || []).filter((id) => coordinator.session.getEntity(id));
  if (!ids.length) {
    coordinator._ctx?.setViewerStatus?.('CUT: Select entities first (Ctrl+X)', 'idle');
    return false;
  }
  const clones = ids.map((id) => {
    const ent = coordinator.session.getEntity(id);
    if (!ent) return null;
    const attrs = cloneNativeValue(ent.attributes || {});
    delete attrs.subEntities;
    delete attrs.attribs;
    return {
      type: ent.type,
      layerId: ent.layerId || '0',
      space: ent.space || 'model',
      style: cloneNativeValue(ent.style || {}),
      geometry: cloneNativeValue(ent.geometry || {}),
      attributes: attrs,
    };
  }).filter(Boolean);
  coordinator._clipboardIds = [];
  coordinator._clipboardCutSnapshots = clones;
  coordinator._pasteCount = 0;
  const cmd = new DeleteEntitiesCommand(ids);
  const res = coordinator.session.executeCommand(cmd);
  coordinator._ctx?.renderer?.renderCadModel?.(res.renderModel, { autoFit: false });
  coordinator._applySelection?.([], `Cut ${ids.length} entity(s) to clipboard`);
  return true;
}

export function pasteCutSnapshotsOp(coordinator) {
  const snaps = coordinator?._clipboardCutSnapshots;
  if (!coordinator?.hasDocument?.() || !Array.isArray(snaps) || !snaps.length) return false;
  const offset = (++coordinator._pasteCount) * 250;
  const clones = snaps.map((snap) => {
    const ent = new DxfEntity({
      type: snap.type,
      layerId: hasDocumentLayerOrImplicit(coordinator.session.document, snap.layerId) ? snap.layerId : '0',
      space: snap.space || 'model',
      style: cloneNativeValue(snap.style || {}),
      geometry: cloneNativeValue(snap.geometry || {}),
      attributes: cloneNativeValue(snap.attributes || {}),
      state: { generated: true, modified: true },
    });
    applyTranslation(ent, offset, offset, 0);
    return ent;
  });
  const cmd = clones.length === 1
    ? new AddEntityCommand(clones[0])
    : new CompositeCadCommand(clones.map((c) => new AddEntityCommand(c)), 'PASTE_CUT', 'Paste cut entities');
  const res = coordinator.session.executeCommand(cmd);
  coordinator._ctx?.renderer?.renderCadModel?.(res.renderModel, { autoFit: false });
  coordinator._applySelection?.(clones, `Pasted ${clones.length} cut entity(s)`);
  return clones;
}

export function runQuickLayerActionOp(coordinator, action) {
  const session = coordinator?.session;
  const doc = session?.document;
  if (!doc) return false;
  const selIds = session.selectionManager?.getIds?.() || [];
  const selected = selIds.map((id) => session.getEntity(id)).filter((e) => e && !e.state?.deleted);

  if (action === 'LAYISO') {
    const layers = selected.length ? [...new Set(selected.map((e) => e.layerId || '0'))] : [session.activeLayer || '0'];
    isolateLayers(doc, layers, session);
    syncSessionRenderAfterLayerOp(coordinator, `LAYISO: isolated ${layers.join(', ')}`);
    return layers;
  }
  if (action === 'LAYOFF') {
    const layers = selected.length ? [...new Set(selected.map((e) => e.layerId || '0'))] : [session.activeLayer || '0'];
    turnOffLayers(doc, layers, session);
    syncSessionRenderAfterLayerOp(coordinator, `LAYOFF: turned off ${layers.join(', ')}`);
    return layers;
  }
  if (action === 'LAYON') {
    const { count } = turnAllLayersOn(doc, session);
    syncSessionRenderAfterLayerOp(coordinator, `LAYON: turned on ${count} layer(s)`);
    return count;
  }
  if (action === 'LAYCUR') {
    if (!selected.length) {
      coordinator._ctx?.setViewerStatus?.('LAYCUR: Select an entity first', 'idle');
      return null;
    }
    const layer = setCurrentLayerFromEntity(session, selected[0]);
    coordinator.layerManager?.refresh?.();
    coordinator._syncLayerPill?.();
    coordinator._ctx?.setViewerStatus?.(`LAYCUR: active layer set to '${layer}'`, 'ok');
    return layer;
  }
  return false;
}
