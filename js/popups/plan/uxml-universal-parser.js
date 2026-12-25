// Universal parser and validator for both uxml-topology-v1 and uxml-topology-v2.1,
// plus synchronized uxml-topology-v2.1 XML serialization.
import { steelSection } from '../../../data/catalogue/steel-catalogue.js';

const FALLBACK_SECTIONS = {
  'UC 203x203x46': { sectionId: 'UC 203x203x46', profileShape: 'I_SECTION', D_mm: 203.2, B_mm: 203.6, tw_mm: 7.2, tf_mm: 11.0, massKgPerM: 46.1 },
  'UB 254x146x31': { sectionId: 'UB 254x146x31', profileShape: 'I_SECTION', D_mm: 251.4, B_mm: 146.1, tw_mm: 6.0, tf_mm: 8.6, massKgPerM: 31.1 },
  'TRAY 300x50x1.5': { sectionId: 'TRAY 300x50x1.5', profileShape: 'U_TRAY', D_mm: 50.0, B_mm: 300.0, tw_mm: 1.5, tf_mm: 1.5, massKgPerM: 4.7 },
};

function decodeXmlEntities(s) {
  return String(s || '')
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
}
function escapeAttrJson(obj) {
  return JSON.stringify(obj).replace(/&/g, '&amp;').replace(/'/g, '&apos;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

// Quote-aware XML fallback scanner for Node when DOMParser is unavailable.
function scanAttrs(src, gtIdx, startIdx) {
  const tagText = src.slice(startIdx, gtIdx);
  const attrs = {};
  let i = 0;
  while (i < tagText.length) {
    while (i < tagText.length && /\s/.test(tagText[i])) i++;
    const k0 = i;
    while (i < tagText.length && /[\w:-]/.test(tagText[i])) i++;
    const key = tagText.slice(k0, i);
    while (i < tagText.length && /\s/.test(tagText[i])) i++;
    if (tagText[i] !== '=') { i++; continue; }
    i++;
    while (i < tagText.length && /\s/.test(tagText[i])) i++;
    const q = tagText[i];
    if (q !== '"' && q !== "'") continue;
    i++;
    const v0 = i;
    while (i < tagText.length && tagText[i] !== q) i++;
    if (key) attrs[key] = decodeXmlEntities(tagText.slice(v0, i));
    i++;
  }
  return attrs;
}

function findTagClose(src, fromIdx) {
  let q = null;
  for (let i = fromIdx; i < src.length; i++) {
    const ch = src[i];
    if (q) { if (ch === q) q = null; continue; }
    if (ch === '"' || ch === "'") q = ch;
    else if (ch === '>') return i;
  }
  return -1;
}

function safeJsonParse(raw, context, warnings = []) {
  try { return { ok: true, value: JSON.parse(raw) }; }
  catch (err) { warnings.push(`Malformed JSON in ${context}: ${err?.message || 'parse error'} (skipped)`); return { ok: false, value: null }; }
}

function scanAndExtractTolerant(xmlText, warnings = []) {
  const rootOpen = /<UXML\b/i.exec(xmlText);
  if (!rootOpen) throw new Error('Expected <UXML> root element');
  const rootGt = findTagClose(xmlText, rootOpen.index + 5);
  if (rootGt < 0) throw new Error('Malformed <UXML> root element');
  const rootAttrs = scanAttrs(xmlText, rootGt, rootOpen.index + 5);
  const schemaVersion = rootAttrs.schemaVersion || '';
  const profile = rootAttrs.profile || '';

  const findOpen = tag => {
    const re = new RegExp(`<${tag}\\b`, 'i');
    const m = re.exec(xmlText);
    if (!m) return null;
    const gt = findTagClose(xmlText, m.index + tag.length + 1);
    return gt < 0 ? null : { openStart: m.index, bodyStart: gt + 1, selfClosed: xmlText[gt - 1] === '/', attrs: scanAttrs(xmlText, gt, m.index + tag.length + 1) };
  };
  const readSingle = tag => {
    const h = findOpen(tag);
    if (!h?.attrs) return {};
    if (h.attrs.data) { const r = safeJsonParse(h.attrs.data, `<${tag}>`, warnings); return r.ok && r.value ? r.value : {}; }
    const plain = Object.entries(h.attrs).filter(([k]) => k !== 'data');
    return plain.length ? Object.fromEntries(plain) : {};
  };
  const readItems = tag => {
    const h = findOpen(tag);
    if (!h || h.selfClosed) return [];
    const closeIdx = xmlText.toLowerCase().indexOf(`</${tag.toLowerCase()}>`, h.bodyStart);
    const body = closeIdx >= 0 ? xmlText.slice(h.bodyStart, closeIdx) : xmlText.slice(h.bodyStart);
    const items = [];
    let p = 0;
    while (p < body.length) {
      const hit = body.slice(p).search(/<(?:Item|Component)\b/i);
      if (hit < 0) break;
      const gt = findTagClose(body, p + hit + 5);
      if (gt < 0) break;
      const attrs = scanAttrs(body, gt, p + hit + 5);
      if (attrs.data) {
        const r = safeJsonParse(attrs.data, `<${tag}> Item`, warnings);
        if (r.ok && r.value) items.push(r.value);
      } else if (Object.keys(attrs).length) {
        items.push(attrs);
      }
      p = gt + 1;
    }
    return items;
  };
  return { schemaVersion, profile, readSingle, readItems };
}

function extractXmlSections(xmlText, warnings = []) {
  if (typeof DOMParser !== 'undefined') {
    const doc = new DOMParser().parseFromString(xmlText, 'application/xml');
    if (!doc.getElementsByTagName('parsererror').length) {
      const root = doc.documentElement;
      if (!root || String(root.localName || '').toUpperCase() !== 'UXML') throw new Error('Expected <UXML> root element');
      const schemaVersion = root.getAttribute('schemaVersion') || '';
      const profile = root.getAttribute('profile') || '';
      const byTag = tag => Array.from(root.children).find(c => String(c.localName || '').toLowerCase() === tag.toLowerCase());
      const readSingle = tag => {
        const el = byTag(tag);
        if (!el) return {};
        const d = el.getAttribute('data');
        if (d) { const r = safeJsonParse(d, `<${tag}>`, warnings); return r.ok && r.value ? r.value : {}; }
        const out = {};
        for (const a of Array.from(el.attributes || [])) if (a.name !== 'data') out[a.name] = a.value;
        return out;
      };
      const readItems = tag => {
        const sec = byTag(tag);
        if (!sec) return [];
        const out = [];
        for (const it of Array.from(sec.children)) {
          const ln = String(it.localName || '').toLowerCase();
          if (ln !== 'item' && ln !== 'component') continue;
          const d = it.getAttribute('data');
          if (d) { const r = safeJsonParse(d, `<${tag}> Item`, warnings); if (r.ok && r.value) out.push(r.value); }
          else if (it.attributes?.length) {
            const obj = {};
            for (const a of Array.from(it.attributes)) obj[a.name] = a.value;
            out.push(obj);
          }
        }
        return out;
      };
      return { schemaVersion, profile, readSingle, readItems };
    }
    if (/<UXML\b/i.test(xmlText)) {
      warnings.push('Strict XML parser hit syntax warning; recovered with tolerant UXML scanner');
      return scanAndExtractTolerant(xmlText, warnings);
    }
    throw new Error('Invalid UXML/XML document');
  }
  return scanAndExtractTolerant(xmlText, warnings);
}

export function resolveSectionProps(designationRaw, warnings = []) {
  const id = String(designationRaw || '').trim();
  if (id) {
    const cat = steelSection(id);
    if (cat) {
      return {
        sectionId: cat.id,
        profileShape: cat.use === 'TRAY' ? 'U_TRAY' : (cat.shape === 'I' ? 'I_SECTION' : String(cat.shape || 'I_SECTION')),
        D_mm: Number(cat.D), B_mm: Number(cat.B),
        tw_mm: Number(cat.t ?? cat.tw ?? 6), tf_mm: Number(cat.T ?? cat.tf ?? cat.t ?? 8),
        massKgPerM: Number(cat.massKgM || 0),
        catalogueRef: cat.use === 'TRAY' ? 'generic-tray/1' : 'SteelSections@pinned',
      };
    }
    if (FALLBACK_SECTIONS[id]) return { ...FALLBACK_SECTIONS[id], catalogueRef: 'builtin-fallback' };
    const mTray = /TRAY\s+(\d+(?:\.\d+)?)\s*x\s*(\d+(?:\.\d+)?)\s*x\s*(\d+(?:\.\d+)?)/i.exec(id);
    if (mTray) {
      const B = Number(mTray[1]), D = Number(mTray[2]), t = Number(mTray[3]);
      return { sectionId: id, profileShape: 'U_TRAY', D_mm: D, B_mm: B, tw_mm: t, tf_mm: t, massKgPerM: +(((B + 2 * (D - t)) * t * 7850) / 1e6).toFixed(2), catalogueRef: 'parsed-tray' };
    }
    const mUb = /\b(UB|UC|W)\s*(\d+)/i.exec(id);
    if (mUb) {
      const d = Number(mUb[2]), b = mUb[1].toUpperCase() === 'UC' ? d : Math.round(d * 0.58);
      warnings.push(`Nominal section "${id}" approximated from nominal depth ${d} mm`);
      return { sectionId: id, profileShape: 'I_SECTION', D_mm: d, B_mm: b, tw_mm: 5.5, tf_mm: 7.5, massKgPerM: +(d * 0.12).toFixed(1), catalogueRef: 'nominal-fallback' };
    }
  }
  warnings.push(`Unrecognized section "${id || '(none)'}" — fallback UB 254x146x31 used`);
  return { ...FALLBACK_SECTIONS['UB 254x146x31'], sectionId: id || 'UB 254x146x31', catalogueRef: 'default-fallback' };
}

function clusterCoords(values, tol = 50) {
  const sorted = [...values].filter(Number.isFinite).sort((a, b) => a - b);
  const out = [];
  for (const v of sorted) if (!out.length || Math.abs(v - out[out.length - 1]) > tol) out.push(Math.round(v));
  return out;
}

function distPtToSeg3D(p, a, b) {
  const vx = b.x - a.x, vy = b.y - a.y, vz = b.z - a.z, len2 = vx * vx + vy * vy + vz * vz;
  if (len2 < 1e-6) return Math.hypot(p.x - a.x, p.y - a.y, p.z - a.z);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * vx + (p.y - a.y) * vy + (p.z - a.z) * vz) / len2));
  return Math.hypot(p.x - (a.x + t * vx), p.y - (a.y + t * vy), p.z - (a.z + t * vz));
}

