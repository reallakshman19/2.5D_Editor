// Plans and elevations of a model, from its own end points, sections and directions. Lengths in, model millimetres out.
import { endPoints, sectionOf } from './plan-standard-joints.js';

const COLOR = { steel: '#0f2238', fill: '#eef4fa', column: '#dcebf7', columnEdge: '#1e3a5f', tray: '#8c5215', pipe: '#0284c7', grid: '#94a3b8', note: '#64748b' };
const PLANE = 100, NEAR = 150;
const coords = (doc, k) => (doc.GridSystem?.[k === 'x' ? 'xGrids' : 'yGrids'] || []).filter(g => Number.isFinite(Number(g.coordMm))).map(g => ({ at: Number(g.coordMm), label: g.label }));

/** The steel as cut: the work line less its end gaps (a negative gap runs past the work point). */
function body(doc, m) {
  const e = endPoints(doc, m); if (!e) return null;
  const [a, b] = e, d = [b.x - a.x, b.y - a.y, b.z - a.z], l = Math.hypot(...d); if (!(l > 1e-6)) return null;
  const s = Number(m.physicalEnds?.startSetbackMm) || 0, t = Number(m.physicalEnds?.endSetbackMm) || 0, at = v => ({ x: a.x + (d[0] * v) / l, y: a.y + (d[1] * v) / l, z: a.z + (d[2] * v) / l });
  return s + t < l ? [at(s), at(l - t)] : [a, b];
}

/** Which plan a member belongs to, so that each one is on exactly one plan and none is dropped. */
export const levelBands = levels => levels.map((l, i) => ({ ...l, from: i === levels.length - 1 ? -Infinity : l.z - NEAR, to: i ? levels[i - 1].z - NEAR : Infinity }));

function scene(items, us, vs, gridsU, gridsV) {
  const size = items.flatMap(i => i.points || [i.a, i.b].filter(Boolean)), u = [...size.map(p => p[0]), ...us], v = [...size.map(p => p[1]), ...vs];
  const lo = a => a.reduce((m, n) => Math.min(m, n), Infinity), hi = a => a.reduce((m, n) => Math.max(m, n), -Infinity);
  return { items, gridsU, gridsV, empty: !items.length, u0: u.length ? lo(u) : 0, u1: u.length ? hi(u) : 1, v0: v.length ? lo(v) : 0, v1: v.length ? hi(v) : 1 };
}

export function planScene(doc, band) {
  const items = [], inside = z => !band || (z >= band.from && z < band.to), add = (list, kind) => {
    for (const m of list) { const e = kind === 'beam' ? body(doc, m) : endPoints(doc, m); if (e && inside(Math.min(e[0].z, e[1].z))) items.push({ kind, id: m.id, a: [e[0].x, e[0].y], b: [e[1].x, e[1].y], width: sectionOf(doc, m).B_mm || 0, mark: m.draftingRole?.memberMark || m.id }); }
  };
  add(doc.beams, 'beam'); add(doc.trays, 'tray'); add(doc.pipes, 'pipe');
  for (const c of doc.columns) {
    const e = endPoints(doc, c); if (!e) continue;
    const low = Math.min(e[0].z, e[1].z), high = Math.max(e[0].z, e[1].z); if (band && (low > band.z + NEAR || high < band.z - NEAR)) continue;
    const w = c.localFrame?.webPlaneAxis, s = sectionOf(doc, c);
    items.push({ kind: 'column', id: c.id, a: [e[0].x, e[0].y], deg: w ? (Math.atan2(w[1], w[0]) * 180) / Math.PI : null, depth: s.D_mm || 0, width: s.B_mm || 0, mark: c.draftingRole?.memberMark || c.id });
  }
  const all = [...doc.columns, ...doc.beams, ...doc.trays, ...doc.pipes].flatMap(m => endPoints(doc, m) || []), gx = coords(doc, 'x'), gy = coords(doc, 'y');
  return scene(items, all.map(p => p.x), all.map(p => p.y), gx, gy);
}

