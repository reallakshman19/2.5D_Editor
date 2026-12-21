import { DxfHandleRegistry } from '../model/dxf-handle-registry.js';

// Reserved by the engineering project envelope in the OBJECTS section.
export const PROJECT_DICTIONARY_HANDLE = 'F0000000';
export const PROJECT_RECORD_HANDLE = 'F0000001';

const subclasses = {
  LINE: 'AcDbLine', POINT: 'AcDbPoint', CIRCLE: 'AcDbCircle', ARC: 'AcDbCircle',
  TEXT: 'AcDbText', MTEXT: 'AcDbMText', POLYLINE: 'AcDb3dPolyline', VERTEX: 'AcDbVertex',
  ELLIPSE: 'AcDbEllipse', SPLINE: 'AcDbSpline', HATCH: 'AcDbHatch', MESH: 'AcDbSubDMesh',
  INSERT: 'AcDbBlockReference',
};
const commonCodes = new Set(['8', '6', '48', '62', '370', '420', '440']);

/** Serialize generated geometry as a modern DXF with native record ownership. */
export function writeEngineeringDrawing(entities, occurrences, warnings) {
  const handles = new DxfHandleRegistry();
  const layers = new Set(['0']);
  let dashed = false;
  for (const tags of [entities, ...occurrences.map(block => block.entities)]) {
    for (let i = 0; i < tags.length; i += 2) {
      if (tags[i] === '8') layers.add(tags[i + 1]);
      if (tags[i] === '6' && tags[i + 1] === 'R03_DASHED') dashed = true;
    }
  }
  const layerNames = exportLayerNames(layers, warnings);
  const model = { name: '*Model_Space', entities: [] };
  const paper = { name: '*Paper_Space', entities: [] };
  const blocks = [model, paper, ...occurrences].map(block => ({ ...block, handle: handles.allocate() }));
  const lines = ['0', 'SECTION', '2', 'HEADER',
    '9', '$ACADVER', '1', 'AC1027', '9', '$INSUNITS', '70', '4', '9', '$HANDSEED', '5'];
  const seedIndex = lines.length;
  lines.push('', '0', 'ENDSEC', '0', 'SECTION', '2', 'TABLES');

  const table = (name, size, records) => {
    const handle = handles.allocate();
    lines.push('0', 'TABLE', '2', name, '5', handle, '330', '0', '100', 'AcDbSymbolTable', '70', size);
    records((subclass, tags, recordHandle = handles.allocate()) => {
      lines.push('0', name, '5', recordHandle, '330', handle,
        '100', 'AcDbSymbolTableRecord', '100', subclass, ...tags);
    });
    lines.push('0', 'ENDTAB');
  };

  table('LTYPE', dashed ? 4 : 3, record => {
    for (const [name, description] of [['BYBLOCK', ''], ['BYLAYER', ''], ['CONTINUOUS', 'Solid line']]) {
      record('AcDbLinetypeTableRecord', ['2', name, '70', '0', '3', description, '72', '65', '73', '0', '40', '0']);
    }
    if (dashed) record('AcDbLinetypeTableRecord', ['2', 'R03_DASHED', '70', '0', '3', 'Guide dash 100 gap 50 mm',
      '72', '65', '73', '2', '40', '150', '49', '100', '74', '0', '49', '-50', '74', '0']);
  });
  table('LAYER', layerNames.size, record => {
    for (const name of layerNames.values()) {
      record('AcDbLayerTableRecord', ['2', name, '70', '0', '62', '7', '6', 'CONTINUOUS']);
    }
  });
  table('STYLE', 1, record => record('AcDbTextStyleTableRecord', ['2', 'STANDARD', '70', '0',
    '40', '0', '41', '1', '50', '0', '71', '0', '42', '2.5', '3', 'txt', '4', '']));
  table('APPID', 1, record => record('AcDbRegAppTableRecord', ['2', 'ACAD', '70', '0']));
  table('BLOCK_RECORD', blocks.length, record => {
    for (const { name, handle } of blocks) {
      record('AcDbBlockTableRecord', ['2', name, '70', '0', '280', '1', '281', '0'], handle);
    }
  });

  lines.push('0', 'ENDSEC', '0', 'SECTION', '2', 'BLOCKS');
  for (const { name, handle, entities: body } of blocks) {
    lines.push('0', 'BLOCK', '5', handles.allocate(), '330', handle, '100', 'AcDbEntity',
      '8', '0', '100', 'AcDbBlockBegin', '2', name, '70', '0', '10', '0', '20', '0', '30', '0', '3', name, '1', '');
    writeEntities(body, handle);
    lines.push('0', 'ENDBLK', '5', handles.allocate(), '330', handle,
      '100', 'AcDbEntity', '8', '0', '100', 'AcDbBlockEnd');
  }
  lines.push('0', 'ENDSEC', '0', 'SECTION', '2', 'ENTITIES');
  writeEntities(entities, blocks[0].handle);
  lines.push('0', 'ENDSEC', '0', 'EOF', '');
  handles.register(PROJECT_RECORD_HANDLE);
  lines[seedIndex] = handles.handseed;
  return lines.join('\n');

  function writeEntities(tags, owner) {
    let polyline = null;
    for (let i = 0; i < tags.length;) {
      const type = tags[i + 1], handle = handles.allocate();
      const subclass = subclasses[type];
      if (tags[i] !== '0' || (!subclass && type !== 'SEQEND')) throw Error('Unsupported engineering DXF entity: ' + type);
      lines.push('0', type, '5', handle, '330', polyline ?? owner, '100', 'AcDbEntity');
      i += 2;
      while (commonCodes.has(tags[i])) {
        const [code, value] = [tags[i], tags[i + 1]];
        lines.push(code, code === '8' ? layerNames.get(value) : value);
        i += 2;
      }
      if (subclass) lines.push('100', subclass);
      if (type === 'POLYLINE') {
        polyline = handle;
        lines.push('66', '1', '10', '0', '20', '0', '30', '0');
      } else if (type === 'VERTEX') {
        lines.push('100', 'AcDb3dPolylineVertex');
      } else if (type === 'SEQEND') {
        polyline = null;
      }
      // Angle groups belong to AcDbArc, after the AcDbCircle extrusion.
      const subclassTail = [];
      while (i < tags.length && tags[i] !== '0') {
        const code = tags[i];
        const target = (type === 'ARC' && (code === '50' || code === '51')) ||
          (type === 'TEXT' && code === '73') ? subclassTail : lines;
        target.push(code, tags[i + 1]);
        i += 2;
      }
      if (type === 'ARC') lines.push('100', 'AcDbArc', ...subclassTail);
      if (type === 'TEXT') lines.push('100', 'AcDbText', ...subclassTail);
    }
  }
}

function exportLayerNames(layers, warnings) {
  const names = new Map(), used = new Set();
  const candidates = Array.from(layers, layer => {
    const clean = layer.replace(/[<>/\\":;?,*|='\x00-\x1f\x7f]/g, '_').trim();
    return [layer, (clean.slice(0, 255).replace(/[\uD800-\uDBFF]$/, '').trimEnd() || '_')];
  });
  // Give valid names priority over aliases that would otherwise collide.
  for (const [layer, clean] of candidates) {
    const key = clean.toUpperCase();
    if (layer === clean && !used.has(key)) {
      names.set(layer, clean);
      used.add(key);
    }
  }
  for (const [layer, clean] of candidates) {
    if (names.has(layer)) continue;
    let candidate = clean;
    for (let n = 2; used.has(candidate.toUpperCase()); n++) {
      const suffix = '_' + n;
      candidate = clean.slice(0, 255 - suffix.length).replace(/[\uD800-\uDBFF]$/, '') + suffix;
    }
    used.add(candidate.toUpperCase());
    names.set(layer, candidate);
    warnings.push('DXF layer ' + JSON.stringify(layer) + ' exported as ' + JSON.stringify(candidate));
  }
  return names;
}