export const DEFAULT_TEMPLATES = {
  'TPL-BP-4M20-PINNED': {
    templateId: 'TPL-BP-4M20-PINNED', detailRef: 'D1', family: 'PINNED_BASE_PLATE', fixity: 'PINNED_BASE',
    parts: [{ partKey: 'BASE_PLATE', shape: 'BASE_PLATE', material: 'S355', thicknessMm: 20, lengthXjMm: 350, widthYjMm: 350, heightZjMm: 20, originLocalMm: { xj: 0, yj: 0, zj: 0 } }, { partKey: 'GROUT_PAD', shape: 'GROUT_PAD', material: 'NON_SHRINK_GROUT', thicknessMm: 25, lengthXjMm: 350, widthYjMm: 350, heightZjMm: 25, originLocalMm: { xj: 0, yj: 0, zj: -25 } }],
    boltGroups: [{ groupKey: 'ANCHOR_BOLTS', grade: 'ISO 898-1 8.8', diameterMm: 20, holeDiameterMm: 26, rows: 2, cols: 2, firstBoltXjMm: -125, gaugeXjMm: 250, gaugeYjMm: 250, minEdgeEndMm: 50, embedmentMm: 350, projectionMm: 75 }],
    welds: [{ weldKey: 'COL_SHAFT_TO_BASE_PLATE', legMm: 6, sides: 'ARROW_SIDE', allAround: true, seamStartLocalMm: { xj: -101.6, yj: -101.8, zj: 20 }, seamEndLocalMm: { xj: 101.6, yj: 101.8, zj: 20 } }],
  },
  'TPL-BP-STIFF-8M24': {
    templateId: 'TPL-BP-STIFF-8M24', detailRef: 'D1M', family: 'MOMENT_BASE_PLATE', fixity: 'FIXED_BASE',
    parts: [{ partKey: 'BASE_PLATE', shape: 'BASE_PLATE', material: 'S355', thicknessMm: 25, lengthXjMm: 450, widthYjMm: 450, heightZjMm: 25, originLocalMm: { xj: 0, yj: 0, zj: 0 } }, { partKey: 'GROUT_PAD', shape: 'GROUT_PAD', material: 'NON_SHRINK_GROUT', thicknessMm: 25, lengthXjMm: 450, widthYjMm: 450, heightZjMm: 25, originLocalMm: { xj: 0, yj: 0, zj: -25 } }],
    boltGroups: [{ groupKey: 'ANCHOR_BOLTS', grade: 'ISO 898-1 8.8', diameterMm: 24, holeDiameterMm: 30, rows: 2, cols: 4, firstBoltXjMm: -165, gaugeXjMm: 330, gaugeYjMm: 110, minEdgeEndMm: 55 }],
    welds: [{ weldKey: 'COL_MOMENT_BASE_WELD', legMm: 8, sides: 'BOTH_SIDES', allAround: true, seamStartLocalMm: { xj: -101.6, yj: -101.8, zj: 25 }, seamEndLocalMm: { xj: 101.6, yj: 101.8, zj: 25 } }],
  },
  'TPL-FIN-MAJOR-3M20': {
    templateId: 'TPL-FIN-MAJOR-3M20', detailRef: 'D2A', family: 'FIN_PLATE', fixity: 'PINNED_SHEAR',
    setbackRule: { mode: 'FACE_PLUS_CLEARANCE', clearanceMm: 10 },
    parts: [{ partKey: 'FIN_PLATE', shape: 'RECT_PLATE', material: 'S355', thicknessMm: 10, lengthXjMm: 100, heightZjMm: 180, originLocalMm: { xj: 101.6, yj: 3, zj: 0 } }],
    boltGroups: [{ groupKey: 'WEB_BOLTS', grade: 'ISO 898-1 8.8', diameterMm: 20, holeDiameterMm: 22, rows: 3, cols: 1, firstBoltXjMm: 151.6, pitchZjMm: 60, minEdgeEndMm: 30 }],
    welds: [{ weldKey: 'FIN_PLATE_TO_COL_FLANGE', legMm: 6, sides: 'BOTH_SIDES', allAround: false, seamStartLocalMm: { xj: 101.6, yj: 3, zj: -90 }, seamEndLocalMm: { xj: 101.6, yj: 3, zj: 90 } }],
  },
  'TPL-EXTFIN-MINOR-3M20': {
    templateId: 'TPL-EXTFIN-MINOR-3M20', detailRef: 'D2B', family: 'EXTENDED_FIN_PLATE', fixity: 'PINNED_SHEAR',
    setbackRule: { mode: 'FLANGE_TIP_PLUS_CLEARANCE', clearanceMm: 10 },
    parts: [{ partKey: 'EXTENDED_FIN_PLATE', shape: 'RECT_PLATE', material: 'S355', thicknessMm: 10, lengthXjMm: 195, heightZjMm: 180, originLocalMm: { xj: 3.6, yj: 3, zj: 0 } }],
    boltGroups: [{ groupKey: 'WEB_BOLTS', grade: 'ISO 898-1 8.8', diameterMm: 20, holeDiameterMm: 22, rows: 3, cols: 1, firstBoltXjMm: 153.6, pitchZjMm: 60, minEdgeEndMm: 30 }],
    welds: [{ weldKey: 'EXT_FIN_PLATE_TO_COL_WEB', legMm: 6, sides: 'BOTH_SIDES', allAround: false, seamStartLocalMm: { xj: 3.6, yj: 3, zj: -90 }, seamEndLocalMm: { xj: 3.6, yj: 3, zj: 90 } }],
  },
  'TPL-MOMENT-ENDPLATE-6M20': {
    templateId: 'TPL-MOMENT-ENDPLATE-6M20', detailRef: 'D2M', family: 'MOMENT_END_PLATE', fixity: 'RIGID_MOMENT',
    setbackRule: { mode: 'END_PLATE_THK', clearanceMm: 20 },
    parts: [{ partKey: 'MOMENT_END_PLATE', shape: 'RECT_PLATE', material: 'S355', thicknessMm: 20, lengthXjMm: 200, widthYjMm: 20, heightZjMm: 320, originLocalMm: { xj: 101.6, yj: 0, zj: 0 } }],
    boltGroups: [{ groupKey: 'MOMENT_BOLTS', grade: 'ISO 898-1 8.8', diameterMm: 20, holeDiameterMm: 22, rows: 3, cols: 2, firstBoltXjMm: 151.6, pitchZjMm: 80, minEdgeEndMm: 40 }],
    welds: [{ weldKey: 'BEAM_TO_ENDPLATE_WELD', legMm: 8, sides: 'BOTH_SIDES', allAround: true, seamStartLocalMm: { xj: 101.6, yj: 0, zj: -140 }, seamEndLocalMm: { xj: 101.6, yj: 0, zj: 140 } }],
  },
  'TPL-COPED-FIN-3M20': {
    templateId: 'TPL-COPED-FIN-3M20', detailRef: 'D3', family: 'COPED_FIN_PLATE', fixity: 'PINNED_SHEAR',
    setbackRule: { mode: 'FACE_PLUS_CLEARANCE', clearanceMm: 10 },
    parts: [{ partKey: 'FIN_PLATE', shape: 'RECT_PLATE', material: 'S355', thicknessMm: 10, lengthXjMm: 100, heightZjMm: 170, originLocalMm: { xj: 3, yj: 3, zj: 0 } }],
    boltGroups: [{ groupKey: 'WEB_BOLTS', grade: 'ISO 898-1 8.8', diameterMm: 20, holeDiameterMm: 22, rows: 3, cols: 1, firstBoltXjMm: 53, pitchZjMm: 55, minEdgeEndMm: 30 }],
    welds: [{ weldKey: 'FIN_PLATE_TO_MAIN_BEAM_WEB', legMm: 6, sides: 'BOTH_SIDES', allAround: false, seamStartLocalMm: { xj: 3, yj: 3, zj: -85 }, seamEndLocalMm: { xj: 3, yj: 3, zj: 85 } }],
  },
  'TPL-TRAY-CLIP-M10': {
    templateId: 'TPL-TRAY-CLIP-M10', detailRef: 'D4', family: 'TRAY_HOLD_DOWN_CLIP', fixity: 'BEARING_CLIP',
    setbackRule: { mode: 'BEARING_GAP_MM', clearanceMm: 14.3 },
    parts: [{ partKey: 'NEOPRENE_ISOLATION_PAD', shape: 'CLIP_BRACKET', material: 'EPDM_SHORE_70A', thicknessMm: 14.3, lengthXjMm: 60, widthYjMm: 300, heightZjMm: 14.3 }],
    boltGroups: [{ groupKey: 'HOLD_DOWN_CLIPS', grade: 'SS316', diameterMm: 10, holeDiameterMm: 11, rows: 1, cols: 2, gaugeYjMm: 320 }],
    welds: [],
  },
};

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

