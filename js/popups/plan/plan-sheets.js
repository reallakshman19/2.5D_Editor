// The A3 set: GA plans and elevations, connection details, quantities and holds. Drawn with a pen, so that the
// preview and the PDF are the same drawing. Lists that do not fit continue on further sheets.
import { applyPlanChoices, forceText } from './plan-source-edits.js';
import { boltCount, boltSpec, boundDetails, planHoldRegister, plateSize } from './plan-source-mto.js';
import { buildPresetDocument } from './plan-preset-document.js';
import { INTENT_ONLY } from './plan-standard-details.js';
import { drawScene, elevationScene, levelBands, planScene } from './plan-source-views.js';
import { fitText } from './plan-sheet-pen.js';

export const SHEET_W = 420, SHEET_H = 297;
const INK = '#0f2238', GREY = '#64748b', AMBER = '#c2590a', GREEN = '#15803d', RULE = '#cbd5e1';

/** The model as drawn: the loaded one with the user's choices, or the built-in sample written out in full. */
export const drawnDocument = (state, meta, loadedDoc) => (state.sample === 'uploaded' && loadedDoc ? applyPlanChoices(state, loadedDoc).doc : buildPresetDocument(state, meta));

function frame(pen, title, sub, tag, meta) {
  pen.rect(5, 5, SHEET_W - 10, SHEET_H - 10, '#ffffff', INK, 1.1);
  pen.rect(5, SHEET_H - 20, SHEET_W - 10, 15, '#f1f5f9', INK, 0.8);
  pen.text(9, SHEET_H - 11.5, fitText(title, 292, 10.5, true), 10.5, INK, 'left', true);
  pen.text(9, SHEET_H - 16.5, fitText(sub, 292, 7), 7, GREY);
  pen.rect(SHEET_W - 105, SHEET_H - 18.5, 96, 12, '#ffffff', GREY, 0.5);
  pen.text(SHEET_W - 102, SHEET_H - 11.5, fitText(`${meta.modelId} | ${meta.p.code}`, 90, 7, true), 7, INK, 'left', true);
  pen.text(SHEET_W - 102, SHEET_H - 16.2, fitText(`Ref: ${meta.calcRef}`, 90, 6.3), 6.3, AMBER);
  pen.rect(5, 5, SHEET_W - 10, 14, '#f8fafc', INK, 0.6);
  pen.text(9, 10.2, tag, 6.8, GREY);
  pen.text(SHEET_W - 9, 10.2, fitText(`${meta.projectId} | 3D Solid Plan`, 180, 6.8, true), 6.8, INK, 'right', true);
}
const elevation = v => `EL ${v < 0 ? '' : '+'}${Math.round(v)}`;
const chunks = (list, n) => Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, i * n + n));

function compass(pen, x, y, deg) {
  pen.circle(x, y, 5, '#ffffff', INK, 0.7);
  pen.turned(x, y, -deg, g => g.poly([[0, 3.8], [-1.4, -1.8], [0, -0.7], [1.4, -1.8]], INK, null));
  pen.text(x, y - 8, `PN ${deg} deg`, 6, GREY, 'center');
}
export { compass as drawCompass };

const busiest = (doc, k) => {
  const other = k === 'x' ? 'yGrids' : 'xGrids';
  return (doc.GridSystem?.[other] || []).filter(g => Number.isFinite(Number(g.coordMm))).map(g => ({ at: Number(g.coordMm), label: g.label, n: elevationScene(doc, k, Number(g.coordMm)).items.length })).sort((a, b) => b.n - a.n)[0];
};

const QUADRANTS = [[34, 172], [238, 172], [34, 46], [238, 46]], BOX = { w: 152, h: 78 };
function quadrant(pen, i, title, sub, scene) {
  const [x, y] = QUADRANTS[i];
  pen.text(x - 22, y + 98, fitText(title, 196, 8.8, true), 8.8, INK, 'left', true);
  pen.text(x - 22, y + 93.4, fitText(sub, 196, 6.6), 6.6, GREY);
  drawScene(pen, scene, { x, y, ...BOX });
}
const cross = pen => { pen.line(210, 22, 210, 274, RULE, 0.5); pen.line(8, 148, 412, 148, RULE, 0.5); };

