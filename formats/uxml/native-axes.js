import {AXES_VERSION, axesBlock, readAxes, UxmlAxesError} from '../../vendor/uxml-axes/uxml-axes.mjs';

const legacyWarning = 'AXES_NOT_STATED:';
const mm = /^(MM|MILLIMET(?:ER|RE)S?)$/i;
const hasOtherFields = (record, keys) => Object.keys(record).some(key => !keys.includes(key));

export function readNativeAxes(adapter) {
  const rawAxes = adapter?.header?.axes;
  // A block of another version is read as Z up only while it does not say otherwise. The version-1
  // rules below apply to every schema, because the block states its own contract.
  if (rawAxes && typeof rawAxes === 'object' && rawAxes.version !== AXES_VERSION) {
    const up = rawAxes.stored?.up;
    if (up != null && !/^\+?Z$/i.test(String(up).trim())) {
      throw new UxmlAxesError('AXES_STORED_NOT_Z_UP', `${rawAxes.version || 'unversioned axes block'} stores ${up} up`);
    }
    return {
      stated: false,
      source: rawAxes?.source || rawAxes?.plantTieIn || null,
      warning: `AXES_SCHEMA_COMPAT: UXML (${adapter?.schemaVersion || 'unspecified'}, axes ${rawAxes?.version || 'none'}) imported with warning as Z-up`,
    };
  }
  try {
    if (Object.hasOwn(adapter.header || {}, 'axes') && !rawAxes) {
      throw new UxmlAxesError('AXES_VERSION_UNKNOWN', 'empty axes block');
    }
    const axes = readAxes(adapter);
    if (axes.stated) {
      const block = adapter.header.axes, source = axes.source;
      if (typeof source.format !== 'string' || !source.format.trim() ||
          (source.plantNorth != null && (typeof source.plantNorth !== 'string' || !/^[+-][XYZ]$/.test(source.plantNorth))) ||
          hasOtherFields(block, ['version','stored','source']) ||
          hasOtherFields(block.stored, ['id','up','unit']) ||
          hasOtherFields(source, ['format','up','map','plantNorth'])) {
        throw new UxmlAxesError('AXES_HEADER_INVALID', 'invalid axes fields or source provenance');
      }
      if (!mm.test(String(adapter.units?.coordinates).trim())) {
        throw new UxmlAxesError('AXES_COORDINATE_UNIT_WRONG', 'stored coordinates must be in mm');
      }
    }
    return axes;
  } catch (error) {
    if (error.code === 'AXES_MISSING_INPUTXML') {
      throw new UxmlAxesError(error.code, 'convert the original InputXML again with a UXML axes header');
    }
    throw error;
  }
}

export function recordNativeAxes(graph, axes) {
  const document = graph.uxmlDocument;
  document.issues = document.issues.filter(issue => !String(issue).startsWith(legacyWarning));
  if (axes.warning) document.issues.push(axes.warning);
}

export function publishNativeAxes(adapter, graph) {
  // A legacy file with an unknown coordinate unit must remain visibly unqualified.
  if (!adapter.header.axes && mm.test(String(adapter.units?.coordinates).trim())) {
    const format = graph.uxmlDocument ? 'UXML without axes' :
      graph.document?.sourceFormat === 'STAGED-SJSON' ? 'Staged JSON' : 'GLB-PCF-2.5-Editor';
    adapter.header = {...adapter.header, axes: axesBlock(format, '+Z')};
  }
  return adapter;
}
