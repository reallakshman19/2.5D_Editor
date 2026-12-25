import { collectNativeInboundHandles, hasNativeInboundReference } from '../../formats/dxf/model/native-reference-index.js';
import { externalEndpointAnchors } from '../../core/geometry/ocr-reconstruct/document-topology-context.js';
import { preserveNativeSource } from '../../core/geometry/ocr-reconstruct/native-source-policy.js';
import { retainNativeStrokeAppearance } from '../../formats/dxf/model/native-linetype.js';

// Only the authoritative geometry fields needed by reconstruction cross
// the worker boundary. DXF raw tags, render primitives and history stay local.
const point = p => p ? { x: p.x, y: p.y, z: p.z } : p;

export function captureOcrRecords(entities, document = entities) {
  const inbound = collectNativeInboundHandles(document);
  const context = Array.isArray(document) ? document : document.entities;
  const eligible = [], records = [], version = document.source?.acadVersion;
  for (const e of entities) {
    if (e.state?.deleted || (e.type !== 'LINE' && e.type !== 'POINT')) continue;
    const layer = document.getLayer?.(e.layerId);
    const preserved = preserveNativeSource(e) || !!layer?.locked || !!layer?.frozen;
    const referenced = hasNativeInboundReference(e, inbound);
    const appearance = retainNativeStrokeAppearance(e, document);
    if (e.type === 'LINE' && !preserved && !referenced && !appearance) eligible.push(e);
    records.push({
      id: e.id, type: e.type, layerId: e.layerId, space: e.space, layoutId: e.layoutId, ownerHandle: e.ownerHandle,
      style: e.style ? structuredClone(e.style) : undefined,
      ocrPreserveSource: preserved, ocrReferencedSource: referenced, ocrAppearanceRetained: appearance,
      ocrContextAnchors: undefined, ocrNativeVersion: version,
      geometry: e.type === 'LINE'
        ? { start: point(e.geometry?.start), end: point(e.geometry?.end) }
        : { point: point(e.geometry?.point) },
    });
  }
  const anchored = externalEndpointAnchors(eligible, context);
  for (const record of records) record.ocrContextAnchors = anchored.get(record.id);
  return records;
}

export function ocrContext(session, scope) {
  const doc = session.document;
  return {
    doc,
    revision: doc?.revision,
    layerState: JSON.stringify((doc?.getAllLayers?.() || []).map(l => [l.name, l.locked, l.frozen, l.off, l.lineType])),
    scope,
    selection: scope === 'selection' ? JSON.stringify([...(session.selectionManager?.getIds?.() || [])].sort()) : null,
  };
}

export function sameOcrContext(a, b) {
  return !!a && !!b && a.doc === b.doc && a.revision === b.revision && a.layerState === b.layerState && a.scope === b.scope && a.selection === b.selection;
}
