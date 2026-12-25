// Reads uxml-topology-v1, v2.x and look-alike files into one plan document. What the file states is kept as stated;
// what it does not state stays unknown. Only a file with no connections at all gets Plan Studio's standard details,
// and those are marked provisional.
import { steelSection } from '../../../data/catalogue/steel-catalogue.js';
import { STEEL_FIELDS as F } from '../../../core/engineering/steel-member.js';
import { localFrameVectors } from '../../../formats/uxml/steel-frame-roll.js';
import { indexPlanDocument, inferStandardJoints } from './plan-standard-joints.js';
import { readUxmlData, scanUxmlSource, uxmlSection } from './uxml-source-text.js';
export { DEFAULT_TEMPLATES } from './plan-standard-details.js';
export { serializePlanDocToFullUxmlV21 } from './plan-source-export.js';

const blank = v => v === undefined || v === null || String(v).trim() === '';
const num = v => (blank(v) || !Number.isFinite(Number(v)) ? null : Number(v));

/** Size and weight of a named section. An unknown name gets nulls and a note, never a look-alike. */
export function resolveSectionProps(designationRaw, warnings = []) {
  const id = String(designationRaw || '').trim(), cat = id ? steelSection(id) : null;
  if (cat) {
    return {
      sectionId: cat.id, profileShape: cat.use === 'TRAY' ? 'U_TRAY' : cat.shape === 'I' ? 'I_SECTION' : String(cat.shape || ''),
      D_mm: num(cat.D), B_mm: num(cat.B), tw_mm: num(cat.t), tf_mm: num(cat.T ?? cat.t), massKgPerM: num(cat.massKgM),
      catalogueRef: cat.use === 'TRAY' ? 'generic-tray/1' : 'SteelSections@pinned',
    };
  }
  const tray = /^TRAY\s+(\d+(?:\.\d+)?)\s*x\s*(\d+(?:\.\d+)?)\s*x\s*(\d+(?:\.\d+)?)$/i.exec(id);
  if (tray) {
    const [B, D, t] = tray.slice(1).map(Number);
    return { sectionId: id, profileShape: 'U_TRAY', D_mm: D, B_mm: B, tw_mm: t, tf_mm: t, massKgPerM: +(((B + 2 * (D - t)) * t * 7850) / 1e6).toFixed(2), catalogueRef: 'from-stated-size' };
  }
  warnings.push(id ? `Section "${id}" is not in the file's section list or the catalogue; its size and weight are on hold` : 'A steel member has no section; its size and weight are on hold');
  return { sectionId: id, profileShape: null, D_mm: null, B_mm: null, tw_mm: null, tf_mm: null, massKgPerM: null, catalogueRef: null, unresolved: true };
}

function clusterCoords(values, tol = 50) {
  const out = [];
  for (const v of values.filter(Number.isFinite).sort((a, b) => a - b)) if (!out.length || v - out.at(-1) > tol) out.push(Math.round(v));
  return out;
}

export function validateUxmlV21Doc(doc) {
  const dot = (a, b) => Math.round((a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) * 1e6) / 1e6;
  const errors = [];
  const sections = doc.SectionCatalog || {}, comps = doc.ComponentsById || {}, tpls = doc.ConnectionTemplates || {}, conns = doc.Connections || [];
  for (const c of conns) {
    const tpl = tpls[c.templateId], sup = comps[c.supportingComponentId], bm = comps[c.supportedComponentId];
    if (tpl && c.overrides != null && c.detailRef === tpl.detailRef) errors.push(`Rule 1 failed on ${c.id}: override without suffixed detailRef`);
    if (sup && bm && sup.localFrame && bm.localFrame) {
      if (c.entryFace === 'COLUMN_FLANGE_MAJOR' && Math.abs(dot(bm.localFrame.memberAxis, sup.localFrame.webPlaneAxis)) < 0.99) errors.push(`Rule 2 failed on ${c.id}: flange parity`);
      if (c.entryFace === 'COLUMN_WEB_MINOR' && Math.abs(dot(bm.localFrame.memberAxis, sup.localFrame.majorAxis)) < 0.99) errors.push(`Rule 2 failed on ${c.id}: web parity`);
    }
    if (c.entryFace === 'COLUMN_WEB_MINOR' && sup && tpl?.boltGroups?.length) {
      const supSec = sections[sup.sectionRef];
      if (supSec && tpl.boltGroups[0].firstBoltXjMm < supSec.D_mm / 2 + 25) errors.push(`Rule 3 failed on ${c.id}: wrench clearance`);
    }
    if (sup && bm && sup.orientation === 'HORIZONTAL' && bm.orientation === 'HORIZONTAL' && bm.type === 'STEEL-MEMBER') {
      const sSec = sections[sup.sectionRef], bSec = sections[bm.sectionRef];
      if (sSec && bSec && sSec.D_mm < bSec.D_mm + 2 * sSec.tf_mm + 20 && !c.resolvedGeometry?.cope) errors.push(`Rule 4 failed on ${c.id}: missing cope`);
    }
    if (c.designForces?.basis === 'GENERAL_NOTE_DEFAULT' && c.designForces?.showOnGaPlan) errors.push(`Rule 5 failed on ${c.id}: GA clutter`);
  }
  return { ok: errors.length === 0, errors };
}

