// Pure browser/Node ESM facade over dwf3d-kernel.js (DWF 6.0 / W3D + reconciliation).
import {
  DEFAULT_UXML_SCHEMA_MAPPING,
  EXPORTER_VERSION,
  HSF_SPEC,
  buildSceneFromGenericJson,
  compileUxmlWithSchemaMapping,
  exportSceneToDwf,
  parseUxml,
} from './dwf3d-kernel.js';
import { serializeEngineeringExport } from '../engineering/export-snapshot.js';

export { DEFAULT_UXML_SCHEMA_MAPPING, EXPORTER_VERSION };

export function sanitizeDwfFilename(rawName, fallback = 'model') {
  const base = String(rawName || fallback)
    .trim()
    .replace(/\.[a-z0-9]{1,12}$/i, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return `${base || fallback}.dwf`;
}

export function normalizeUxmlForDwf(uxmlOrModel) {
  const parsed = typeof uxmlOrModel === 'string' ? parseUxml(uxmlOrModel) : structuredClone(uxmlOrModel);
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('UXML model is empty or invalid');
  }
  const components = Array.isArray(parsed.components)
    ? parsed.components.map((comp) => {
        const type = String(comp?.type || comp?.normalizedType || '').trim();
        const normType = String(comp?.normalizedType || type).trim();
        const norm = comp?.normalized && typeof comp.normalized === 'object' ? comp.normalized : {};
        return {
          ...comp,
          type,
          normalizedType: normType,
          pipelineRef: typeof comp?.pipelineRef === 'string' ? comp.pipelineRef : '',
          lineKey: typeof comp?.lineKey === 'string' ? comp.lineKey : '',
          refNo: typeof comp?.refNo === 'string' ? comp.refNo : '',
          seqNo: typeof comp?.seqNo === 'string' ? comp.seqNo : '',
          name: typeof comp?.name === 'string' ? comp.name : String(comp?.id || ''),
          boreUnit: comp?.boreUnit || 'MM',
          sizeRaw: typeof comp?.sizeRaw === 'string' ? comp.sizeRaw : '',
          skey: typeof comp?.skey === 'string' ? comp.skey : '',
          ca: comp?.ca && typeof comp.ca === 'object' ? comp.ca : {},
          rawAttributes: comp?.rawAttributes && typeof comp.rawAttributes === 'object' ? comp.rawAttributes : {},
          normalized: {
            type: norm.type || normType,
            subtype: norm.subtype || '',
            nps: norm.nps || '',
            dn: norm.dn || '',
            schedule: norm.schedule || '',
            classRating: norm.classRating || '',
            facing: norm.facing || '',
            endType: norm.endType || '',
            supportKind: norm.supportKind || '',
          },
          derived: {
            ...(comp?.derived && typeof comp.derived === 'object' ? comp.derived : {}),
            engineeringGeometry: comp?.derived?.engineeringGeometry || {},
            engineeringAttributes:
              comp?.derived?.engineeringAttributes ||
              (comp?.rawAttributes && typeof comp.rawAttributes === 'object' ? comp.rawAttributes : {}),
          },
          anchorIds: Array.isArray(comp?.anchorIds) ? comp.anchorIds : [],
          portIds: Array.isArray(comp?.portIds) ? comp.portIds : [],
          segmentIds: Array.isArray(comp?.segmentIds) ? comp.segmentIds : [],
        };
      })
    : [];
  return { ...parsed, components };
}

function isWatertightAuditError(err) {
  return /failed watertight audit/i.test(String(err?.message || ''));
}

function summarizeUnexportedError(reconciliation) {
  const unexported = reconciliation?.unexportedItems || [];
  if (!unexported.length) {
    return 'Scene contains zero exportable 3D geometry instances.';
  }
  const sample = unexported
    .slice(0, 4)
    .map((u) => `${u.sourceName || u.sourceId} (${u.reasonCode || u.detail})`)
    .join('; ');
  const extra = unexported.length > 4 ? ` (+${unexported.length - 4} more)` : '';
  return `No 3D geometry could be exported (${unexported.length} item(s) unexported: ${sample}${extra}).`;
}