/** Looking along the other horizontal axis at the members on one grid line, or at all of them when `at` is null. */
export function elevationScene(doc, k, at = null) {
  const depthAxis = k === 'x' ? 'y' : 'x', i = k === 'x' ? 0 : 1, items = [], on = e => at === null || (Math.min(e[0][depthAxis], e[1][depthAxis]) <= at + PLANE && Math.max(e[0][depthAxis], e[1][depthAxis]) >= at - PLANE);
  for (const m of [...doc.beams, ...doc.columns]) {
    const e = body(doc, m); if (!e || !on(e)) continue;
    const s = sectionOf(doc, m), a = [e[0][k], e[0].z], b = [e[1][k], e[1].z], l = Math.hypot(b[0] - a[0], b[1] - a[1]), column = m.orientation === 'VERTICAL', web = m.localFrame?.webPlaneAxis;
    const drop = /^TOP/.test(m.localFrame?.insertionPoint || '') ? (s.D_mm || 0) / 2 : /^BOTTOM/.test(m.localFrame?.insertionPoint || '') ? -(s.D_mm || 0) / 2 : 0;
    const base = { id: m.id, mark: m.draftingRole?.memberMark || m.id, kind: column ? 'column' : 'beam' };
    if (l < 1) { const w = (s.B_mm || 0) / 2, h = (s.D_mm || 0) / 2; items.push({ ...base, endOn: true, points: [[a[0] - w, a[1] - h - drop], [a[0] + w, a[1] - h - drop], [a[0] + w, a[1] + h - drop], [a[0] - w, a[1] + h - drop]] }); continue; }
    const half = (column ? (web && Math.abs(web[i]) > Math.SQRT1_2 ? s.D_mm : s.B_mm) || 0 : s.D_mm || 0) / 2, n = [(-(b[1] - a[1]) / l) * half, ((b[0] - a[0]) / l) * half], dz = column ? 0 : drop;
    items.push({ ...base, a, b, webSeen: column && web && Math.abs(web[i]) <= Math.SQRT1_2, points: [[a[0] + n[0], a[1] + n[1] - dz], [b[0] + n[0], b[1] + n[1] - dz], [b[0] - n[0], b[1] - n[1] - dz], [a[0] - n[0], a[1] - n[1] - dz]] });
  }
  for (const [list, kind] of [[doc.trays, 'tray'], [doc.pipes, 'pipe']]) for (const m of list) { const e = endPoints(doc, m); if (e && on(e)) items.push({ kind, id: m.id, a: [e[0][k], e[0].z], b: [e[1][k], e[1].z], width: sectionOf(doc, m).D_mm || 0, mark: m.id }); }
  const all = [...doc.columns, ...doc.beams].flatMap(m => endPoints(doc, m) || []);
  return scene(items, all.map(p => p[k]), all.map(p => p.z), coords(doc, k), []);
}

