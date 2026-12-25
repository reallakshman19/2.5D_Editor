// Works out where members meet, for a model that states no connections, and proposes Plan Studio's standard details there.
import { DEFAULT_TEMPLATES, INTENT_ONLY } from './plan-standard-details.js';

const PROVISIONAL = 'PROVISIONAL_DEFAULT_HOLD', CLEARANCE = 10;
const COPE = { topFlange: true, bottomFlange: true, depthMm: 25, lengthMm: 85, radiusMm: 15 };
export const endPoints = (doc, c) => { const p = (c?.anchorIds || []).slice(0, 2).map(id => doc.Anchors[id]?.point); return p[0] && p[1] ? p : null; };
export const sectionOf = (doc, c) => doc.SectionCatalog[c?.sectionRef] || {};
/** The detail a support or connection is bound to. A standard ID the file does not define is read from the standard set. */
export const detailOf = (doc, id) => (id && id !== INTENT_ONLY ? doc.ConnectionTemplates[id] || DEFAULT_TEMPLATES[id] || null : null);

/** Lists that depend on the components; run again after an edit. */
export function indexPlanDocument(doc) {
  const steel = doc.Components.filter(c => c.type === 'STEEL-MEMBER');
  doc.ComponentsById = Object.fromEntries(doc.Components.map(c => [c.id, c]));
  doc.columns = steel.filter(c => c.orientation === 'VERTICAL');
  doc.beams = steel.filter(c => c.orientation !== 'VERTICAL');
  doc.trays = doc.Components.filter(c => c.type === 'CABLE-TRAY');
  doc.pipes = doc.Components.filter(c => ['PIPE', 'ELBOW', 'BEND', 'TEE', 'REDUCER', 'FLANGE', 'VALVE', 'SUPPORT'].includes(c.type));
  return doc;
}


function distanceToSegment(p, a, b) {
  const v = { x: b.x - a.x, y: b.y - a.y, z: b.z - a.z }, l2 = v.x ** 2 + v.y ** 2 + v.z ** 2;
  const t = l2 < 1e-6 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * v.x + (p.y - a.y) * v.y + (p.z - a.z) * v.z) / l2));
  return Math.hypot(p.x - a.x - t * v.x, p.y - a.y - t * v.y, p.z - a.z - t * v.z);
}

/** The face of a column that a beam meets: the flange when the beam runs along the column's web, else the web. */
export function columnFace(beam, column) {
  const m = beam?.localFrame?.memberAxis, w = column?.localFrame?.webPlaneAxis;
  if (!m || !w) return null;
  const flat = Math.hypot(m[0], m[1]) * Math.hypot(w[0], w[1]);
  return flat < 1e-6 ? null : Math.abs(m[0] * w[0] + m[1] * w[1]) / flat > Math.SQRT1_2 ? 'COLUMN_FLANGE_MAJOR' : 'COLUMN_WEB_MINOR';
}

/** Beams that a tray crosses in plan, with the beam not more than 400 mm away in height. */
export function beamsUnderTray(doc, tray) {
  const t = endPoints(doc, tray); if (!t) return [];
  const [p, q] = t, dx = q.x - p.x, dy = q.y - p.y;
  return doc.beams.filter(beam => {
    const e = endPoints(doc, beam); if (!e) return false;
    const [a, b] = e, bx = b.x - a.x, by = b.y - a.y, det = dx * by - dy * bx;
    if (Math.abs(det) < 1e-6 * Math.hypot(dx, dy) * Math.hypot(bx, by) || det === 0) return false;
    const s = ((a.x - p.x) * by - (a.y - p.y) * bx) / det, u = ((a.x - p.x) * dy - (a.y - p.y) * dx) / det, near = 1e-6;
    return s >= -near && s <= 1 + near && u >= -near && u <= 1 + near && Math.abs(p.z + s * (q.z - p.z) - a.z - u * (b.z - a.z)) < 400;
  });
}