/** @returns {Array<{tag:string, draw:function}>} the GA sheets: two plans with two elevations, then any further levels. */
export function gaSheets(state, meta, mto, loadedDoc) {
  const doc = drawnDocument(state, meta, loadedDoc), bands = levelBands(meta.s.levels), holds = planHoldRegister(state, loadedDoc, mto), open = holds.filter(h => h.open);
  const plan = band => { const sc = planScene(doc, band), n = kind => sc.items.filter(i => i.kind === kind).length; return [band.label, [`${n('column')} columns, ${n('beam')} beams`, n('tray') && `${n('tray')} trays`, n('pipe') && `${n('pipe')} piping items`].filter(Boolean).join(', '), sc]; };
  const along = busiest(doc, 'x'), across = busiest(doc, 'y');
  const sub = `Columns ${meta.p.colSec} | Beams ${meta.p.beamSec} | ${meta.p.grade} | Origin E:${meta.originE} N:${meta.originN} EL:${meta.originEL}`;
  const first = {
    tag: 'SHT-01', draw(pen) {
      frame(pen, `${meta.projectId} - GA PROJECTION`, sub, 'SHT-01 | A3 landscape | Not to a standard scale; read dimensions from the model', meta); cross(pen);
      bands.slice(0, 2).forEach((b, i) => { const [label, count, sc] = plan(b); quadrant(pen, i, `V${i + 1} PLAN - ${label}`, count, sc); });
      if (bands.length < 2) pen.text(311, 215, 'The model has one level', 8, GREY, 'center');
      quadrant(pen, 2, `V3 ELEVATION${along ? ` ON GRID ${along.label}` : ''}`, `${elevation(0)} is model zero`, elevationScene(doc, 'x', along?.at ?? null));
      quadrant(pen, 3, `V4 CROSS-SECTION${across ? ` ON GRID ${across.label}` : ''}`, 'Looking along the X axis', elevationScene(doc, 'y', across?.at ?? null));
      compass(pen, 404, 262, meta.plantNorthDeg);
      pen.text(11, 23, fitText(open.length ? `OPEN HOLDS (${open.length}, listed on SHT-03): ${open.map(h => `${h.id} ${h.text}`).join(' | ')}` : 'NO OPEN HOLDS', 396, 6.8, true), 6.8, open.length ? AMBER : GREEN, 'left', true);
    },
  };
  return [first, ...chunks(bands.slice(2), 4).map((set, n) => ({
    tag: `SHT-01.${n + 2}`, draw(pen) {
      frame(pen, `${meta.projectId} - GA PLANS, FURTHER LEVELS`, sub, `SHT-01.${n + 2} | A3 landscape`, meta); cross(pen);
      set.forEach((b, i) => { const [label, count, sc] = plan(b); quadrant(pen, i, `PLAN - ${label}`, count, sc); });
    },
  }))];
}

const describe = weld => [Number(weld.legMm) > 0 ? `${weld.legMm} mm` : 'size on hold', weld.allAround ? 'all round' : weld.sides === 'BOTH_SIDES' ? 'both sides' : ''].filter(Boolean).join(' ');