export function buildScopedEngineeringModel(model, selectionIds = []) {
  if (!model || typeof model !== 'object') return model;
  const rawSet = new Set((selectionIds || []).filter(Boolean).map(String));
  if (!rawSet.size) return model;

  const selectedRouteIds = new Set();
  const selectedSegmentIds = new Set();
  const selectedSubIds = new Set();
  for (const id of rawSet) {
    if (id.startsWith('route:')) {
      const parts = id.split(':');
      if (parts[1]) selectedRouteIds.add(parts[1]);
      if (parts[2] === 'seg' && parts[3]) selectedSegmentIds.add(parts[3]);
      else if (parts[3]) selectedSubIds.add(parts[3]);
    } else {
      selectedRouteIds.add(id);
      selectedSubIds.add(id);
    }
  }

  const routes = (model.routes || []).filter(
    (r) =>
      selectedRouteIds.has(r.id) ||
      (r.segments || []).some((s) => selectedSegmentIds.has(s.id) || selectedSubIds.has(s.id)) ||
      (r.supports || []).some((s) => selectedSubIds.has(s.id)) ||
      (r.valves || []).some((s) => selectedSubIds.has(s.id)) ||
      (r.flanges || []).some((s) => selectedSubIds.has(s.id))
  );
  const components = (model.components || []).filter((c) => rawSet.has(c.id) || selectedSubIds.has(c.id));
  const guides = (model.guides || []).filter((g) => rawSet.has(g.id) || selectedSubIds.has(g.id));

  if (!routes.length && !components.length && !guides.length) return model;
  return { ...model, routes, components, guides };
}

export function exportDwf3dFromUxml(uxmlOrModel, options = {}) {
  const title = String(options.title || 'model').replace(/\.[a-z0-9]{1,8}$/i, '') || 'model';
  const normalizedModel = normalizeUxmlForDwf(uxmlOrModel);
  const compileBase = {
    title,
    ...(options.customSchema ? { customSchema: options.customSchema } : {}),
    ...(options.supportRenderMode ? { supportRenderMode: options.supportRenderMode } : {}),
    ...(options.detailTier ? { detailTier: options.detailTier } : {}),
    ...(options.orientation ? { orientation: options.orientation } : {}),
    ...(options.treeHoverLabels ? { treeHoverLabels: options.treeHoverLabels } : {}),
    ...(options.maxChordErrorMm ? { maxChordErrorMm: options.maxChordErrorMm } : {}),
  };

  const warnings = [];
  let compiled;
  try {
    compiled = compileUxmlWithSchemaMapping(normalizedModel, compileBase);
  } catch (err) {
    const requestedTier = options.detailTier || 'engineering_3d';
    if (requestedTier !== 'compact_5p' && isWatertightAuditError(err)) {
      compiled = compileUxmlWithSchemaMapping(normalizedModel, { ...compileBase, detailTier: 'compact_5p' });
      warnings.push('Used compact 5-primitive valve geometry after operator watertight overlap check.');
    } else {
      throw err;
    }
  }

  const protoCount =
    compiled?.scene?.prototypes instanceof Map
      ? compiled.scene.prototypes.size
      : Array.isArray(compiled?.scene?.prototypes)
        ? compiled.scene.prototypes.length
        : Object.keys(compiled?.scene?.prototypes || {}).length;
  if (!protoCount) {
    throw new Error(summarizeUnexportedError(compiled?.reconciliation));
  }

  const exportOpts = {
    includeThumbnail: options.includeThumbnail ?? true,
    include2dSheet: options.include2dSheet ?? false,
    ...(options.guidSeed ? { guidSeed: options.guidSeed } : {}),
    ...(options.deterministicTimestampUtc ? { deterministicTimestampUtc: options.deterministicTimestampUtc } : {}),
    ...(options.useInstancing !== undefined ? { useInstancing: options.useInstancing } : {}),
    ...(options.autoPrecisionShift !== undefined ? { autoPrecisionShift: options.autoPrecisionShift } : {}),
    ...(options.precisionShiftThresholdMm !== undefined ? { precisionShiftThresholdMm: options.precisionShiftThresholdMm } : {}),
  };

  const bytes = exportSceneToDwf(compiled.scene, exportOpts, HSF_SPEC);
  return {
    bytes,
    filename: sanitizeDwfFilename(options.filename || title),
    mime: 'model/vnd.dwf',
    schemaName: compiled.schemaName,
    scene: compiled.scene,
    orientationApplied: compiled.orientationApplied,
    reconciliation: compiled.reconciliation,
    svgSchematic: compiled.svgSchematic,
    warnings,
  };
}

