// Quantities of a loaded model, counted from its own members and from the details its supports and connections are
// bound to. A value the file does not state is left out of the totals and named as a hold; nothing is filled in.
import { DEFAULT_TEMPLATES, INTENT_ONLY, isStandardDetail } from './plan-standard-details.js';
import { detailOf, endPoints, sectionOf } from './plan-standard-joints.js';
import { FROM_SOURCE, allowanceChoice, applyPlanChoices, explicitChoice } from './plan-source-edits.js';

const RHO = 7850, STUBS = { STUB_1_3000: 1, STUB_2_2000: 2, STUB_3_1500: 3 };
const UNISTRUT = { lengthM: 0.8, kgPerM: 2.4 };
const positive = v => { const n = v === null || v === undefined || v === '' ? NaN : Number(v); return Number.isFinite(n) && n > 0 ? n : null; };
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const isGrout = p => /GROUT/i.test(`${p.shape || ''} ${p.partKey || ''} ${p.material || ''}`);
const isPad = p => /CLIP_BRACKET|SHIM|PAD\b/i.test(p.shape || '') || /NEOPRENE|EPDM|PTFE/i.test(p.material || '');

/** Length, width and thickness of a plate part, whichever two of its three sizes are the face. */
export function plateSize(part) {
  const t = positive(part?.thicknessMm), faces = ['lengthXjMm', 'widthYjMm', 'heightZjMm'].map(k => positive(part?.[k])).filter(v => v !== null);
  const at = faces.findIndex(v => t !== null && Math.abs(v - t) < 1e-3);
  if (at >= 0 && faces.length > 2) faces.splice(at, 1);
  const [length = null, width = null] = faces, ok = t !== null && length !== null && width !== null && faces.length === 2;
  const qty = positive(part?.quantity) ?? 1;
  return { length, width, thickness: t, qty, volumeM3: ok ? (length * width * t) / 1e9 : null, label: [length, width, t].map(v => (v === null ? '?' : Math.round(v * 10) / 10)).join('x') };
}
export const boltCount = g => positive(g?.count ?? g?.quantity) ?? (positive(g?.rows) && positive(g?.cols) ? Number(g.rows) * Number(g.cols) : null);
export function boltSpec(g) {
  const d = positive(g?.diameterMm), hole = positive(g?.holeDiameterMm), stated = g?.specification || g?.spec;
  if (stated) return String(stated);
  return [d === null ? 'HOLD: diameter not stated' : `M${d}`, g?.grade || 'HOLD: grade not stated', hole === null ? '' : `/ hole ${hole}`].filter(Boolean).join(' ');
}
const seamLength = w => {
  const a = w?.seamStartLocalMm, b = w?.seamEndLocalMm; if (!a || !b || w.allAround) return null;
  const l = Math.hypot(...['xj', 'yj', 'zj'].map(k => Number(b[k] || 0) - Number(a[k] || 0))) / 1000;
  return l > 0 ? l * (w.sides === 'BOTH_SIDES' ? 2 : 1) : null;
};
const plateName = (t, p) => {
  const s = `${p.shape || ''} ${p.partKey || ''} ${t.family || ''}`;
  if (/STIFF/i.test(p.partKey || '')) return 'Stiffener';
  if (/BASE_PLATE/i.test(`${p.shape || ''} ${p.partKey || ''}`)) return 'Base plate';
  return /END_?PLATE/i.test(s) ? 'Moment end plate' : /COPED/i.test(s) ? 'Coped fin plate' : /EXT/i.test(s) && /FIN/i.test(s) ? 'Extended fin plate' : /FIN/i.test(s) ? 'Fin plate' : 'Plate';
};

/** Every support and connection of the edited model with the detail it is bound to. */
export function boundDetails(doc) {
  const trays = new Set(doc.trays.map(t => t.id)), out = [];
  const add = (use, item) => out.push({ use, item, id: item.templateId || null, detail: detailOf(doc, item.templateId), ref: item.detailRef || detailOf(doc, item.templateId)?.detailRef || item.templateId || '' });
  for (const s of doc.Supports) if (s.templateId) add('base', s);
  for (const c of doc.Connections) add(trays.has(c.supportedComponentId) ? 'tray' : 'joint', c);
  return out;
}