/** Fills Supports and Connections, and the end gaps of beams whose own cut-backs are not stated. */
export function inferStandardJoints(doc) {
  const supports = doc.Supports.filter(s => s.status !== PROVISIONAL), connections = [], cut = new Map();
  const beamEnds = new Map(doc.beams.map(b => [b.id, endPoints(doc, b)])), columnEnds = new Map(doc.columns.map(c => [c.id, endPoints(doc, c)]));
  const columnAt = p => doc.columns.find(c => {
    const e = columnEnds.get(c.id);
    return e && Math.hypot(p.x - e[0].x, p.y - e[0].y) < 30 && p.z >= Math.min(e[0].z, e[1].z) - 20 && p.z <= Math.max(e[0].z, e[1].z) + 20;
  });
  const beamAt = (p, except) => doc.beams.find(b => { const e = beamEnds.get(b.id); return b.id !== except && e && distanceToSegment(p, ...e) < 50; });
  for (const column of doc.columns) {
    const e = columnEnds.get(column.id); if (!e) continue;
    const foot = e[0].z <= e[1].z ? e[0] : e[1];
    // A column standing on another column or on a beam has a joint there, not a foundation.
    const under = beamAt(foot), onBeam = under && beamEnds.get(under.id).every(p => Math.hypot(p.x - foot.x, p.y - foot.y, p.z - foot.z) > 50);
    const stands = onBeam || doc.columns.some(c => c !== column && columnEnds.get(c.id)?.some(p => Math.hypot(p.x - foot.x, p.y - foot.y, p.z - foot.z) < 50) && Math.min(...columnEnds.get(c.id).map(p => p.z)) < foot.z - 1);
    if (!stands) supports.push({ id: `sup:${column.id}:base`, componentId: column.id, templateId: 'TPL-BP-4M20-PINNED', detailRef: 'D1', groutMm: 25, status: PROVISIONAL, pointMm: foot });
  }
  const forces = { basis: 'GENERAL_NOTE_DEFAULT', showOnGaPlan: false };
  for (const beam of doc.beams) {
    const e = beamEnds.get(beam.id); if (!e) continue;
    const ends = { ...beam.physicalEnds }, stated = statedCutBacks(beam);
    e.forEach((point, i) => {
      const supportedEnd = `EP${i + 1}`, key = i ? 'endSetbackMm' : 'startSetbackMm', column = columnAt(point), host = column || beamAt(point, beam.id);
      if (!host) return;
      const s = sectionOf(doc, host), entryFace = column ? columnFace(beam, column) || 'COLUMN_FLANGE_MAJOR' : 'BEAM_WEB_COPED', flange = entryFace === 'COLUMN_FLANGE_MAJOR';
      const half = column ? (flange ? s.D_mm : s.B_mm) : s.tw_mm, gap = Number.isFinite(half) ? half / 2 + CLEARANCE : null;
      if (!stated[i] && gap !== null) ends[key] = gap;
      const cope = column ? null : COPE; if (cope) ends[i ? 'endCope' : 'startCope'] = cope;
      const [templateId, detailRef] = !column ? ['TPL-COPED-FIN-3M20', 'D3'] : flange ? ['TPL-FIN-MAJOR-3M20', 'D2A'] : ['TPL-EXTFIN-MINOR-3M20', 'D2B'];
      connections.push({ id: `conn:${beam.id}:${supportedEnd}`, templateId, detailRef, supportingComponentId: host.id, supportedComponentId: beam.id, supportedEnd, entryFace, status: PROVISIONAL, resolvedGeometry: { setbackMm: ends[key], cope }, designForces: forces });
    });
    ends.cutLengthMm = +Math.max(0, Math.hypot(e[1].x - e[0].x, e[1].y - e[0].y, e[1].z - e[0].z) - (ends.startSetbackMm || 0) - (ends.endSetbackMm || 0)).toFixed(1);
    cut.set(beam.id, { ...beam, physicalEnds: ends });
  }
  for (const tray of doc.trays) beamsUnderTray(doc, tray).forEach((beam, i) => connections.push({ id: `conn:${tray.id}:clip${i + 1}`, templateId: 'TPL-TRAY-CLIP-M10', detailRef: 'D4', supportingComponentId: beam.id, supportedComponentId: tray.id, entryFace: 'TOP_FLANGE_SEATING', status: PROVISIONAL, resolvedGeometry: { setbackMm: 14.3, cope: null }, designForces: forces }));
  doc.Supports = supports; doc.Connections = connections; doc.Components = doc.Components.map(c => cut.get(c.id) || c);
  return indexPlanDocument(doc);
}
const statedCutBacks = c => ['STEEL-CUT-START-MM', 'STEEL-CUT-END-MM'].map(k => [c[k], c.rawAttributes?.[k], c.derived?.engineeringAttributes?.[k]].some(v => v !== undefined && v !== null && String(v).trim() !== ''));