export function parseUxmlToPlanDocument(xmlText, sourceFilename = 'model.uxml') {
  const warnings = [];
  const { schemaVersion: rawSchemaVersion, profile, readSingle, readItems } = extractXmlSections(xmlText, warnings);
  const schemaVersion = rawSchemaVersion || 'unspecified';
  if (!rawSchemaVersion) warnings.push('Missing UXML schemaVersion attribute; imported in compatibility mode (warnings only)');
  const isV1Schema = /^uxml-topology-v1(?:\.|$)/i.test(schemaVersion);
  const isV2Schema = /^uxml-topology-v2(?:\.|$)/i.test(schemaVersion);
  const detectedMajor = isV2Schema ? 'v2.1' : isV1Schema ? 'v1' : 'compat';
  if (detectedMajor === 'compat' && rawSchemaVersion) {
    warnings.push(`UXML schemaVersion "${schemaVersion}" differs from v1/v2.1; imported with compatibility warnings (no blockers)`);
  }
  const header = readSingle('Header'), units = readSingle('Units'), adapter = readSingle('Adapter');
  const rawComps = readItems('Components'), rawAnchors = readItems('Anchors'), rawPipes = readItems('Pipelines');
  const rawPorts = readItems('Ports'), rawSegs = readItems('Segments');
  const normAnchors = rawAnchors.map(a => {
    if (a?.point && typeof a.point === 'object' && !Array.isArray(a.point)) return a;
    if (Array.isArray(a?.point) && a.point.length >= 3) return { ...a, point: { x: Number(a.point[0]), y: Number(a.point[1]), z: Number(a.point[2]) } };
    if ([a?.x, a?.y, a?.z].every(v => Number.isFinite(Number(v)))) return { ...a, point: { x: Number(a.x), y: Number(a.y), z: Number(a.z) } };
    return a;
  });
  const anchors = Object.fromEntries(normAnchors.map(a => [a.id, a]));

  const sectionCatalog = {};
  for (const s of readItems('SectionCatalog')) if (s?.sectionId) sectionCatalog[s.sectionId] = s;

  const getAttr = (c, k) => c[k] ?? c.rawAttributes?.[k] ?? c.derived?.engineeringAttributes?.[k];
  const components = rawComps.map(c => {
    const rawType = String(c.type || c.normalizedType || 'PIPE').toUpperCase();
    const secRef = String(c.sectionRef || getAttr(c, 'STEEL-SECTION') || '');
    const catRef = String(getAttr(c, 'STEEL-CATALOGUE') || '');
    const isTray = rawType === 'CABLE-TRAY' || (rawType === 'STEEL-MEMBER' && (/TRAY/i.test(secRef) || /tray/i.test(catRef)));
    const a1 = anchors[c.anchorIds?.[0]]?.point, a2 = anchors[c.anchorIds?.[1]]?.point;
    const dx = a1 && a2 ? a2.x - a1.x : 0, dy = a1 && a2 ? a2.y - a1.y : 0, dz = a1 && a2 ? a2.z - a1.z : 0;
    const wpLen = Math.hypot(dx, dy, dz);
    const u = wpLen > 1e-6 ? [dx / wpLen, dy / wpLen, dz / wpLen] : [1, 0, 0];
    const orient = c.orientation || (Math.abs(u[2]) > 0.7 ? 'VERTICAL' : 'HORIZONTAL');
    const normType = isTray ? 'CABLE-TRAY' : rawType;
    if ((normType === 'STEEL-MEMBER' || normType === 'CABLE-TRAY') && secRef && !sectionCatalog[secRef]) sectionCatalog[secRef] = resolveSectionProps(secRef, warnings);
    const localFrame = c.localFrame || {
      memberAxis: u,
      majorAxis: Math.abs(u[2]) > 0.7 ? [0, -1, 0] : (Math.abs(u[0]) > 0.7 ? [0, 1, 0] : [-1, 0, 0]),
      webPlaneAxis: Math.abs(u[2]) > 0.7 ? [1, 0, 0] : [0, 0, 1],
      rollDeg: Number(getAttr(c, 'STEEL-ROLL-DEG') || 0),
      insertionPoint: String(getAttr(c, 'STEEL-INSERTION-POINT') || (normType === 'CABLE-TRAY' ? 'BOTTOM-CENTRE' : 'CENTROID')),
    };
    const mark = c.draftingRole?.memberMark || getAttr(c, 'STEEL-MARK') || c.name || c.id;
    const material = c.material || getAttr(c, 'MATERIAL') || (normType === 'CABLE-TRAY' ? 'Galvanised steel' : 'S355');
    return {
      ...c, type: normType, sectionRef: secRef || c.sectionRef, material, orientation: orient, localFrame,
      draftingRole: c.draftingRole || { discipline: normType === 'CABLE-TRAY' ? 'ELECTRICAL_REFERENCE' : 'STRUCTURAL_PRIMARY', memberMark: mark },
      physicalEnds: c.physicalEnds || { startSetbackMm: 0, endSetbackMm: 0, workPointLengthMm: +wpLen.toFixed(1), cutLengthMm: +wpLen.toFixed(1), startCope: null, endCope: null },
      _wpLenMm: wpLen,
    };
  });
  const compsById = Object.fromEntries(components.map(c => [c.id, c]));
  const cols = components.filter(c => c.type === 'STEEL-MEMBER' && c.orientation === 'VERTICAL');
  const beams = components.filter(c => c.type === 'STEEL-MEMBER' && c.orientation !== 'VERTICAL');
  const trays = components.filter(c => c.type === 'CABLE-TRAY');
  const pipes = components.filter(c => ['PIPE', 'ELBOW', 'BEND', 'TEE', 'REDUCER', 'FLANGE', 'VALVE', 'SUPPORT'].includes(c.type));

  let gridSystem = readSingle('GridSystem');
  if (!gridSystem || !gridSystem.xGrids?.length) {
    const colPts = cols.map(c => anchors[c.anchorIds?.[0]]?.point).filter(Boolean);
    const allPts = colPts.length ? colPts : components.flatMap(c => (c.anchorIds || []).map(id => anchors[id]?.point).filter(Boolean));
    const xs = clusterCoords(allPts.map(p => p.x)), ys = clusterCoords(allPts.map(p => p.y));
    const xGrids = (xs.length ? xs : [0, 6000]).map((x, i) => ({ label: String(i + 1), coordMm: x, source: 'DERIVED_FROM_ANCHORS' }));
    const yGrids = (ys.length ? ys : [0, 4000]).map((y, i) => ({ label: String.fromCharCode(65 + i), coordMm: y, source: 'DERIVED_FROM_ANCHORS' }));
    const zs = clusterCoords(beams.map(b => anchors[b.anchorIds?.[0]]?.point?.z));
    const maxBmD = beams.length ? Math.max(...beams.map(b => sectionCatalog[b.sectionRef]?.D_mm || 251.4)) : 251.4;
    const levels = [{ id: 'LVL-0', name: 'BASE PLATE UNDERSIDE', nominalZMm: 0, actualTosMm: 0, referenceKind: 'BASE' }];
    zs.forEach((z, idx) => levels.push({ id: `LVL-${idx + 1}`, name: idx === zs.length - 1 ? 'UPPER MAIN TIER' : `TIER ${idx + 1}`, nominalZMm: z, actualTosMm: +(z + maxBmD / 2).toFixed(1), referenceKind: 'STEEL_TIER' }));
    const trayZ = clusterCoords(trays.map(t => anchors[t.anchorIds?.[0]]?.point?.z))[0];
    if (trayZ !== undefined) levels.push({ id: 'LVL-CT', name: 'CABLE TRAY UNDERSIDE', nominalZMm: trayZ, actualTosMm: null, referenceKind: 'CABLE_TRAY_BOT' });
    gridSystem = { xGrids, yGrids, levels };
    warnings.push(`Synthesized ${xGrids.length}x${yGrids.length} grid system and ${zs.length} tier level(s) from ${schemaVersion}`);
  }

  const rawTpls = readItems('ConnectionTemplates');
  let connectionTemplates = rawTpls.length
    ? { ...DEFAULT_TEMPLATES, ...Object.fromEntries(rawTpls.map(t => [t.templateId, t])) }
    : { ...DEFAULT_TEMPLATES };
  let connections = readItems('Connections');
  let supports = readItems('Supports');
  let nodes = readItems('Nodes');
  let holds = readItems('HoldLedger');

  if (!connections.length && !supports.length && (cols.length || beams.length)) {
    const colSec = cols[0] ? sectionCatalog[cols[0].sectionRef] : null, bmSec = beams[0] ? sectionCatalog[beams[0].sectionRef] : null;
    const sbFl = colSec ? colSec.D_mm / 2 + 10 : 111.6, sbWb = colSec ? colSec.B_mm / 2 + 10 : 111.8, sbCp = bmSec ? bmSec.tw_mm / 2 + 10 : 13;
    const endToCol = p => cols.find(col => {
      const ca = anchors[col.anchorIds?.[0]]?.point, cb = anchors[col.anchorIds?.[1]]?.point;
      return ca && cb && Math.hypot(p.x - ca.x, p.y - ca.y) < 30 && p.z >= Math.min(ca.z, cb.z) - 20 && p.z <= Math.max(ca.z, cb.z) + 20;
    });
    const endToBeam = (selfBm, pt) => beams.find(ob => {
      if (ob.id === selfBm.id) return false;
      const a = anchors[ob.anchorIds?.[0]]?.point, b = anchors[ob.anchorIds?.[1]]?.point;
      return a && b && distPtToSeg3D(pt, a, b) < 50;
    });
    for (const col of cols) {
      const p0 = anchors[col.anchorIds?.[0]]?.point;
      supports.push({ id: `sup:${col.id}:base`, nodeId: `node:${col.id}:base`, componentId: col.id, templateId: 'TPL-BP-4M20-PINNED', detailRef: 'D1', groutMm: 25, status: 'PROVISIONAL_DEFAULT_HOLD', pointMm: p0 || { x: 0, y: 0, z: 0 } });
    }
    for (const bm of beams) {
      const p1 = anchors[bm.anchorIds?.[0]]?.point, p2 = anchors[bm.anchorIds?.[1]]?.point;
      if (!p1 || !p2) continue;
      let cut = bm._wpLenMm;
      for (const [pt, endName, sbKey] of [[p1, 'EP1', 'startSetbackMm'], [p2, 'EP2', 'endSetbackMm']]) {
        const hostCol = endToCol(pt);
        if (hostCol) {
          const isX = Math.abs(bm.localFrame.memberAxis[0]) > 0.7;
          const entryFace = isX ? 'COLUMN_FLANGE_MAJOR' : 'COLUMN_WEB_MINOR', sb = isX ? sbFl : sbWb;
          bm.physicalEnds[sbKey] = sb; cut -= sb;
          connections.push({ id: `conn:${bm.id}:${endName}`, templateId: isX ? 'TPL-FIN-MAJOR-3M20' : 'TPL-EXTFIN-MINOR-3M20', detailRef: isX ? 'D2A' : 'D2B', supportingComponentId: hostCol.id, supportedComponentId: bm.id, supportedEnd: endName, entryFace, resolvedGeometry: { setbackMm: sb, cope: null }, designForces: { basis: 'GENERAL_NOTE_DEFAULT', showOnGaPlan: false } });
        } else {
          const hostBm = endToBeam(bm, pt);
          if (hostBm) {
            bm.physicalEnds[sbKey] = sbCp; cut -= sbCp;
            const cope = { topFlange: true, bottomFlange: true, depthMm: 25, lengthMm: 85, radiusMm: 15 };
            bm.physicalEnds[endName === 'EP1' ? 'startCope' : 'endCope'] = cope;
            connections.push({ id: `conn:${bm.id}:${endName}`, templateId: 'TPL-COPED-FIN-3M20', detailRef: 'D3', supportingComponentId: hostBm.id, supportedComponentId: bm.id, supportedEnd: endName, entryFace: 'BEAM_WEB_COPED', resolvedGeometry: { setbackMm: sbCp, cope }, designForces: { basis: 'GENERAL_NOTE_DEFAULT', showOnGaPlan: false } });
          }
        }
      }
      bm.physicalEnds.cutLengthMm = +Math.max(0, cut).toFixed(1);
    }
    trays.forEach((tr, idx) => {
      const p1 = anchors[tr.anchorIds?.[0]]?.point;
      const host = p1 ? beams.find(b => { const a = anchors[b.anchorIds?.[0]]?.point, q = anchors[b.anchorIds?.[1]]?.point; return a && q && distPtToSeg3D({ ...p1, z: a.z }, a, q) < 400; }) : null;
      connections.push({ id: `conn:tray:${idx}`, templateId: 'TPL-TRAY-CLIP-M10', detailRef: 'D4', supportingComponentId: host?.id || beams[0]?.id || '', supportedComponentId: tr.id, entryFace: 'TOP_FLANGE_SEATING', resolvedGeometry: { setbackMm: 14.3, cope: null }, designForces: { basis: 'GENERAL_NOTE_DEFAULT', showOnGaPlan: false } });
    });
  }

  const doc = {
    schemaVersion, detectedMajor, upgradedTo: 'uxml-topology-v2.1', profile, sourceFilename,
    Header: header, Units: units, Adapter: adapter, GridSystem: gridSystem, SectionCatalog: sectionCatalog,
    Pipelines: rawPipes, Components: components, Anchors: anchors, Ports: rawPorts, Segments: rawSegs, Nodes: nodes,
    ConnectionTemplates: connectionTemplates, Connections: connections, Supports: supports, DrawingContract: readSingle('DrawingContract'),
    HoldLedger: holds, ComponentsById: compsById, columns: cols, beams, trays, pipes,
    warnings, validation: null,
  };
  try {
    doc.validation = validateUxmlV21Doc(doc);
  } catch (err) {
    doc.validation = { ok: false, errors: [`Validation advisory check skipped: ${err?.message || err}`] };
  }
  return doc;
}