/** Bays that a tray passes over, for the stub allowance: how many, and half the width between the other grid lines. */
function stubAllowance(doc, perBay) {
  const grid = doc.GridSystem, spans = list => list.slice(1).map((v, i) => [list[i], v]);
  const xs = (grid.xGrids || []).map(g => Number(g.coordMm)).sort((a, b) => a - b), ys = (grid.yGrids || []).map(g => Number(g.coordMm)).sort((a, b) => a - b);
  let count = 0, lengthM = 0;
  for (const tray of doc.trays) {
    const e = endPoints(doc, tray); if (!e) continue;
    const alongX = Math.abs(e[1].x - e[0].x) >= Math.abs(e[1].y - e[0].y), k = alongX ? 'x' : 'y', across = alongX ? 'y' : 'x', lines = alongX ? xs : ys, other = spans(alongX ? ys : xs);
    const lo = Math.min(e[0][k], e[1][k]), hi = Math.max(e[0][k], e[1][k]), at = e[0][across], bay = other.find(([a, b]) => at >= a - 1 && at <= b + 1);
    if (!bay) continue;
    const n = spans(lines).filter(([a, b]) => Math.min(hi, b) - Math.max(lo, a) > (b - a) / 2).length * perBay;
    count += n; lengthM += (n * (bay[1] - bay[0])) / 2000;
  }
  return { count, lengthM };
}

