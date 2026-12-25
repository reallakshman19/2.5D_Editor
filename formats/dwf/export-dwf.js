// The second way to a DWF file: shapes made again from UXML by the rules of a schema, with a report of what the
// schema does not know. The first way, with the solids of the 3D view, is write-dwf.js. Runs in a worker.
import {
  DEFAULT_UXML_SCHEMA_MAPPING,
  EXPORTER_VERSION,
  HSF_SPEC,
  compileUxmlWithSchemaMapping,
  exportSceneToDwf,
  parseUxml,
} from './dwf3d-kernel.js';
import { namesOnce } from './solid-scene.js';

export { DEFAULT_UXML_SCHEMA_MAPPING, EXPORTER_VERSION };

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

/** `options.only`: IDs of the parts to take; without it, all of them. */
export function exportDwf3dFromUxml(uxmlOrModel, options = {}) {
  const title = String(options.title || 'model');
  const normalizedModel = normalizeUxmlForDwf(uxmlOrModel);
  if (options.only) {
    const only = new Set(options.only);
    normalizedModel.components = normalizedModel.components.filter(c => only.has(c.id));
    if (!normalizedModel.components.length) throw new Error('None of the picked parts is in the UXML of this model.');
  }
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
      warnings.push('The detailed shape of a valve is not closed, so all valves have the simple shape.');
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

  namesOnce(compiled.scene.root);
  const up = { identity: 'Z', zUpToYUp: 'Y' }[compiled.orientationApplied?.preset];
  if (up) compiled.scene.root.properties = [...(compiled.scene.root.properties || []), { category: 'Model', entries: [{ key: 'UpAxis', value: up }] }];
  const bytes = exportSceneToDwf(compiled.scene, exportOpts, HSF_SPEC);
  return {
    bytes,
    schemaName: compiled.schemaName,
    scene: compiled.scene,
    orientationApplied: compiled.orientationApplied,
    reconciliation: compiled.reconciliation,
    svgSchematic: compiled.svgSchematic,
    warnings,
  };
}