export function serializePlanDocToFullUxmlV21(state, loadedDoc, meta, mto) {
  const webX = state.decisions.H5.value === 'WEB_PARALLEL_TO_X_GRID_AB';
  const fixity = state.decisions.H6.value;
  const isMoment = fixity === 'MOMENT_FRAME_X_AND_Y', isIntentOnly = fixity === 'INTENT_ONLY_FABRICATOR';

  const hdr = {
    ...(loadedDoc?.Header || {}),
    projectId: meta.projectId, modelId: meta.modelId, calcDocumentRef: meta.calcRef,
    createdBy: 'GLB-PCF-2.5-Editor/PlanStudio', createdAt: 'static-deterministic-export',
    axes: {
      version: 'uxml-axes/2.1',
      stored: { id: 'PSI116_XYZ_MM', up: '+Z', unit: 'mm', handedness: 'RIGHT_HANDED' },
      plantTieIn: { plantNorthDegFromPlusY: state.plantNorthDeg, originEastMm: meta.originE, originNorthMm: meta.originN, originElevMm: meta.originEL, status: state.decisions.H4.confirmed ? 'CONFIRMED' : 'ASSUMED_HOLD' },
      verticalZeroRollRule: { webDirAtRollZero: webX ? [1, 0, 0] : [0, 1, 0], majorAxisDirAtRollZero: webX ? [0, -1, 0] : [1, 0, 0], notationStandard: 'BS_EN_YY_MAJOR', status: state.decisions.H5.confirmed ? 'CONFIRMED' : 'ASSUMED_HOLD' },
    },
    datumContract: { zZeroMeaning: state.decisions.H4.value, beamElevationReference: state.decisions.H1.value === 'SHIFT_BEAMS_TO_4500_TOS' ? 'TOP_OF_STEEL' : 'CENTROID', status: state.decisions.H4.confirmed ? 'CONFIRMED' : 'ASSUMED_HOLD' },
  };
  const wrapItems = (tag, arr) => !arr.length ? `  <${tag}/>` : `  <${tag}>\n${arr.map(x => `    <Item data='${escapeAttrJson(x)}'/>`).join('\n')}\n  </${tag}>`;
  const grid = loadedDoc?.GridSystem || {
    xGrids: meta.xLabels.map((l, i) => ({ label: l, coordMm: i * meta.s.bayLen })),
    yGrids: meta.yLabels.map((l, i) => ({ label: l, coordMm: i * meta.s.width })),
    levels: meta.s.levels.map(l => ({ id: l.id, name: l.label, nominalZMm: l.z, referenceKind: 'STEEL_TIER' })),
  };
  const secs = loadedDoc ? Object.values(loadedDoc.SectionCatalog) : [
    { sectionId: meta.p.colSec, profileShape: 'I_SECTION', D_mm: meta.p.colD, B_mm: meta.p.colB, tw_mm: meta.p.colTw, tf_mm: meta.p.colTf, massKgPerM: meta.p.colKgM },
    { sectionId: meta.p.beamSec, profileShape: 'I_SECTION', D_mm: meta.p.bmD, B_mm: meta.p.bmB, tw_mm: meta.p.bmTw, tf_mm: meta.p.bmTf, massKgPerM: meta.p.bmKgM },
  ];

  const syncedComps = (loadedDoc?.Components || []).map(c => {
    if (c.type === 'STEEL-MEMBER' && c.orientation === 'VERTICAL') {
      return { ...c, localFrame: { ...c.localFrame, webPlaneAxis: webX ? [1, 0, 0] : [0, 1, 0], majorAxis: webX ? [0, -1, 0] : [1, 0, 0], rollDeg: webX ? 0 : 90 } };
    }
    return c;
  });
  const compsById = Object.fromEntries(syncedComps.map(c => [c.id, c]));
  const syncedSupports = (loadedDoc?.Supports || []).map(sup => ({
    ...sup,
    templateId: isIntentOnly ? 'INTENT_ONLY' : isMoment ? 'TPL-BP-STIFF-8M24' : sup.templateId,
    detailRef: isIntentOnly ? 'INTENT' : isMoment ? 'D1M' : sup.detailRef,
  }));
  const syncedConns = isIntentOnly ? [] : (loadedDoc?.Connections || []).map(c => {
    if (c.detailRef === 'D2A' || c.detailRef === 'D2B' || c.detailRef === 'D2M') {
      const bm = compsById[c.supportedComponentId], col = compsById[c.supportingComponentId];
      let nextFace = c.entryFace;
      if (bm?.localFrame && col?.localFrame) {
        const dot = Math.abs(bm.localFrame.memberAxis[0] * col.localFrame.webPlaneAxis[0] + bm.localFrame.memberAxis[1] * col.localFrame.webPlaneAxis[1]);
        nextFace = dot > 0.99 ? 'COLUMN_FLANGE_MAJOR' : 'COLUMN_WEB_MINOR';
      }
      if (isMoment) return { ...c, entryFace: nextFace, templateId: 'TPL-MOMENT-ENDPLATE-6M20', detailRef: 'D2M' };
      const isFlange = nextFace === 'COLUMN_FLANGE_MAJOR';
      return { ...c, entryFace: nextFace, templateId: isFlange ? 'TPL-FIN-MAJOR-3M20' : 'TPL-EXTFIN-MINOR-3M20', detailRef: isFlange ? 'D2A' : 'D2B' };
    }
    return c;
  });

  const holds = Object.entries(state.decisions).map(([holdId, d]) => ({
    holdId, category: d.cat, status: d.confirmed ? 'RESOLVED' : 'PROVISIONAL_DEFAULT',
    skipAllowed: true, activeValue: d.value, defaultApplied: d.fallback,
    description: (d.options.find(o => o.v === d.value) || d.options[0]).txt,
  }));
  const mtoSnap = { grossSteelKg: +mto.mGross.toFixed(3), rolledSteelKg: +mto.rolledMass.toFixed(3), plateSteelKg: +mto.mPl.toFixed(3), structuralBolts: mto.totalBolts, declaredLinearWeldM: +mto.linearWeldM.toFixed(3) };
  return [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<UXML schemaVersion="uxml-topology-v2.1" profile="UXML-STRUCTURAL-CAD-FULL">',
    `  <Header data='${escapeAttrJson(hdr)}'/>`,
    `  <Units data='${escapeAttrJson(loadedDoc?.Units || { coordinates: 'MM', length: 'MM', weight: 'KG', force: 'kN', moment: 'kN-m' })}'/>`,
    `  <Adapter data='${escapeAttrJson({ ...(loadedDoc?.Adapter || {}), schema: 'piping-adapter/v2.1', upgradedFrom: loadedDoc?.schemaVersion || 'preset' })}'/>`,
    `  <GridSystem data='${escapeAttrJson(grid)}'/>`,
    wrapItems('SectionCatalog', secs),
    wrapItems('Pipelines', loadedDoc?.Pipelines || []),
    wrapItems('Components', syncedComps),
    wrapItems('Anchors', loadedDoc ? Object.values(loadedDoc.Anchors) : []),
    wrapItems('Ports', loadedDoc?.Ports || []),
    wrapItems('Segments', loadedDoc?.Segments || []),
    wrapItems('Nodes', loadedDoc?.Nodes || []),
    wrapItems('ConnectionTemplates', Object.values(loadedDoc?.ConnectionTemplates || DEFAULT_TEMPLATES)),
    wrapItems('Connections', syncedConns),
    wrapItems('Supports', syncedSupports),
    `  <DrawingContract data='${escapeAttrJson({ ...(loadedDoc?.DrawingContract || {}), sheets: ['SHT-01 GA', 'SHT-02 Details', 'SHT-03 MTO & Holds'] })}'/>`,
    wrapItems('HoldLedger', holds),
    `  <MtoSnapshot data='${escapeAttrJson(mtoSnap)}'/>`,
    '</UXML>\n',
  ].join('\n');
}
