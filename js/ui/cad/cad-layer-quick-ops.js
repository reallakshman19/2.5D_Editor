import {nativeCopySource} from '../../../core/commands/cad/edit-commands/native-copy-source.js';
import {submitWorkspaceCommand,finishWorkspaceAction,committedWorkspaceCommand,createdWorkspaceEntities,sameSelection} from './native-workspace-action.js';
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
  CopyEntitiesCommand,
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

export function runLayerStateUpdates(document, session, updates = [], description = null, options = {}) {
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
    return finishWorkspaceAction(submitWorkspaceCommand(session,cmd,options),()=>true);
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

export function isolateLayers(document, layerNames = [], session = null, options = {}) {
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
    const wasVisible = !layer.off;
    if (wasVisible !== keep || (keep && layer.frozen)) updates.push({ layerName: layer.name, visible: keep, ...(keep && layer.frozen ? { frozen: false } : {}) });
  }
  return finishWorkspaceAction(runLayerStateUpdates(document, session, updates, `Isolate layer(s)`,options),()=>{
  if (session && firstKept && !keepSet.has(String(session.activeLayer || '0').trim().toUpperCase())) {
    session.setActiveLayer?.(firstKept);
  }
  return { visibleLayers: [...keepSet], changed: updates.length };});
}

export function turnOffLayers(document, layerNames = [], session = null, options = {}) {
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
      const wasVisible = !layer.off;
      if (wasVisible) updates.push({ layerName: layer.name, visible: false });
    } else if (!fallbackVisible && !layer.frozen && !layer.off) {
      fallbackVisible = layer.name;
    }
  }
  return finishWorkspaceAction(runLayerStateUpdates(document, session, updates, `Turn off layer(s)`,options),()=>{
  if (session && offSet.has(String(session.activeLayer || '0').trim().toUpperCase())) {
    if (fallbackVisible) session.setActiveLayer?.(fallbackVisible);
    else if (!offSet.has('0') && hasDocumentLayerOrImplicit(session.document, '0')) session.setActiveLayer?.('0');
  }
  return { turnedOff: [...offSet], changed: updates.length };});
}

export function turnAllLayersOn(document, session = null, options = {}) {
  if (!document) return { count: 0 };
  const entries = collectDocumentLayerEntries(document);
  const updates = entries
    .filter((l) => document.getLayer(l.name) && (l.off || l.frozen))
    .map((l) => ({ layerName: l.name, visible: true, frozen: false }));
  return finishWorkspaceAction(runLayerStateUpdates(document, session, updates, 'Turn all layers on',options),()=>({count:entries.length}));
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
  return finishWorkspaceAction(submitWorkspaceCommand(session,cmd),res=>{
    const committed=committedWorkspaceCommand(session,cmd);
    coordinator._ctx?.renderer?.renderCadModel?.(res.renderModel,{autoFit:false});
    const nextSel=createdWorkspaceEntities(session,res);
    if(sameSelection(session,ids)||!session.selectionManager.count)coordinator._applySelection?.(nextSel,`BLOCK '${committed.createdBlock.name}' created (${ids.length} entities)`);
    return committed.createdBlock;
  },error=>{coordinator._ctx?.setViewerStatus?.(error.message,'error');return null;});
}

