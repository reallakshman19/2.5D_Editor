// UXML out of Plan Studio. A version-2 file is changed in place: with no edit it leaves exactly as it came, and an edit
// touches only its own fields and adds a ledger entry naming them. A version-1 model is written out as version 2.1.
import { DEFAULT_TEMPLATES } from './plan-standard-details.js';
import { applyPlanChoices, mergeFields } from './plan-source-edits.js';
import { computeSourceMto } from './plan-source-mto.js';
import { buildPresetDocument } from './plan-preset-document.js';
import { escapeUxmlAttr, patchUxmlSource, readUxmlData, uxmlSection } from './uxml-source-text.js';

const KNOWN = new Set(['header', 'units', 'adapter', 'gridsystem', 'sectioncatalog', 'pipelines', 'components', 'anchors', 'ports', 'segments', 'nodes', 'connectiontemplates', 'connections', 'supports', 'drawingcontract', 'holdledger', 'mtosnapshot']);
const snapshot = mto => ({ grossSteelKg: +mto.mGross.toFixed(3), rolledSteelKg: +mto.rolledMass.toFixed(3), plateSteelKg: +mto.mPl.toFixed(3), structuralBolts: mto.totalBolts, declaredLinearWeldM: +mto.linearWeldM.toFixed(3) });
const usedStandardDetails = doc => [...new Set([...doc.Supports, ...doc.Connections].map(x => x.templateId))].filter(id => id && !doc.ConnectionTemplates[id] && DEFAULT_TEMPLATES[id]).map(id => DEFAULT_TEMPLATES[id]);

function patchInPlace(state, source, mto) {
  const { doc, edits, header, records, grid } = applyPlanChoices(state, source, { header: true });
  if (!records.length) return source.source.text;
  const { text, scan, raw } = source.source, changes = [];
  if (Object.keys(header).length) changes.push({ tag: 'Header', value: mergeFields(source.Header, header) });
  if (grid) changes.push({ tag: 'GridSystem', value: { ...source.GridSystem, ...grid } });
  for (const { tag, id, fields } of edits.values()) raw[tag].forEach((value, index) => {
    if (value?.id !== id) return;
    // A frame the file did not state is written whole, so that the changed part can be read.
    const whole = fields.localFrame && !value.localFrame ? { localFrame: doc.ComponentsById[id].localFrame } : {};
    changes.push({ tag, index, value: mergeFields(mergeFields(value, whole), fields) });
  });
  // Only details that an edit brought in; a gap that was already in the file stays the file's own.
  const before = new Set([...source.Supports, ...source.Connections].map(x => x.templateId)), details = usedStandardDetails(doc).filter(t => !before.has(t.templateId));
  if (details.length) changes.push({ tag: 'ConnectionTemplates', append: details });
  const ledger = [];
  for (const r of records) {
    const index = raw.HoldLedger.findIndex(h => h?.holdId === r.holdId);
    if (index < 0) ledger.push(r); else changes.push({ tag: 'HoldLedger', index, value: r });
  }
  const section = uxmlSection(scan, 'MtoSnapshot'), stated = section && readUxmlData(section, '<MtoSnapshot>', []);
  if (stated) {
    const was = snapshot(computeSourceMto({ ...state, decisions: {} }, source)), now = snapshot(mto), changed = Object.keys(now).filter(k => Object.hasOwn(stated, k) && now[k] !== was[k]);
    if (changed.length) {
      changes.push({ tag: 'MtoSnapshot', value: { ...stated, ...Object.fromEntries(changed.map(k => [k, now[k]])) } });
      records.at(-1).affectedFields.push(...changed.map(k => `MtoSnapshot/${k}`));
    }
  }
  if (ledger.length) changes.push({ tag: 'HoldLedger', append: ledger });
  return patchUxmlSource(text, scan, changes);
}

const record = (tag, value) => `  <${tag} data='${escapeUxmlAttr(JSON.stringify(value))}'/>`;
const table = (tag, list) => (list.length ? `  <${tag}>\n${list.map(x => `    <Item data='${escapeUxmlAttr(JSON.stringify(x))}'/>`).join('\n')}\n  </${tag}>` : `  <${tag}/>`);
const tidy = o => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== undefined));

/** A whole version-2.1 document. `extra` holds sections of the source this program does not know, as they were. */
function writeDocument(doc, { header, holds, mto, adapter, extra = [] }) {
  const sections = Object.values(doc.SectionCatalog).filter(s => s.sectionId && !s.unresolved).map(tidy);
  return ['<?xml version="1.0" encoding="utf-8"?>', '<UXML schemaVersion="uxml-topology-v2.1" profile="UXML-STRUCTURAL-CAD-FULL">',
    record('Header', header), record('Units', Object.keys(doc.Units).length ? doc.Units : { coordinates: 'MM', length: 'MM', weight: 'KG' }), record('Adapter', adapter), record('GridSystem', doc.GridSystem),
    table('SectionCatalog', sections), table('Pipelines', doc.Pipelines), table('Components', doc.Components), table('Anchors', Object.values(doc.Anchors)),
    table('Ports', doc.Ports), table('Segments', doc.Segments), table('Nodes', doc.Nodes),
    table('ConnectionTemplates', [...Object.values(doc.ConnectionTemplates), ...usedStandardDetails(doc)]), table('Connections', doc.Connections), table('Supports', doc.Supports),
    record('DrawingContract', { ...doc.DrawingContract, sheets: ['SHT-01 GA', 'SHT-02 Details', 'SHT-03 MTO & Holds'] }), table('HoldLedger', holds), record('MtoSnapshot', snapshot(mto)), ...extra, '</UXML>', ''].join('\n');
}