/** Draws a scene to scale inside a box; what is thinner than a pen stroke keeps the stroke. */
export function drawScene(pen, sc, box, { marks = true, spots = {}, pt = 6 } = {}) {
  const scale = Math.min(box.w / Math.max(1, sc.u1 - sc.u0), box.h / Math.max(1, sc.v1 - sc.v0)), ox = box.x + (box.w - (sc.u1 - sc.u0) * scale) / 2, oy = box.y + (box.h - (sc.v1 - sc.v0) * scale) / 2;
  const P = p => [ox + (p[0] - sc.u0) * scale, oy + (p[1] - sc.v0) * scale], x0 = ox, x1 = ox + (sc.u1 - sc.u0) * scale, y0 = oy, y1 = oy + (sc.v1 - sc.v0) * scale;
  // Labels closer together than their own width are thinned out; the lines all stay.
  const spaced = (list, gap) => { let last = -Infinity; return list.filter(g => { if (g.p - last < gap) return false; last = g.p; return true; }); }, gapU = 3 + pt * 0.5;
  const us = sc.gridsU.map(g => ({ ...g, p: P([g.at, 0])[0] })).filter(g => g.p >= x0 - 3 && g.p <= x1 + 3).sort((a, b) => a.p - b.p), vs = sc.gridsV.map(g => ({ ...g, p: P([0, g.at])[1] })).filter(g => g.p >= y0 - 3 && g.p <= y1 + 3).sort((a, b) => a.p - b.p);
  for (const g of us) pen.line(g.p, y0 - 5, g.p, y1 + 4, COLOR.grid, 0.35, [3, 2]);
  for (const g of vs) pen.line(x0 - 5, g.p, x1 + 4, g.p, COLOR.grid, 0.35, [3, 2]);
  for (const g of spaced(us, gapU)) pen.text(g.p, y0 - 8.4, g.label, pt + 0.5, COLOR.steel, 'center', true);
  for (const g of spaced(vs, 3)) pen.text(x0 - 6.5, g.p - 0.8, g.label, pt + 0.5, COLOR.steel, 'right', true);
  const spot = (kind, draw) => (spots[kind] ? pen.spot({ hold: spots[kind] }, draw) : draw()), marksOk = marks && sc.items.length <= 160;
  const order = { beam: 0, tray: 1, pipe: 2, column: 3 };
  for (const it of [...sc.items].sort((a, b) => order[a.kind] - order[b.kind])) spot(it.kind, () => {
    if (it.kind === 'tray' || it.kind === 'pipe') { const [a, b] = [P(it.a), P(it.b)]; if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.6) pen.circle(a[0], a[1], 0.8, '#ffffff', COLOR[it.kind], 0.7); else pen.line(...a, ...b, COLOR[it.kind], 1.1, it.kind === 'tray' ? [4, 2] : null); return; }
    if (it.points) {
      pen.poly(it.points.map(P), it.kind === 'column' ? COLOR.column : COLOR.fill, it.kind === 'column' ? COLOR.columnEdge : COLOR.steel, 0.6);
      if (it.webSeen) pen.line(...P(it.a), ...P(it.b), COLOR.columnEdge, 0.35);
      if (marksOk && !it.endOn && it.kind === 'beam') { const [a, b] = [P(it.a), P(it.b)], w = Math.abs(b[0] - a[0]); if (w > String(it.mark).length * pt * 0.2 + 2) pen.text((a[0] + b[0]) / 2, Math.max(...it.points.map(q => P(q)[1])) + 0.7, it.mark, pt - 1.5, COLOR.columnEdge, 'center'); }
      return;
    }
    if (it.kind === 'beam') {
      const [a, b] = [P(it.a), P(it.b)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, h = Math.max(0.35, (it.width * scale) / 2), n = [(-(b[1] - a[1]) / l) * h, ((b[0] - a[0]) / l) * h];
      pen.poly([[a[0] + n[0], a[1] + n[1]], [b[0] + n[0], b[1] + n[1]], [b[0] - n[0], b[1] - n[1]], [a[0] - n[0], a[1] - n[1]]], COLOR.fill, COLOR.steel, 0.6);
      if (marksOk && l > String(it.mark).length * pt * 0.2 + 2 && Math.abs(b[0] - a[0]) > Math.abs(b[1] - a[1])) pen.text((a[0] + b[0]) / 2, (a[1] + b[1]) / 2 - h - 1.9, it.mark, pt - 1.5, COLOR.columnEdge, 'center');
      return;
    }
    // Columns are shown at least 2.6 mm deep on paper so that their direction can be read.
    const c = P(it.a), size = Math.max(1, 2.6 / Math.max(0.01, (it.depth || 200) * scale)), D = ((it.depth || 200) * scale * size) / 2, B = ((it.width || it.depth || 200) * scale * size) / 2;
    if (it.deg === null) pen.rect(c[0] - D, c[1] - D, 2 * D, 2 * D, COLOR.column, COLOR.columnEdge, 0.6);
    else pen.turned(c[0], c[1], it.deg, g => { g.poly([[-D, -B], [D, -B], [D, B], [-D, B]], COLOR.column, null); g.line(-D, 0, D, 0, COLOR.steel, 0.8); g.line(-D, -B, -D, B, COLOR.steel, 1.1); g.line(D, -B, D, B, COLOR.steel, 1.1); });
    if (marksOk) pen.text(c[0] + D + 0.6, c[1] + B + 0.5, it.mark, pt - 0.5, COLOR.steel, 'left', true);
  });
  if (sc.empty) pen.text(box.x + box.w / 2, box.y + box.h / 2, 'Nothing in the model for this view', pt + 1, COLOR.note, 'center');
  return { scale, x0, x1, y0, y1 };
}