export function computeSourceMto(state, source) {
  const { doc } = applyPlanChoices(state, source), rows = [], holds = [], hold = text => { if (!holds.includes(text)) holds.push(text); };
  const push = (cat, scope, size, qty, unit, lv, mass, basis, cls = '') => rows.push({ cat, scope, size, qty, unit, lv, mass, basis, cls });
  const group = (map, key, make) => { if (!map.has(key)) map.set(key, make()); return map.get(key); };
  const intent = explicitChoice(state, 'H6') === 'INTENT_ONLY_FABRICATOR';

  // Members, one row per use, section and material.
  let rolledMass = 0, rolledQty = 0, cutM = 0, wpM = 0;
  for (const [scope, list] of [['Columns', doc.columns], ['Beams', doc.beams]]) {
    const groups = new Map();
    for (const m of list) {
      const e = endPoints(doc, m), wp = e ? Math.hypot(e[1].x - e[0].x, e[1].y - e[0].y, e[1].z - e[0].z) : null, len = positive(m.physicalEnds?.cutLengthMm) ?? wp;
      const g = group(groups, `${m.sectionRef || ''}|${m.material || ''}`, () => ({ section: m.sectionRef, material: m.material, qty: 0, cut: 0, unknown: 0, kg: positive(sectionOf(doc, m).massKgPerM) }));
      g.qty++; if (len === null) g.unknown++; else { g.cut += len / 1000; wpM += (positive(m.physicalEnds?.workPointLengthMm) ?? wp ?? len) / 1000; }
    }
    for (const g of groups.values()) {
      const mass = g.kg === null ? null : g.cut * g.kg;
      if (g.kg === null) hold(`Section ${g.section ? `"${g.section}"` : '(none)'}: weight not stated, ${plural(g.qty, 'member')} left out of the steel weight`);
      if (g.unknown) hold(`${plural(g.unknown, 'member')} of section "${g.section || '(none)'}" has no length`);
      if (!g.material) hold(`Material not stated for ${plural(g.qty, 'member')} of section "${g.section || '(none)'}"`);
      push('Rolled steel', scope, `${g.section || 'HOLD: no section'} (${g.material || 'HOLD: material not stated'})`, g.qty, 'pcs', `${g.cut.toFixed(3)} m`, mass === null ? 'HOLD' : mass.toFixed(3), mass === null ? 'Weight per metre not stated' : 'Gross cut length x section kg/m', mass === null ? 'warn' : '');
      rolledMass += mass || 0; rolledQty += g.qty; cutM += g.cut;
    }
  }

  const bound = boundDetails(doc), clips = bound.filter(b => b.use === 'tray');
  // Allowances the user asked for. They are only meaningful under a tray.
  const stubs = STUBS[allowanceChoice(state, 'H3', doc).value] || 0, { value: tray, places = clips.length } = allowanceChoice(state, 'H2', doc);
  const extra = [];
  if (stubs && doc.trays.length) {
    const beams = [...doc.beams].reduce((m, b) => m.set(b.sectionRef, (m.get(b.sectionRef) || 0) + 1), new Map()), section = [...beams].sort((a, b) => b[1] - a[1])[0]?.[0];
    const { count, lengthM } = stubAllowance(doc, stubs), kg = positive(doc.SectionCatalog[section]?.massKgPerM);
    if (count) {
      push('Rolled steel', 'Tray stubs (H3 allowance)', `${section || 'HOLD: no section'}`, count, 'pcs', `${lengthM.toFixed(3)} m`, kg === null ? 'HOLD' : (lengthM * kg).toFixed(3), `Allowance: ${stubs} per bay, half a bay wide; not modelled`, 'warn');
      rolledMass += kg === null ? 0 : lengthM * kg; rolledQty += count; cutM += lengthM; wpM += lengthM;
      extra.push({ id: 'TPL-COPED-FIN-3M20', detail: DEFAULT_TEMPLATES['TPL-COPED-FIN-3M20'], ref: 'D3 (H3)', use: 'joint', count: count * 2 });
    } else hold('H3: no bay lies under a cable tray, so no stubs were added');
  }
  if (tray === 'UNISTRUT_41MM_RAISE_TRAY' && doc.trays.length && places) {
    const m = places * UNISTRUT.lengthM;
    push('Rolled steel', 'Tray channel (H2 allowance)', '41x41 channel', places, 'pcs', `${m.toFixed(3)} m`, (m * UNISTRUT.kgPerM).toFixed(3), `Allowance: ${UNISTRUT.lengthM} m at each tray crossing; not modelled`, 'warn');
    rolledMass += m * UNISTRUT.kgPerM; rolledQty += places; cutM += m; wpM += m;
  }
  push('Rolled steel subtotal', plural(rolledQty, 'member'), '', rolledQty, 'pcs', `${cutM.toFixed(3)} m`, rolledMass.toFixed(3), `Workpoint length ${wpM.toFixed(3)} m`, 'sub');

  // Details: count how often each is used, then take off every part, bolt group and weld of it.
  const used = new Map();
  for (const b of [...bound.filter(x => x.use !== 'tray'), ...extra]) {
    if (b.id === INTENT_ONLY) continue;
    if (!b.id) { hold(`Connection ${b.item.id || ''} names no detail`); continue; }
    if (!b.detail) { hold(`Detail "${b.id}" is used but the file does not contain it; its plates and bolts are not counted`); continue; }
    group(used, `${b.id}|${b.ref}|${b.use}`, () => ({ ...b, n: 0 })).n += b.count || 1;
  }
  const plates = new Map(), anchors = new Map(), joints = new Map(), grout = new Map(), seams = new Map(), around = new Map();
  for (const u of used.values()) {
    const scope = u.ref && u.ref !== u.id ? `${u.ref} ${u.id}` : u.id, own = isStandardDetail(u.id) && !doc.ConnectionTemplates[u.id];
    if (own) hold(`Detail ${u.id} is a Plan Studio standard detail, not one from the file`);
    if (!(u.detail.parts || []).length) hold(`Detail "${u.id}" lists no plates`);
    for (const p of u.detail.parts || []) {
      const s = plateSize(p), n = u.n * s.qty, target = isGrout(p) ? grout : isPad(p) ? null : plates; if (!target) continue;
      const g = group(target, `${scope}|${p.partKey || p.shape}|${s.label}|${p.material}`, () => ({ name: plateName(u.detail, p), scope, material: p.material, s, qty: 0, own }));
      g.qty += n;
      if (s.volumeM3 === null) hold(`Detail "${u.id}": size of ${p.partKey || p.shape || 'a part'} is not fully stated`);
      if (target === plates && !p.material) hold(`Detail "${u.id}": material of ${p.partKey || p.shape || 'a part'} is not stated`);
    }
    for (const b of u.detail.boltGroups || []) {
      const count = boltCount(b), anchor = u.use === 'base' || /ANCHOR/i.test(b.groupKey || ''), spec = boltSpec(b);
      if (count === null) hold(`Detail "${u.id}": number of bolts in ${b.groupKey || 'a group'} is not stated`);
      if (/HOLD/.test(spec)) hold(`Detail "${u.id}": ${b.groupKey || 'bolt group'} ${[/diameter/.test(spec) && 'diameter', /grade/.test(spec) && 'grade'].filter(Boolean).join(' and ')} not stated`);
      const g = group(anchor ? anchors : joints, `${scope}|${spec}|${b.groupKey}`, () => ({ scope, spec, each: count, places: 0, qty: 0 }));
      g.places += u.n; g.qty += (count || 0) * u.n;
    }
    for (const w of u.detail.welds || []) {
      const leg = positive(w.legMm), size = leg === null ? 'HOLD: size not stated' : `${leg} mm ${w.type ? String(w.type).toLowerCase() : 'fillet'}`, length = seamLength(w);
      const g = group(length === null ? around : seams, `${scope}|${size}|${w.weldKey}`, () => ({ scope, size, all: !!w.allAround, qty: 0, m: 0 }));
      g.qty += u.n; g.m += (length || 0) * u.n;
      if (leg === null) hold(`Detail "${u.id}": weld size of ${w.weldKey || 'a weld'} is not stated`);
    }
  }

  let mPl = 0, vPl = 0, plQty = 0, totalBolts = 0, linearWeldM = 0;
  for (const g of plates.values()) {
    const v = g.s.volumeM3 === null ? null : g.s.volumeM3 * g.qty, mass = v === null ? null : v * RHO;
    push(g.name, g.scope, `${g.material || 'HOLD: material not stated'} ${g.s.label}`, g.qty, 'pcs', v === null ? 'HOLD' : `${v.toFixed(6)} m3`, mass === null ? 'HOLD' : mass.toFixed(3), `${g.own ? 'Plan Studio standard detail (provisional)' : 'Detail from the file'}; volume x ${RHO} kg/m3`, mass === null ? 'warn' : '');
    mPl += mass || 0; vPl += v || 0; plQty += g.qty;
  }
  push('Plate subtotal', 'Connection plates', '', plQty, 'pcs', `${vPl.toFixed(6)} m3`, mPl.toFixed(3), intent ? 'Connections by fabricator (H6)' : plQty ? 'Gross plate weight' : 'No plate details in the model', 'sub');
  const mGross = rolledMass + mPl;
  const finish = (map, cat, unit = 'pcs') => { for (const g of map.values()) { push(cat, g.scope, g.spec, g.each === null ? 'HOLD' : g.qty, unit, '', '', g.each === null ? 'Number not stated' : `${g.each} at each of ${plural(g.places, 'place')}`, /HOLD/.test(g.spec) || g.each === null ? 'warn' : ''); totalBolts += g.qty; } };
  const grossAt = rows.length;
  finish(anchors, 'Anchor bolts'); finish(joints, 'Joint bolts');
  push('Bolt subtotal', 'Fasteners only', '', totalBolts, 'pcs', '', '', 'Number of bolts, without nut and washer weight', 'sub');
  for (const g of grout.values()) push('Grout', g.scope, `${g.material || 'Grout'} ${g.s.label}`, g.qty, 'pads', g.s.volumeM3 === null ? 'HOLD' : `${(g.s.volumeM3 * g.qty).toFixed(5)} m3`, '', 'Pad volume from the detail');
  for (const g of seams.values()) { push('Linear weld', g.scope, g.size, g.qty, 'joints', `${g.m.toFixed(3)} m`, '', 'Seam length stated in the detail', /HOLD/.test(g.size) ? 'warn' : ''); linearWeldM += g.m; }
  for (const g of around.values()) push(g.all ? 'All-around weld' : 'Weld without length', g.scope, g.size, g.qty, 'joints', '', '', g.all ? 'Perimeter weld; length not taken off' : 'Seam length not stated', 'warn');
  if (doc.trays.length || doc.pipes.length) {
    const m = doc.trays.reduce((sum, t) => { const e = endPoints(doc, t); return sum + (e ? Math.hypot(e[1].x - e[0].x, e[1].y - e[0].y, e[1].z - e[0].z) / 1000 : 0); }, 0);
    push('Reference, not counted', [doc.trays.length && `${plural(doc.trays.length, 'cable tray')} (${m.toFixed(1)} m), ${plural(clips.length, 'clip')}`, doc.pipes.length && `${plural(doc.pipes.length, 'piping item')}`].filter(Boolean).join('; '), 'Electrical / Piping', doc.trays.length + doc.pipes.length, 'items', '', '', tray === 'HOLD_PENDING_ELECTRICAL' ? 'HOLD pending Electrical interface (H2)' : 'Other disciplines; not in the steel weight', 'warn');
  }

  const based = new Set(doc.Supports.filter(s => s.templateId).map(s => s.componentId)), bare = doc.columns.filter(c => !based.has(c.id) && !doc.Connections.some(j => j.supportedComponentId === c.id));
  if (bare.length && !intent) hold(`No base is stated for ${plural(bare.length, 'column')}${bare.length <= 4 ? ` (${bare.map(c => c.draftingRole?.memberMark || c.id).join(', ')})` : ''}; none was added`);
  if (explicitChoice(state, 'H6') === 'MOMENT_FRAME_X_AND_Y') hold('H6: member cut lengths are still those of the previous details');
  for (const c of doc.Connections) if (c.reviewRequired) { hold('H5: some connections now meet the other face of a column and need checking'); break; }
  const open = rows.some(r => r.mass === 'HOLD');
  rows.splice(grossAt, 0, { cat: 'Gross steel subtotal', scope: 'Rolled members + plates', size: '', qty: rolledQty + plQty, unit: 'pcs', lv: '', mass: mGross.toFixed(3), basis: open ? 'Known weights only; see the items on hold' : doc.inferredJoints ? 'Members from the file, details provisional' : 'From the file', cls: 'total' });
  const byRef = ref => doc.Connections.filter(c => c.detailRef === ref).length;
  return { rows, rolledMass, mPl, mGross, totalBolts, linearWeldM, holds, d1Qty: bound.filter(b => b.use === 'base' && b.id !== INTENT_ONLY).length, d2aQty: byRef('D2A'), d2bQty: byRef('D2B'), d3Qty: byRef('D3'), d4Qty: clips.length };
}