const xyz = a => {
  const p = a?.point, v = Array.isArray(p) ? p : p && typeof p === 'object' ? [p.x, p.y, p.z] : [a?.x, a?.y, a?.z], n = v.map(num);
  return n.length >= 3 && n.slice(0, 3).every(c => c !== null) ? { x: n[0], y: n[1], z: n[2] } : null;
};
const attribute = (c, k) => [c[k], c.rawAttributes?.[k], c.derived?.engineeringAttributes?.[k]].find(v => !blank(v));

function normalizeComponent(c, anchors, sections, warnings) {
  const rawType = String(c.type || c.normalizedType || 'PIPE').toUpperCase().replace('CABLE_TRAY', 'CABLE-TRAY');
  const sectionRef = String(c.sectionRef || attribute(c, F.section) || '').trim();
  const tray = rawType === 'CABLE-TRAY' || (rawType === 'STEEL-MEMBER' && (/^TRAY\b/i.test(sectionRef) || /tray/i.test(String(attribute(c, F.catalogue) || ''))));
  if (!tray && rawType !== 'STEEL-MEMBER') return { ...c, type: rawType };
  const type = tray ? 'CABLE-TRAY' : rawType, [a, b] = (c.anchorIds || []).map(id => anchors[id]?.point);
  const length = a && b ? Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) : null, upright = length > 1e-6 && Math.abs(b.z - a.z) / length > 0.7;
  const known = sections[sectionRef];
  if (!known) sections[sectionRef] = resolveSectionProps(sectionRef, warnings);
  else if (num(known.massKgPerM) === null) {
    const cat = steelSection(sectionRef);
    if (cat) { sections[sectionRef] = { ...known, massKgPerM: num(cat.massKgM) }; warnings.push(`Weight of section "${sectionRef}" taken from the catalogue; the file does not state it`); }
    else warnings.push(`The file states no weight for section "${sectionRef}"; it is on hold`);
  }
  const roll = num(attribute(c, F.rollDeg)) ?? 0, cutStart = num(attribute(c, F.cutStartMm)), cutEnd = num(attribute(c, F.cutEndMm));
  const localFrame = c.localFrame || {
    ...localFrameVectors(a, b, roll), rollDeg: roll, insertionPoint: String(attribute(c, F.insertionPoint) || 'CENTROID'),
  };
  const rounded = length === null ? null : +length.toFixed(1);
  const physicalEnds = c.physicalEnds || {
    startSetbackMm: cutStart ?? 0, endSetbackMm: cutEnd ?? 0, workPointLengthMm: rounded,
    cutLengthMm: rounded === null ? null : +Math.max(0, length - (cutStart ?? 0) - (cutEnd ?? 0)).toFixed(1), startCope: null, endCope: null,
  };
  const material = [c.material, attribute(c, 'MATERIAL-GRADE'), attribute(c, 'MATERIAL')].find(v => !blank(v));
  return {
    ...c, type, orientation: c.orientation || (upright ? 'VERTICAL' : 'HORIZONTAL'), localFrame, physicalEnds,
    ...(sectionRef ? { sectionRef } : {}), ...(material === undefined ? {} : { material: String(material) }),
    draftingRole: c.draftingRole || { discipline: tray ? 'ELECTRICAL_REFERENCE' : 'STRUCTURAL_PRIMARY', memberMark: attribute(c, F.mark) || c.name || c.id },
  };
}