function addStrokeNode(nodes, id, layer, p0, p1, radiusMm = 10) {
  const z0 = p0.z ?? 0, z1 = p1.z ?? 0;
  const dx = p1.x - p0.x, dy = p1.y - p0.y, dz = z1 - z0;
  const len = Math.hypot(dx, dy, dz);
  if (len <= 1e-3) return;
  nodes.push({
    id,
    name: id,
    layer: layer || 'CAD',
    geometry: {
      kind: 'cylinder',
      p0: [p0.x, p0.y, z0],
      p1: [p1.x, p1.y, z1],
      radiusMm,
    },
    material: { color: [0.38, 0.72, 0.96], opacity: 1 },
    properties: [
      {
        category: 'Identity',
        entries: [
          { key: 'EntityType', value: 'CAD_STROKE' },
          { key: 'Layer', value: layer || '0' },
        ],
      },
    ],
  });
}

export function cadDocumentToGenericScene(cadDoc, title = 'CAD Drawing') {
  const entities = Array.isArray(cadDoc?.entities) ? cadDoc.entities : [];
  const nodes = [];
  let seq = 0;
  for (const ent of entities) {
    const layer = ent?.layer || '0';
    const idPrefix = ent?.id || `cad_${++seq}`;
    const kind = String(ent?.type || '').toUpperCase();
    if (kind === 'LINE' && ent.p1 && ent.p2) {
      addStrokeNode(nodes, `${idPrefix}`, layer, ent.p1, ent.p2);
    } else if ((kind === 'LWPOLYLINE' || kind === 'POLYLINE') && Array.isArray(ent.points) && ent.points.length >= 2) {
      const pts = ent.points;
      const count = ent.closed ? pts.length : pts.length - 1;
      for (let i = 0; i < count; i++) {
        addStrokeNode(nodes, `${idPrefix}_seg_${i + 1}`, layer, pts[i], pts[(i + 1) % pts.length]);
      }
    } else if ((kind === 'RECT' || kind === 'RECTANGLE') && ent.min && ent.max) {
      const z = ent.z ?? 0;
      const corners = [
        { x: ent.min.x, y: ent.min.y, z },
        { x: ent.max.x, y: ent.min.y, z },
        { x: ent.max.x, y: ent.max.y, z },
        { x: ent.min.x, y: ent.max.y, z },
      ];
      for (let i = 0; i < 4; i++) addStrokeNode(nodes, `${idPrefix}_e_${i + 1}`, layer, corners[i], corners[(i + 1) % 4]);
    } else if (kind === 'CIRCLE' && ent.center && Number(ent.radius) > 0) {
      const segs = 24, r = Number(ent.radius), z = ent.center.z ?? 0;
      for (let i = 0; i < segs; i++) {
        const a0 = (2 * Math.PI * i) / segs, a1 = (2 * Math.PI * (i + 1)) / segs;
        addStrokeNode(
          nodes,
          `${idPrefix}_arc_${i + 1}`,
          layer,
          { x: ent.center.x + r * Math.cos(a0), y: ent.center.y + r * Math.sin(a0), z },
          { x: ent.center.x + r * Math.cos(a1), y: ent.center.y + r * Math.sin(a1), z }
        );
      }
    }
  }
  return { schemaVersion: 'generic-scene-v1', title, units: 'millimeters', nodes };
}