/** One card per detail that the model is bound to, bases first. */
export function detailCards(state, meta, mto, loadedDoc) {
  const doc = drawnDocument(state, meta, loadedDoc), cards = new Map(), order = { base: 0, joint: 1, tray: 2 };
  // The samples list tray clips as another discipline's reference, so they are not steel details there.
  for (const b of boundDetails(doc)) {
    if (b.use === 'tray' && !(state.sample === 'uploaded' && loadedDoc)) continue;
    const key = `${b.id}|${b.ref}|${b.use}`, seen = cards.get(key); if (seen) { seen.count++; continue; }
    cards.set(key, { ...b, count: 1 });
  }
  return [...cards.values()].sort((a, b) => order[a.use] - order[b.use]).map(({ id, ref, detail, count, use }) => {
    const title = `${ref || id || 'NO DETAIL'} (${count}x)`, blank = { tplId: id, title, sub: id || '', wMm: 0, hMm: 0, thkMm: 0, rows: 0, cols: 0, spec: '', boltsLabel: '', weld: '', more: [] };
    if (id === INTENT_ONLY) return { ...blank, title: `BY FABRICATOR (${count}x)`, sub: 'Design intent only (H6)', boltsLabel: '0 bolts (by fabricator)', weld: 'Connections by fabricator' };
    if (!detail) return { ...blank, weld: id ? 'HOLD: the file uses this detail but does not contain it' : 'HOLD: the connection names no detail' };
    const parts = detail.parts || [], main = parts.find(p => !/GROUT|CLIP|PAD/i.test(p.shape || '')) || parts[0], size = plateSize(main || {}), group = detail.boltGroups?.[0];
    const name = p => `${p.material || 'material on hold'} ${plateSize(p).label}${plateSize(p).qty > 1 ? ` (${plateSize(p).qty}x)` : ''}`;
    return {
      ...blank, sub: `${id}${detail.family ? ` | ${detail.family}` : ''}`, wMm: size.length || 0, hMm: size.width || 0, thkMm: size.thickness || 0, rows: Number(group?.rows) || 0, cols: Number(group?.cols) || 0,
      spec: main ? `PL ${size.label} (${main.material || 'material on hold'})` : 'No plate in this detail',
      boltsLabel: (detail.boltGroups || []).map(g => `${boltCount(g) ?? '?'} x ${boltSpec(g)}`).join('; ') || 'No bolts in this detail', weld: (detail.welds || []).map(w => `Weld ${describe(w)}`).join('; ') || 'No weld in this detail',
      more: parts.filter(p => p !== main).map(p => `+ ${String(p.partKey || p.shape || 'part').replace(/_/g, ' ').toLowerCase()}: ${name(p)}`), standard: use !== 'tray' && !doc.ConnectionTemplates[id],
    };
  });
}

export function detailSheets(state, meta, mto, loadedDoc) {
  const cards = detailCards(state, meta, mto, loadedDoc), pages = cards.length ? chunks(cards, 4) : [[]];
  return pages.map((page, n) => {
    const tag = `SHT-02${n ? `.${n + 1}` : ''}`;
    return { tag, draw(pen) {
      frame(pen, `${meta.projectId} - CONNECTION DETAILS`, ['Schematic, not to scale', meta.forces && `General joint forces: ${forceText(meta.forces)}`].filter(Boolean).join(' | '), `${tag} | A3 landscape | Details the model is bound to`, meta); cross(pen);
      if (!page.length) pen.text(210, 215, 'The model states no connection details', 10, GREY, 'center');
      page.forEach((c, i) => {
        const x = i % 2 ? 222 : 18, y = i < 2 ? 160 : 32, k = Math.min(62 / Math.max(1, c.wMm), 62 / Math.max(1, c.hMm), 0.2), w = c.wMm * k, h = c.hMm * k, px = x + 6, py = y + 18;
        pen.text(x, y + 102, fitText(c.title, 180, 9.5, true), 9.5, INK, 'left', true); pen.text(x, y + 97, fitText(c.sub, 180, 7, true), 7, AMBER, 'left', true);
        if (w && h) {
          pen.rect(px, py, w, h, '#dcebf7', '#1e3a5f', 0.9);
          for (let r = 0; r < c.rows; r++) for (let q = 0; q < c.cols; q++) pen.circle(px + ((q + 0.5) / c.cols) * w, py + ((r + 0.5) / c.rows) * h, 1.5, '#ffffff', '#b91c1c', 0.85);
          pen.text(px + w / 2, py - 5, `${c.wMm}`, 6.5, GREY, 'center'); pen.text(px + w + 2, py + h / 2, `${c.hMm}`, 6.5, GREY);
        }
        [[c.spec, 7.4, INK, true], [c.boltsLabel, 7, '#1e293b'], [c.weld, 6.8, GREY], ...c.more.slice(0, 5).map(t => [t, 6.8, GREY]), ...(c.more.length > 5 ? [[`+ ${c.more.length - 5} more parts, listed on SHT-03`, 6.8, GREY]] : []), ...(c.standard ? [['Plan Studio standard detail, provisional', 6.8, AMBER, true]] : [])]
          .filter(([t]) => t).forEach(([t, pt, color, bold], j) => pen.text(x + 82, y + 78 - j * 7, fitText(t, 104, pt, bold), pt, color, 'left', !!bold));
      });
    } };
  });
}

