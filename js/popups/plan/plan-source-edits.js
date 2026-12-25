// The six choices of Plan Studio (H1-H6) applied to a loaded model. Until the user picks something the model stays as
// the file states it. Drawings, quantities and export all read the result of this one function.
import { rollOfWeb } from '../../../formats/uxml/steel-frame-roll.js';
import { INTENT_ONLY } from './plan-standard-details.js';
import { columnFace, endPoints, indexPlanDocument, inferStandardJoints, sectionOf } from './plan-standard-joints.js';

export const FROM_SOURCE = 'FROM_SOURCE';
export const RECORD_PREFIX = 'PLAN-STUDIO-';
const WEB = { WEB_PARALLEL_TO_X_GRID_AB: [1, 0, 0], WEB_PARALLEL_TO_Y_GRID_12: [0, 1, 0] };
const FIN = { COLUMN_FLANGE_MAJOR: ['TPL-FIN-MAJOR-3M20', 'D2A'], COLUMN_WEB_MINOR: ['TPL-EXTFIN-MINOR-3M20', 'D2B'] };
const isObject = v => v && typeof v === 'object' && !Array.isArray(v);
export const mergeFields = (base, fields) => {
  const out = { ...base };
  for (const [k, v] of Object.entries(fields)) out[k] = isObject(v) && isObject(out[k]) ? mergeFields(out[k], v) : v;
  return out;
};

/** What the user picked for a loaded model, or FROM_SOURCE. */
export function explicitChoice(state, id) {
  const d = state.decisions[id];
  return d && (d.confirmed || d.value !== d.fallback) ? d.value : FROM_SOURCE;
}
/** H2 and H3 add an allowance, not members, so an earlier choice is read back from its record in the file. */
export function allowanceChoice(state, id, doc) {
  const now = explicitChoice(state, id), kept = doc.HoldLedger.find(h => h.holdId === RECORD_PREFIX + id && h.allowance);
  return now !== FROM_SOURCE ? { value: now } : kept ? { value: kept.activeValue, places: kept.allowance.places } : { value: FROM_SOURCE };
}

const isTurnable = c => c.type === 'STEEL-MEMBER' && c.orientation === 'VERTICAL' && c.localFrame;
const wrap = deg => { const v = ((deg + 180) % 360 + 360) % 360 - 180; return Math.abs(v + 180) < 1e-9 ? 180 : Math.round(v * 1e6) / 1e6 + 0; };

function turnColumn(doc, column, web) {
  const now = column.localFrame.webPlaneAxis;
  if (now && Math.abs(now[0] * web[1] - now[1] * web[0]) < 1e-6 && Math.abs(now[2] || 0) < 1e-6) return null;
  const ends = endPoints(doc, column), after = ends && rollOfWeb(web, ...ends);
  if (!Number.isFinite(after)) return null;
  const before = rollOfWeb(now, ...ends), axis = column.localFrame.memberAxis || [0, 0, 1], up = axis[2] < 0 ? -1 : 1;
  const rollDeg = before === null ? after : wrap(Number(column.localFrame.rollDeg || 0) + after - before);
  const fields = { localFrame: { webPlaneAxis: web, majorAxis: [web[1] * up + 0, -web[0] * up + 0, 0], rollDeg } };
  // The editor's own record of the same thing, wherever this file carries it.
  if (column.rawAttributes?.['STEEL-ROLL-DEG'] !== undefined) fields.rawAttributes = { 'STEEL-ROLL-DEG': after };
  if (column.derived?.engineeringAttributes?.['STEEL-ROLL-DEG'] !== undefined) fields.derived = { engineeringAttributes: { 'STEEL-ROLL-DEG': after } };
  return fields;
}

const leaves = (fields, path = '') => Object.entries(fields).flatMap(([k, v]) => {
  const at = path ? `${path}/${k}` : k;
  return isObject(v) && (k === 'rawAttributes' || k === 'derived' || k === 'engineeringAttributes') ? leaves(v, at) : [at];
});

/**
 * @returns {{doc:Object, edits:Map<string,{tag:string,id:string,fields:Object}>, header:Object, records:Array}}
 * `edits` are the fields to change per item, `header` the header fields, `records` one ledger entry per choice.
 */