export function exportDwf3dFromEditorState(ctx = {}, options = {}) {
  const model = ctx.model || null;
  const cadDoc = ctx.cadDoc || null;
  const sourceName = String(options.title || ctx.sourceName || 'model').replace(/\.[a-z0-9]{1,8}$/i, '') || 'model';
  const hasEngineModel = Boolean(model?.routes?.length || model?.components?.length || model?.guides?.length);

  if (hasEngineModel) {
    const useSel = options.scope === 'selection' && Array.isArray(ctx.selectionIds) && ctx.selectionIds.length > 0;
    const scoped = useSel ? buildScopedEngineeringModel(model, ctx.selectionIds) : model;
    const uxml = serializeEngineeringExport('uxml', { model: scoped });
    const res = exportDwf3dFromUxml(uxml.text, { ...options, title: sourceName });
    if (Array.isArray(uxml.warnings) && uxml.warnings.length) {
      res.warnings = [...res.warnings, ...uxml.warnings];
    }
    return res;
  }

  if (ctx.bridge?.prepareModelUXML && ctx.bridge?.cegToUxmlXml) {
    const prep = ctx.bridge.prepareModelUXML({
      cegGraph: ctx.cegGraph || null,
      cadDoc,
      sourceName,
      sceneComponents: ctx.sceneComponents || [],
    });
    if (prep?.ok && prep.graph) {
      const xmlText = ctx.bridge.cegToUxmlXml(prep.graph);
      const res = exportDwf3dFromUxml(xmlText, { ...options, title: sourceName });
      if (prep.message) res.warnings.push(prep.message);
      return res;
    }
  }

  if (cadDoc?.entities?.length) {
    const genericDoc = cadDocumentToGenericScene(cadDoc, sourceName);
    if (!genericDoc.nodes.length) {
      throw new Error('Active CAD drawing contains no exportable wireframe/solid geometry.');
    }
    const scene = buildSceneFromGenericJson(genericDoc);
    const bytes = exportSceneToDwf(
      scene,
      {
        includeThumbnail: options.includeThumbnail ?? true,
        include2dSheet: options.include2dSheet ?? false,
      },
      HSF_SPEC
    );
    return {
      bytes,
      filename: sanitizeDwfFilename(options.filename || sourceName),
      mime: 'model/vnd.dwf',
      schemaName: 'generic-scene-v1 (CAD)',
      scene,
      orientationApplied: { preset: 'identity', isIdentity: true },
      reconciliation: {
        summary: {
          sourceComponentCount: cadDoc.entities.length,
          exportedSourceCount: cadDoc.entities.length,
          exportedNodeCount: genericDoc.nodes.length,
          unexportedCount: 0,
          warningOnlyCount: 0,
          componentsWithFallbacksCount: genericDoc.nodes.length,
          totalFallbackCount: genericDoc.nodes.length,
        },
        fallbackUsages: [
          {
            sourceId: 'CAD_DOCUMENT',
            sourceName: 'Native CAD',
            sourceCategory: 'CAD_STROKE',
            parameterName: 'profileRadiusMm',
            resolvedValue: '10 mm radius cylinder',
            reason: '2D CAD entities converted to 20 mm diameter 3D wireframe solids.',
          },
        ],
        unexportedItems: [],
      },
      svgSchematic: '',
      warnings: ['Native 2D CAD entities projected as 3D wireframe solids; use Export DXF for editable 2D drafting entities.'],
    };
  }

  throw new Error('Export DWF needs an engineering model, imported UXML/PCF, or active CAD drawing first.');
}