const COLS = [['Category', 42], ['Scope', 58], ['Size / Material', 72], ['Qty', 14, 1], ['Unit', 14], ['Len / Vol', 28, 1], ['Mass kg', 24, 1], ['Status / Basis', 146]], ROW = 7.4, BOTTOM = 26;
/** Quantities and holds for the PDF; the preview shows the same rows as a web table. */
export function tableSheets(state, meta, mto, loadedDoc) {
  const holds = planHoldRegister(state, loadedDoc, mto), blocks = [...mto.rows.map(row => ({ h: ROW, row })), { h: 16, title: `HOLD LEDGER (${holds.filter(h => h.open).length} open)` }, ...holds.map(hold => ({ h: 5.4, hold }))], pages = [];
  let y = 0;
  for (const b of blocks) { if (!pages.length || y - b.h < BOTTOM) { pages.push([]); y = 264 - ROW; } pages.at(-1).push({ ...b, y }); y -= b.h; }
  return pages.map((page, n) => {
    const tag = `SHT-03${n ? `.${n + 1}` : ''}`;
    return { tag, draw(pen) {
      frame(pen, `${meta.projectId} - QUANTITIES & HOLD LEDGER`, `Gross steel: ${mto.mGross.toFixed(3)} kg | Bolts: ${mto.totalBolts} pcs | Linear weld: ${mto.linearWeldM.toFixed(3)} m${pages.length > 1 ? ` | Page ${n + 1} of ${pages.length}` : ''}`, `${tag} | A3 landscape`, meta);
      const cells = (y0, values, pt, color, bold) => { let x = 11; values.forEach((v, i) => { const [, w, right] = COLS[i]; pen.text(right ? x + w - 2 : x + 2, y0 - ROW + 2.2, fitText(v, w - 4, pt, bold), pt, color, right ? 'right' : 'left', bold); x += w; }); };
      if (page.some(b => b.row)) { pen.rect(11, 264 - ROW, 398, ROW, INK, INK, 0.4); cells(264, COLS.map(c => c[0]), 7, '#ffffff', true); }
      for (const b of page) {
        if (b.row) {
          const r = b.row; pen.rect(11, b.y - ROW, 398, ROW, { sub: '#f1f5f9', total: '#dcebf7', warn: '#fff7ed' }[r.cls] || null, RULE, 0.3);
          cells(b.y, [r.cat, r.scope, r.size, String(r.qty), r.unit, r.lv, r.mass, r.basis], 6.5, r.cls === 'warn' ? AMBER : INK, !!r.cls);
        } else if (b.title) pen.text(11, b.y - 11, b.title, 8.5, INK, 'left', true);
        else pen.text(11, b.y - 4, fitText(`${b.hold.id} [${b.hold.status}] - ${b.hold.text}`, 396, 6.8, b.hold.open), 6.8, b.hold.open ? AMBER : GREEN, 'left', b.hold.open);
      }
    } };
  });
}