/** One list of what is open and what is settled: the file's own ledger, the gaps found, and the user's choices. */
export function planHoldRegister(state, doc, mto) {
  if (!doc || state.sample !== 'uploaded') {
    return Object.entries(state.decisions).map(([id, d]) => ({ id, category: d.cat, open: !d.confirmed, status: d.confirmed ? 'CONFIRMED' : 'HOLD', text: (d.options.find(o => o.v === d.value) || d.options[0]).txt }));
  }
  const { records } = applyPlanChoices(state, doc, { header: true }), fresh = new Set(records.map(r => r.holdId));
  const closed = s => /^(RESOLVED|CONFIRMED|CLOSED|APPROVED|DONE)/i.test(s || '');
  const entry = h => ({ id: h.holdId || h.id || 'HOLD', category: h.category || 'FILE', open: !closed(h.status), status: h.status || 'HOLD', text: [h.description || h.text || h.activeValue || '', h.note].filter(Boolean).join('. ') });
  return [...doc.HoldLedger.filter(h => !fresh.has(h.holdId)).map(entry), ...(mto?.holds || []).map((text, i) => ({ id: `Q${i + 1}`, category: 'QUANTITY', open: true, status: 'HOLD', text })), ...records.map(entry)];
}
export { FROM_SOURCE };
