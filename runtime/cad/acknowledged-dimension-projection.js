import { DxfRenderAdapter } from '../../formats/dxf/render/dxf-render-adapter.js';
import { RenderModel } from '../../formats/dxf/render/dxf-geometry-sampler.js';

const axes = ['x', 'y', 'z'];
const layerKey = value => String(value || '0').trim().toUpperCase();
const project = (document, entity) => DxfRenderAdapter.buildRenderModel(
  Object.assign(Object.create(document), { entities: [entity] }),
);

/** Replace the one dimension occurrence while retaining all unrelated projection objects. */
export function projectAcknowledgedDimension(authority, edit) {
  const cache = authority._renderCache, prior = cache?.model;
  const { entity, root, staged } = edit;
  if (!prior || cache.canonical !== true || cache.revision !== authority.document.revision) return null;
  const previous = prior.getPrimitivesForEntity(entity.id);
  const first = prior.primitives.indexOf(previous[0]);
  if (first < 0 || previous.some((p, i) => prior.primitives[first + i] !== p)) return null;

  const oldRoot = project(authority.document, entity), newRoot = project(staged, root);
  if (oldRoot.diagnostics.length || newRoot.diagnostics.length ||
    oldRoot.primitives.length !== previous.length || oldRoot.primitives.some((p, i) => p.id !== previous[i].id) ||
    !newRoot.primitives.length || newRoot.primitives.some(p => p.sourceEntityId !== entity.id || p.unbounded)) return null;

  const primitives = prior.primitives.slice();
  primitives.splice(first, previous.length, ...newRoot.primitives);
  const primitivesByEntityId = new Map(prior.primitivesByEntityId).set(entity.id, newRoot.primitives);
  const primitivesByLayer = new Map(prior.primitivesByLayer);
  const changedLayers = new Map([...previous, ...newRoot.primitives].map(p => [layerKey(p.layer), []]));
  for (const p of primitives) changedLayers.get(layerKey(p.layer))?.push(p);
  for (const [layer, rows] of changedLayers) {
    if (rows.length) primitivesByLayer.set(layer, rows);
    else primitivesByLayer.delete(layer);
  }

  const stats = {};
  for (const key of Object.keys(prior.stats)) stats[key] = prior.stats[key] - oldRoot.stats[key] + newRoot.stats[key];
  const layers = prior.layers.map(layer => {
    const changed = changedLayers.get(layerKey(layer.name));
    return changed ? { ...layer, primitiveCount: changed.length } : layer;
  });
  const model = new RenderModel({
    sourceDocument: { ...prior.sourceDocument, revision: staged.revision, blockCount: staged.blocks.size },
    bounds: prior.bounds, primitives, primitivesByEntityId, primitivesByLayer, stats, layers, diagnostics: prior.diagnostics,
  });
  // Only recompute other extents if the old picture supplied an extreme that
  // moved inward. Unbounded construction lines then require a full reclip.
  const contracts = axes.some(k => (oldRoot.bounds.min[k] === prior.bounds.min[k] && newRoot.bounds.min[k] > prior.bounds.min[k]) ||
    (oldRoot.bounds.max[k] === prior.bounds.max[k] && newRoot.bounds.max[k] < prior.bounds.max[k]));
  const expands = axes.some(k => newRoot.bounds.min[k] < prior.bounds.min[k] || newRoot.bounds.max[k] > prior.bounds.max[k]);
  if (contracts || expands) {
    if (prior.primitives.some(p => p.unbounded)) return null;
    if (contracts) model.recomputeBounds();
    else {
      const min = {}, max = {}, size = {}, center = {};
      for (const k of axes) {
        min[k] = Math.min(prior.bounds.min[k], newRoot.bounds.min[k]);
        max[k] = Math.max(prior.bounds.max[k], newRoot.bounds.max[k]);
        size[k] = max[k] - min[k];
        center[k] = (max[k] + min[k]) / 2;
      }
      model.bounds = { min, max, size, center };
    }
  }
  return model;
}