export function applyPlanChoices(state, source, { header: withHeader = false } = {}) {
  const edits = new Map(), header = {}, records = [], choice = id => explicitChoice(state, id);
  if (['H1', 'H2', 'H3', 'H4', 'H5', 'H6'].every(id => choice(id) === FROM_SOURCE) && !withHeader && !typedForces(state)) return { doc: source, edits, header, records, grid: null };
  const doc = { ...source, Components: [...source.Components], Connections: [...source.Connections], Supports: [...source.Supports], ComponentsById: source.ComponentsById ? { ...source.ComponentsById } : {} };
  const change = (tag, item, fields, touched) => {
    const i = doc[tag].indexOf(item), key = `${tag}/${item.id}`, next = mergeFields(item, fields);
    doc[tag][i] = next;
    if (tag === 'Components') doc.ComponentsById[item.id] = next;
    edits.set(key, { tag, id: item.id, fields: mergeFields(edits.get(key)?.fields || {}, fields) });
    touched.push(...leaves(fields).map(f => `${key}/${f}`));
    return next;
  };
  const record = (id, affectedFields, note, more = {}) => {
    const d = state.decisions[id];
    records.push({ holdId: RECORD_PREFIX + id, category: d.cat, status: 'RESOLVED', activeValue: choice(id), description: (d.options.find(o => o.v === choice(id)) || {}).txt || choice(id), ...(note ? { note } : {}), ...more, affectedFields });
  };
  const joints = () => { if (doc.inferredJoints) inferStandardJoints(indexPlanDocument(doc)); else indexPlanDocument(doc); };

  if (choice('H1') !== FROM_SOURCE) {
    const touched = [];
    if (choice('H1') === 'EXTEND_COLUMNS_TO_4626') {
      for (const column of source.columns) {
        const ends = endPoints(source, column); if (!ends) continue;
        const top = ends[1].z >= ends[0].z ? 1 : 0, p = ends[top];
        const depth = Math.max(0, ...source.beams.filter(b => endPoints(source, b)?.some(q => Math.hypot(p.x - q.x, p.y - q.y) < 30 && Math.abs(p.z - q.z) < 20)).map(b => sectionOf(source, b).D_mm || 0));
        if (!depth) continue;
        const key = top ? 'endSetbackMm' : 'startSetbackMm', ends0 = column.physicalEnds || {};
        const cut = Number(ends0.cutLengthMm ?? Math.hypot(ends[1].x - ends[0].x, ends[1].y - ends[0].y, ends[1].z - ends[0].z));
        change('Components', doc.ComponentsById[column.id], { physicalEnds: { [key]: Number(ends0[key] || 0) - depth / 2, cutLengthMm: +(cut + depth / 2).toFixed(1) } }, touched);
      }
    } else if (choice('H1') === 'SHIFT_BEAMS_TO_4500_TOS') {
      for (const beam of source.beams) {
        if ((beam.localFrame?.insertionPoint || 'CENTROID') !== 'CENTROID') continue;
        const at = 'TOP-CENTRE', fields = { localFrame: { insertionPoint: at } };
        if (beam.rawAttributes?.['STEEL-INSERTION-POINT'] !== undefined) fields.rawAttributes = { 'STEEL-INSERTION-POINT': at };
        if (beam.derived?.engineeringAttributes?.['STEEL-INSERTION-POINT'] !== undefined) fields.derived = { engineeringAttributes: { 'STEEL-INSERTION-POINT': at } };
        change('Components', doc.ComponentsById[beam.id], fields, touched);
      }
      header.datumContract = { ...header.datumContract, beamElevationReference: 'TOP_OF_STEEL' }; touched.push('Header/datumContract/beamElevationReference');
    }
    record('H1', touched);
  }
  for (const id of ['H2', 'H3']) if (choice(id) !== FROM_SOURCE) record(id, [], source.trays.length ? 'Allowance in the quantities only; no members were added to the model' : 'The model has no cable tray, so this changes nothing', { allowance: {} });
  if (choice('H4') !== FROM_SOURCE) {
    header.datumContract = { ...header.datumContract, zZeroMeaning: choice('H4'), status: 'CONFIRMED' };
    record('H4', ['Header/datumContract/zZeroMeaning', 'Header/datumContract/status']);
  }
  if (WEB[choice('H5')]) {
    const touched = [], turned = new Set();
    for (const column of source.columns.filter(isTurnable)) {
      const now = doc.ComponentsById[column.id], fields = turnColumn(source, now, WEB[choice('H5')]);
      if (fields) { change('Components', now, fields, touched); turned.add(column.id); }
    }
    joints();
    if (!doc.inferredJoints) for (const joint of [...doc.Connections]) {
      if (!turned.has(joint.supportingComponentId)) continue;
      const beam = doc.ComponentsById[joint.supportedComponentId], face = columnFace(beam, doc.ComponentsById[joint.supportingComponentId]);
      if (!face || face === joint.entryFace) continue;
      const fields = { entryFace: face, reviewRequired: 'The column was turned; check that this detail and its setback still suit the new face' };
      if (Object.values(FIN).some(([id]) => id === joint.templateId)) [fields.templateId, fields.detailRef] = FIN[face];
      change('Connections', joint, fields, touched);
    }
    record('H5', touched);
  }
  if (choice('H6') === 'MOMENT_FRAME_X_AND_Y' || choice('H6') === 'INTENT_ONLY_FABRICATOR') {
    const touched = [], moment = choice('H6') === 'MOMENT_FRAME_X_AND_Y', upright = new Set(source.columns.map(c => c.id)), steel = new Set([...source.columns, ...source.beams].map(c => c.id));
    const swap = (tag, item, id, ref) => {
      if (item.templateId === id) return;
      change(tag, item, { templateId: id, detailRef: ref, ...(item.templateId ? { previousTemplateId: item.templateId } : {}), ...(moment ? {} : { status: 'BY_FABRICATOR' }) }, touched);
    };
    for (const s of [...doc.Supports]) if (s.templateId) swap('Supports', s, moment ? 'TPL-BP-STIFF-8M24' : INTENT_ONLY, moment ? 'D1M' : 'INTENT');
    for (const c of [...doc.Connections]) {
      if (!steel.has(c.supportedComponentId) || (moment && !upright.has(c.supportingComponentId))) continue;
      swap('Connections', c, moment ? 'TPL-MOMENT-ENDPLATE-6M20' : INTENT_ONLY, moment ? 'D2M' : 'INTENT');
    }
    record('H6', touched, moment ? 'Member cut lengths were not changed; check them against the new details' : '');
  } else if (choice('H6') === 'PINNED_PROVISIONAL_HOLD') record('H6', [], 'The details of the file were kept');
  const forces = typedForces(state), beams = new Set(source.beams.map(b => b.id));
  if (forces) {
    const touched = [];
    for (const joint of [...doc.Connections]) if (beams.has(joint.supportedComponentId)) change('Connections', joint, { designForces: { ...forces, basis: 'USER_GENERAL_VALUE' } }, touched);
    records.push({ holdId: `${RECORD_PREFIX}FORCES`, category: 'DESIGN_FORCES', status: 'RESOLVED', description: `General joint forces entered in Plan Studio: ${forceText(forces)}`, affectedFields: touched });
  }
  let grid = null;
  if (['gridX', 'gridY'].some(k => String(state.kb?.[k] ?? '').trim())) {
    const relabel = (list = [], first) => { const labels = gridLabels(list.map(g => g.label), first); return list.map((g, i) => ({ ...g, label: labels[i] })); };
    grid = { xGrids: relabel(source.GridSystem.xGrids, state.kb.gridX), yGrids: relabel(source.GridSystem.yGrids, state.kb.gridY) };
    doc.GridSystem = { ...source.GridSystem, ...grid };
    records.push({ holdId: `${RECORD_PREFIX}GRID`, category: 'GRID_LABELS', status: 'RESOLVED', description: 'Grid labels renumbered in Plan Studio', affectedFields: ['GridSystem/xGrids', 'GridSystem/yGrids'] });
  }
  if (withHeader) Object.assign(header, mergeFields(header, editedHeader(state, source, records)));
  return { doc: indexPlanDocument(doc), edits, header, records, grid };
}