function deriveGrid(doc) {
  const { Anchors: anchors, columns, beams, trays, Components } = doc, ends = c => (c.anchorIds || []).map(id => anchors[id]?.point).filter(Boolean);
  const points = (columns.length ? columns : Components).flatMap(ends), source = 'DERIVED_FROM_ANCHORS';
  const letter = i => (i < 26 ? '' : String.fromCharCode(64 + Math.floor(i / 26))) + String.fromCharCode(65 + (i % 26));
  const levels = columns.length ? [{ id: 'LVL-0', name: 'COLUMN BASE', nominalZMm: Math.round(Math.min(...columns.flatMap(ends).map(p => p.z))), actualTosMm: null, referenceKind: 'BASE' }] : [];
  const tiers = clusterCoords(beams.flatMap(b => ends(b).slice(0, 1).map(p => p.z)));
  tiers.forEach((z, i) => levels.push({ id: `LVL-${i + 1}`, name: i === tiers.length - 1 ? 'UPPER MAIN TIER' : `TIER ${i + 1}`, nominalZMm: z, actualTosMm: null, referenceKind: 'STEEL_TIER' }));
  const trayZ = clusterCoords(trays.flatMap(t => ends(t).slice(0, 1).map(p => p.z)))[0];
  if (trayZ !== undefined) levels.push({ id: 'LVL-CT', name: 'CABLE TRAY UNDERSIDE', nominalZMm: trayZ, actualTosMm: null, referenceKind: 'CABLE_TRAY_BOT' });
  return {
    xGrids: clusterCoords(points.map(p => p.x)).map((coordMm, i) => ({ label: String(i + 1), coordMm, source })),
    yGrids: clusterCoords(points.map(p => p.y)).map((coordMm, i) => ({ label: letter(i), coordMm, source })), levels,
  };
}

export function parseUxmlToPlanDocument(xmlText, sourceFilename = 'model.uxml') {
  const text = String(xmlText ?? ''), warnings = [], scan = scanUxmlSource(text), stated = scan.attrs.schemaVersion || '';
  const schemaVersion = stated || 'unspecified', detectedMajor = /^uxml-topology-v2(?:\.|$)/i.test(stated) ? 'v2.1' : /^uxml-topology-v1(?:\.|$)/i.test(stated) ? 'v1' : 'compat';
  if (!stated) warnings.push('Missing UXML schemaVersion attribute; imported in compatibility mode (warnings only)');
  else if (detectedMajor === 'compat') warnings.push(`UXML schemaVersion "${stated}" differs from v1/v2.1; imported with compatibility warnings (no blockers)`);
  const single = tag => { const s = uxmlSection(scan, tag); return (s && readUxmlData(s, `<${tag}>`, warnings)) || {}; };
  // Rows keep their place in the file, so an unreadable one stays as a null.
  const rows = tag => (uxmlSection(scan, tag)?.items || []).map(item => readUxmlData(item, `<${tag}> Item`, warnings));
  const raw = Object.fromEntries(['Components', 'ConnectionTemplates', 'Connections', 'Supports', 'HoldLedger'].map(tag => [tag, rows(tag)]));
  const list = tag => (raw[tag] || rows(tag)).filter(Boolean);
  const Anchors = Object.fromEntries(list('Anchors').map(a => { const point = xyz(a); return [a.id, point ? { ...a, point } : a]; }));
  const SectionCatalog = Object.fromEntries(list('SectionCatalog').filter(s => s.sectionId).map(s => [s.sectionId, s]));
  // A file is changed in place when it already speaks version 2; a version-1 model is written out as version 2.1.
  const inPlace = detectedMajor === 'v2.1' || (detectedMajor === 'compat' && !!uxmlSection(scan, 'ConnectionTemplates'));
  const doc = indexPlanDocument({
    schemaVersion, detectedMajor, upgradedTo: 'uxml-topology-v2.1', profile: scan.attrs.profile || '', sourceFilename, source: { text, scan, raw, inPlace },
    Header: single('Header'), Units: single('Units'), Adapter: single('Adapter'), GridSystem: single('GridSystem'), SectionCatalog,
    Pipelines: list('Pipelines'), Components: list('Components').map(c => normalizeComponent(c, Anchors, SectionCatalog, warnings)), Anchors,
    Ports: list('Ports'), Segments: list('Segments'), Nodes: list('Nodes'),
    ConnectionTemplates: Object.fromEntries(list('ConnectionTemplates').filter(t => t.templateId).map(t => [t.templateId, t])),
    Connections: list('Connections'), Supports: list('Supports'), DrawingContract: single('DrawingContract'), HoldLedger: list('HoldLedger'),
    warnings, inferredJoints: false, validation: null,
  });
  if (!doc.GridSystem.xGrids?.length && doc.Components.length) {
    doc.GridSystem = deriveGrid(doc);
    warnings.push(`Grid lines and levels were worked out from the members (${doc.GridSystem.xGrids.length} x ${doc.GridSystem.yGrids.length}); the file states none`);
  }
  if (!inPlace && !doc.Connections.length && !doc.Supports.some(s => s.templateId) && (doc.columns.length || doc.beams.length)) {
    doc.inferredJoints = true;
    inferStandardJoints(doc);
    warnings.push('The file states no connections; Plan Studio standard details are shown as provisional');
  }
  doc.warnings = [...new Set(warnings)];
  try { doc.validation = validateUxmlV21Doc(doc); }
  catch (err) { doc.validation = { ok: false, errors: [`Validation advisory check skipped: ${err?.message || err}`] }; }
  return doc;
}