function upgrade(state, source, meta, mto) {
  const { doc, header, records } = applyPlanChoices(state, source, { header: true }), { text, scan } = source.source;
  const stated = source.Header.axes || {}, plumb = doc.columns.filter(c => c.localFrame);
  const base = {
    ...source.Header, projectId: meta.projectId, modelId: meta.modelId,
    axes: {
      ...stated, version: 'uxml-axes/2.1', stored: { id: 'PSI116_XYZ_MM', up: '+Z', unit: 'mm', handedness: 'RIGHT_HANDED', ...stated.stored },
      // Roll is counted as in the editor: at zero, the web of a plumb member runs along model Y.
      ...(plumb.length ? { verticalZeroRollRule: { webDirAtRollZero: [0, 1, 0], majorAxisDirAtRollZero: [1, 0, 0], notationStandard: 'BS_EN_YY_MAJOR', status: 'CONFIRMED' } } : {}),
    },
  };
  const holds = [...doc.HoldLedger.filter(h => !records.some(r => r.holdId === h.holdId)), ...records];
  if (doc.inferredJoints) holds.push({ holdId: 'PLAN-STUDIO-DETAILS', category: 'CONNECTION_INTENT', status: 'PROVISIONAL_DEFAULT', description: 'The source model states no connections. Supports and Connections are Plan Studio standard details, to be confirmed.' });
  (mto.holds || []).forEach((description, i) => holds.push({ holdId: `PLAN-STUDIO-Q${i + 1}`, category: 'QUANTITY', status: 'PENDING', description }));
  const extra = scan.sections.filter(s => !KNOWN.has(s.tag.toLowerCase()) && (s.items.length || s.attributes.length || text.slice(s.openEnd, s.closeStart).trim())).map(s => `  ${text.slice(s.start, s.end)}`);
  return writeDocument(doc, { header: mergeFields(base, header), holds, mto, extra, adapter: { ...doc.Adapter, schema: 'piping-adapter/v2.1', upgradedFrom: source.schemaVersion } });
}

function writePreset(state, meta, mto) {
  const doc = buildPresetDocument(state, meta), confirmed = id => (state.decisions[id].confirmed ? 'CONFIRMED' : 'ASSUMED_HOLD');
  const header = {
    projectId: meta.projectId, modelId: meta.modelId, calcDocumentRef: meta.calcRef, createdBy: '3D Solid Plan/PlanStudio', purpose: 'parametric-sample',
    axes: {
      version: 'uxml-axes/2.1', stored: { id: 'PSI116_XYZ_MM', up: '+Z', unit: 'mm', handedness: 'RIGHT_HANDED' },
      plantTieIn: { plantNorthDegFromPlusY: meta.plantNorthDeg, originEastMm: meta.originE, originNorthMm: meta.originN, originElevMm: meta.originEL, status: confirmed('H4') },
      verticalZeroRollRule: { webDirAtRollZero: [0, 1, 0], majorAxisDirAtRollZero: [1, 0, 0], notationStandard: 'BS_EN_YY_MAJOR', status: confirmed('H5') },
    },
    datumContract: { zZeroMeaning: state.decisions.H4.value, beamElevationReference: state.decisions.H1.value === 'SHIFT_BEAMS_TO_4500_TOS' ? 'TOP_OF_STEEL' : 'CENTROID', status: confirmed('H4') },
  };
  const holds = Object.entries(state.decisions).map(([id, d]) => ({
    holdId: `PLAN-STUDIO-${id}`, category: d.cat, status: d.confirmed ? 'RESOLVED' : 'PROVISIONAL_DEFAULT', skipAllowed: true, activeValue: d.value, defaultApplied: d.fallback, ...(id === 'H2' ? { allowance: { places: mto.d4Qty } } : {}),
    description: (d.options.find(o => o.v === d.value) || d.options[0]).txt,
  }));
  return writeDocument(doc, { header, holds, mto, adapter: { schema: 'piping-adapter/v2.1', upgradedFrom: 'preset' } });
}

export function serializePlanDocToFullUxmlV21(state, loadedDoc, meta, mto) {
  if (!loadedDoc || state.sample !== 'uploaded') return writePreset(state, meta, mto);
  return loadedDoc.source.inPlace ? patchInPlace(state, loadedDoc, mto) : upgrade(state, loadedDoc, meta, mto);
}
/** True when an export would return the loaded file unchanged. */
export const isUnedited = (state, doc) => !!doc?.source.inPlace && !applyPlanChoices(state, doc, { header: true }).records.length;