export function cutSelectionOp(coordinator) {
  if (!coordinator?.hasDocument?.()) return false;
  const ids = (coordinator.session?.selectionManager?.getIds?.() || []).filter((id) => coordinator.session.getEntity(id));
  if (!ids.length) {
    coordinator._ctx?.setViewerStatus?.('CUT: Select entities first (Ctrl+X)', 'idle');
    return false;
  }
  const session=coordinator.session,doc=session.document;
  const retained=[],eligible=[],clones=[];
  for(const id of ids){const ent=session.getEntity(id);try{
    new CopyEntitiesCommand([id],0,0,0).validate(doc);
    const source=nativeCopySource(doc,ent);
    clones.push({type:ent.type,layerId:ent.layerId,space:ent.space,layoutId:ent.layoutId,ownerHandle:ent.ownerHandle,style:cloneNativeValue(ent.style),geometry:cloneNativeValue(ent.geometry),attributes:cloneNativeValue(ent.attributes),nativeCopySource:source});eligible.push(id);
  }catch(error){retained.push({id,reason:error.message});}}
  if(!eligible.length){coordinator._ctx?.setViewerStatus?.('CUT retained original native records: '+retained.map(r=>r.reason).join('; ')+'; use MOVE instead','active');return false;}
  const cmd=new DeleteEntitiesCommand(eligible);
  return finishWorkspaceAction(submitWorkspaceCommand(session,cmd),res=>{
    coordinator._clipboardIds=[];coordinator._clipboardCutSnapshots=clones;coordinator._clipboardDocumentId=doc.id;coordinator._pasteCount=0;
    coordinator._ctx?.renderer?.renderCadModel?.(res.renderModel,{autoFit:false});
    const remaining=session.selectionManager.getIds().map(id=>session.getEntity(id)).filter(Boolean);
    coordinator._applySelection?.(remaining,`Cut ${eligible.length} entity(s) to clipboard${retained.length?`; retained ${retained.length} native owner/opaque records`:''}`);
    return true;
  },error=>{coordinator._ctx?.setViewerStatus?.(error.message,'error');return false;});
}

export function pasteCutSnapshotsOp(coordinator) {
  const snaps = coordinator?._clipboardCutSnapshots;
  if (!coordinator?.hasDocument?.() || !Array.isArray(snaps) || !snaps.length) return false;
  const session=coordinator.session;if(coordinator._clipboardDocumentId!==session.document.id){coordinator._ctx?.setViewerStatus?.('Clipboard belongs to another native source; original clipboard retained','active');return false;}
  const count=coordinator._pasteCount+1,offset=count*250,selection=session.selectionManager.getIds();
  const clones = snaps.map((snap) => {
    const ent = new DxfEntity({
      type: snap.type,
      layerId: snap.layerId,
      space: snap.space || 'model',layoutId:snap.layoutId,ownerHandle:snap.ownerHandle,
      style: cloneNativeValue(snap.style || {}),
      geometry: cloneNativeValue(snap.geometry || {}),
      attributes: cloneNativeValue(snap.attributes || {}),
      state: { generated: true, modified: true },
    });
    applyTranslation(ent, offset, offset, 0);
    return ent;
  });
  const commands=clones.map((c,i)=>new AddEntityCommand(c,{nativeCopySource:snaps[i].nativeCopySource}));
  const cmd=commands.length===1?commands[0]:new CompositeCadCommand(commands,'PASTE_CUT','Paste cut entities');
  return finishWorkspaceAction(submitWorkspaceCommand(session,cmd),res=>{coordinator._pasteCount=count;const created=createdWorkspaceEntities(session,res);coordinator._ctx?.renderer?.renderCadModel?.(res.renderModel,{autoFit:false});if(sameSelection(session,selection))coordinator._applySelection?.(created,`Pasted ${created.length} cut entity(s)`);return created;},error=>{coordinator._ctx?.setViewerStatus?.(error.message,'error');return false;});
}

export function runQuickLayerActionOp(coordinator, action) {
  const session = coordinator?.session;
  const doc = session?.document;
  if (!doc) return false;
  const selIds = session.selectionManager?.getIds?.() || [];
  const selected = selIds.map((id) => session.getEntity(id)).filter((e) => e && !e.state?.deleted);

  if (action === 'LAYISO') {
    const layers = selected.length ? [...new Set(selected.map((e) => e.layerId || '0'))] : [session.activeLayer || '0'];
    return finishWorkspaceAction(isolateLayers(doc,layers,session),()=>{syncSessionRenderAfterLayerOp(coordinator,`LAYISO: isolated ${layers.join(', ')}`);return layers;});
  }
  if (action === 'LAYOFF') {
    const layers = selected.length ? [...new Set(selected.map((e) => e.layerId || '0'))] : [session.activeLayer || '0'];
    return finishWorkspaceAction(turnOffLayers(doc,layers,session),()=>{syncSessionRenderAfterLayerOp(coordinator,`LAYOFF: turned off ${layers.join(', ')}`);return layers;});
  }
  if (action === 'LAYON') {
    return finishWorkspaceAction(turnAllLayersOn(doc,session),({count})=>{syncSessionRenderAfterLayerOp(coordinator,`LAYON: turned on ${count} layer(s)`);return count;});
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