/** Header fields typed or turned by the user: document references, the plant tie-in and plant north. */
function editedHeader(state, source, records) {
  const out = {}, tie = {}, typed = k => String(state.kb?.[k] ?? '').trim();
  for (const [k, field] of [['projectId', 'projectId'], ['modelId', 'modelId'], ['calcRef', 'calcDocumentRef']]) if (typed(k) && typed(k) !== String(source.Header[field] ?? '')) out[field] = typed(k);
  for (const [k, field] of [['originE', 'originEastMm'], ['originN', 'originNorthMm'], ['originEL', 'originElevMm']]) if (typed(k) && Number.isFinite(Number(typed(k)))) tie[field] = Number(typed(k));
  if (state.plantNorthDeg != null) tie.plantNorthDegFromPlusY = state.plantNorthDeg;
  const fields = Object.keys(out).map(k => `Header/${k}`);
  if (Object.keys(tie).length) { out.axes = { plantTieIn: tie }; fields.push(...Object.keys(tie).map(k => `Header/axes/plantTieIn/${k}`)); }
  if (fields.length) records.push({ holdId: `${RECORD_PREFIX}DOCUMENT`, category: 'DOCUMENT_REFERENCE', status: 'RESOLVED', description: 'Document references entered in Plan Studio', affectedFields: fields });
  return out;
}

const alphabet = n => { let out = ''; for (let v = n; v >= 0; v = Math.floor(v / 26) - 1) out = String.fromCharCode(65 + (v % 26)) + out; return out; };
/** Grid labels counted on from a typed first label; without one, the labels as given. */
export function gridLabels(labels, first) {
  const t = String(first || '').trim().toUpperCase(); if (!t) return labels.map(String);
  if (/^\d+$/.test(t)) return labels.map((_, i) => String(Number(t) + i));
  if (/^[A-Z]+$/.test(t)) { const at = [...t].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1; return labels.map((_, i) => alphabet(at + i)); }
  return labels.map((_, i) => (i ? `${t}-${i + 1}` : t));
}
export const forceText = f => [f.shearKn === undefined ? '' : `shear ${f.shearKn} kN`, f.momentKnm === undefined ? '' : `moment ${f.momentKnm} kN-m`].filter(Boolean).join(', ');
/** General joint forces typed by the user, or null. */
export function typedForces(state) {
  const read = k => { const t = String(state.kb?.[k] ?? '').trim(); return t !== '' && Number.isFinite(Number(t)) ? Number(t) : null; }, shearKn = read('shearKn'), momentKnm = read('momentKnm');
  return shearKn === null && momentKnm === null ? null : { ...(shearKn === null ? {} : { shearKn }), ...(momentKnm === null ? {} : { momentKnm }) };
}
