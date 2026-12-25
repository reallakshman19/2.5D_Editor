// MTO computation, 3D dimension chains, topological splitting, and R0-R2 anti-clash annotation placement.
import { FAB_TYPES, FITTING_TYPES, VALVE_CATS } from './iso-hlr-math.js';

export function evalTemplate(tpl, props) {
  return String(tpl || '').replace(/\{([^}]+)\}/g, (_, k) => {
    const v = props?.[k.trim()];
    return v !== undefined && v !== null ? String(v) : '';
  }).trim();
}

export function approxWMm(s, szMm, bold) {
  const str = String(s || ''); let w = 0;
  for (let i = 0; i < str.length; i++) {
    const c = str[i];
    w += 'ilI|.,:\'"! '.includes(c) ? 0.30 : ('mwMW@'.includes(c) ? 0.80 : ('0123456789-_/()[]+'.includes(c) ? 0.56 : 0.62));
  }
  return w * szMm * (bold ? 1.07 : 1.0);
}

export function truncateForCol(text, colWMm, fzMm, bold) {
  let s = String(text ?? '');
  if (approxWMm(s, fzMm, bold) <= colWMm) return s;
  while (s.length > 2 && approxWMm(s + '..', fzMm, bold) > colWMm) s = s.slice(0, -1);
  return s.length <= 2 ? s : s + '..';
}

const rectOverlap = (a, b, pad = 1.0) => !(a[2] + pad <= b[0] || b[2] + pad <= a[0] || a[3] + pad <= b[1] || b[3] + pad <= a[1]);
const segsIntersectCoords = (ax, ay, bx, by, cx, cy, dx, dy) => {
  const ux = bx - ax, uy = by - ay, vx = dx - cx, vy = dy - cy;
  const d1 = ux * (cy - ay) - uy * (cx - ax), d2 = ux * (dy - ay) - uy * (dx - ax);
  if (!((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0))) return false;
  const d3 = vx * (ay - cy) - vy * (ax - cx), d4 = vx * (by - cy) - vy * (bx - cx);
  return (d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0);
};
const segHitsRect = (x0, y0, x1, y1, r, pad = 0) => {
  const rx0 = r[0] - pad, ry0 = r[1] - pad, rx1 = r[2] + pad, ry1 = r[3] + pad;
  if ((x0 < rx0 && x1 < rx0) || (x0 > rx1 && x1 > rx1) || (y0 < ry0 && y1 < ry0) || (y0 > ry1 && y1 > ry1)) return false;
  if ((x0 >= rx0 && x0 <= rx1 && y0 >= ry0 && y0 <= ry1) || (x1 >= rx0 && x1 <= rx1 && y1 >= ry0 && y1 <= ry1)) return true;
  return segsIntersectCoords(x0, y0, x1, y1, rx0, ry0, rx1, ry0)
    || segsIntersectCoords(x0, y0, x1, y1, rx1, ry0, rx1, ry1)
    || segsIntersectCoords(x0, y0, x1, y1, rx1, ry1, rx0, ry1)
    || segsIntersectCoords(x0, y0, x1, y1, rx0, ry1, rx0, ry0);
};

export function boundsOfSegs(segs, includeIds) {
  const idSet = includeIds ? new Set(includeIds) : null;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity, used = 0;
  for (const s of segs) {
    if (idSet && !idSet.has(s[4])) continue;
    minX = Math.min(minX, s[0], s[2]); maxX = Math.max(maxX, s[0], s[2]);
    minY = Math.min(minY, s[1], s[3]); maxY = Math.max(maxY, s[1], s[3]);
    used++;
  }
  if (!used) for (const s of segs) {
    minX = Math.min(minX, s[0], s[2]); maxX = Math.max(maxX, s[0], s[2]);
    minY = Math.min(minY, s[1], s[3]); maxY = Math.max(maxY, s[1], s[3]);
  }
  if (!Number.isFinite(minX)) return { minX: -100, minY: -100, maxX: 100, maxY: 100, cx: 0, cy: 0, w: 200, h: 200 };
  return { minX, minY, maxX, maxY, cx: (minX + maxX) / 2, cy: (minY + maxY) / 2, w: Math.max(10, maxX - minX), h: Math.max(10, maxY - minY) };
}

export function niceScaleBar(effScale, maxBarMm = 50) {
  const maxW = effScale * maxBarMm, exp = Math.floor(Math.log10(Math.max(1, maxW)));
  let best = 10 ** exp;
  for (const f of [1, 2, 5, 10]) { const cand = f * 10 ** exp; if (cand <= maxW * 1.05) best = cand; }
  return { barW: best / effScale, label: best >= 1000 ? `${+(best / 1000).toFixed(2)} m` : `${Math.round(best)} mm` };
}

function clipSegToCircle(x0, y0, x1, y1, cx, cy, r) {
  const dx = x1 - x0, dy = y1 - y0, a = dx * dx + dy * dy; if (a < 1e-9) return null;
  const fx = x0 - cx, fy = y0 - cy, b = 2 * (fx * dx + fy * dy), c = fx * fx + fy * fy - r * r;
  const disc = b * b - 4 * a * c; if (disc <= 0) return null;
  const sd = Math.sqrt(disc), t0 = Math.max(0, (-b - sd) / (2 * a)), t1 = Math.min(1, (-b + sd) / (2 * a));
  return t1 - t0 < 1e-4 ? null : [t0, t1];
}

export function clipSegToCirclesUnion(x0, y0, x1, y1, circles) {
  const ivs = [];
  for (const [cx, cy, r] of circles) { const h = clipSegToCircle(x0, y0, x1, y1, cx, cy, r); if (h) ivs.push(h); }
  if (!ivs.length) return [];
  ivs.sort((a, b) => a[0] - b[0]);
  const m = [ivs[0]];
  for (let i = 1; i < ivs.length; i++) {
    if (ivs[i][0] <= m[m.length - 1][1]) m[m.length - 1][1] = Math.max(m[m.length - 1][1], ivs[i][1]);
    else m.push(ivs[i]);
  }
  return m.map(([t0, t1]) => [x0 + (x1 - x0) * t0, y0 + (y1 - y0) * t0, x0 + (x1 - x0) * t1, y0 + (y1 - y0) * t1]);
}

export function clipSegToRect2D(x0, y0, x1, y1, r) {
  const dx = x1 - x0, dy = y1 - y0; let t0 = 0, t1 = 1;
  for (const [p, q] of [[-dx, x0 - r[0]], [dx, r[2] - x0], [-dy, y0 - r[1]], [dy, r[3] - y0]]) {
    if (Math.abs(p) < 1e-9) { if (q < 0) return null; }
    else { const t = q / p; if (p < 0) { if (t > t1) return null; if (t > t0) t0 = t; } else { if (t < t0) return null; if (t < t1) t1 = t; } }
  }
  return t1 - t0 < 1e-4 ? null : [x0 + dx * t0, y0 + dy * t0, x0 + dx * t1, y0 + dy * t1];
}

export function buildDimensionChains(scene, includeIds) {
  const idSet = includeIds ? new Set(includeIds) : null;
  const active = idSet ? scene.instances.filter(x => idSet.has(x.id)) : scene.instances;
  const pipes = active.filter(x => x.pipe), allPipes = scene.instances.filter(x => x.pipe);
  const groups = new Map();
  for (const inst of pipes) {
    const ax = inst.pipe.axis, ot = [0, 1, 2].filter(k => k !== ax);
    const key = `${inst.line}|${ax}|${Math.round(inst.pipe.p0[ot[0]] / 5) * 5}|${Math.round(inst.pipe.p0[ot[1]] / 5) * 5}`;
    if (!groups.has(key)) groups.set(key, { line: inst.line, ax, ot, grp: [] });
    groups.get(key).grp.push(inst);
  }
  const chains = [];
  for (const { line, ax, ot, grp } of groups.values()) {
    const cMin = Math.min(...grp.map(it => Math.min(it.pipe.p0[ax], it.pipe.p1[ax])));
    const cMax = Math.max(...grp.map(it => Math.max(it.pipe.p0[ax], it.pipe.p1[ax])));
    if (cMax - cMin < 250) continue;
    const base = [0, 0, 0]; base[ot[0]] = grp[0].pipe.p0[ot[0]]; base[ot[1]] = grp[0].pipe.p0[ot[1]];
    const snapEnd = (val, dir) => {
      const pt = [...base]; pt[ax] = val; let bestVal = val, bestDist = 320;
      for (const other of scene.instances) {
        if (other.comp !== 'ELBOW' && other.comp !== 'TEE') continue;
        const g = Math.hypot(Math.max(0, other.bmin[0] - pt[0], pt[0] - other.bmax[0]), Math.max(0, other.bmin[1] - pt[1], pt[1] - other.bmax[1]), Math.max(0, other.bmin[2] - pt[2], pt[2] - other.bmax[2]));
        if (g < 40) for (const pa of allPipes) {
          if (pa.pipe.axis === ax) continue;
          const g2 = Math.hypot(Math.max(0, other.bmin[0] - pa.bmax[0], pa.bmin[0] - other.bmax[0]), Math.max(0, other.bmin[1] - pa.bmax[1], pa.bmin[1] - other.bmax[1]), Math.max(0, other.bmin[2] - pa.bmax[2], pa.bmin[2] - other.bmax[2]));
          if (g2 < 40) {
            const cc = Math.round(pa.pipe.p0[ax]);
            if (((dir < 0 && cc < val) || (dir > 0 && cc > val)) && Math.abs(cc - val) < bestDist) { bestDist = Math.abs(cc - val); bestVal = cc; }
          }
        }
      }
      return bestVal;
    };
    const sMin = snapEnd(cMin, -1), sMax = snapEnd(cMax, +1);
    const pStart = [...base], pEnd = [...base]; pStart[ax] = sMin; pEnd[ax] = sMax;
    const stations = [sMin, sMax];
    for (const other of active) {
      if (other.line !== line || ['PIPE', 'ELBOW', 'FLANGE', 'GASKET', 'ANCHOR'].includes(other.comp)) continue;
      if (Math.hypot(other.orig[ot[0]] - base[ot[0]], other.orig[ot[1]] - base[ot[1]]) < 180) {
        const va = Math.round(((other.comp === 'TEE' || other.comp === 'VALVE') ? other.center[ax] : other.orig[ax]) / 10) * 10;
        if (va > sMin + 150 && va < sMax - 150) stations.push(va);
      }
    }
    stations.sort((a, b) => a - b);
    const clean = [stations[0]];
    for (let i = 1; i < stations.length; i++) if (stations[i] - clean[clean.length - 1] >= 80) clean.push(stations[i]);
    if (Math.abs(clean[clean.length - 1] - sMax) < 80) clean[clean.length - 1] = sMax;
    const repPipe = grp.reduce((a, b) => (b.pipe.lengthMm > a.pipe.lengthMm ? b : a), grp[0]);
    chains.push({ line, ax, base, pStart, pEnd, overallMm: Math.round(sMax - sMin), stations: clean, repPipe });
  }
  return chains;
}

export function findBestSplitJunction(scene, idsArr) {
  const pref = { TEE: 0, REDUCER: 1, VALVE: 2, ELBOW: 3 };
  let best = null;
  for (const cid of idsArr) {
    const inst = scene.instances[cid];
    if (!inst || !(inst.comp in pref)) continue;
    const rem = new Set(idsArr); rem.delete(cid);
    const comps = [], visited = new Set();
    for (const st of Array.from(rem).sort((a, b) => a - b)) {
      if (visited.has(st)) continue;
      const q = [st], cc = []; visited.add(st);
      while (q.length) { const u = q.shift(); cc.push(u); for (const v of scene.adj[u]) if (rem.has(v) && !visited.has(v)) { visited.add(v); q.push(v); } }
      comps.push(cc);
    }
    if (comps.length < 2) continue;
    comps.sort((a, b) => Math.min(...a) - Math.min(...b));
    const p1 = [...comps[0], cid].sort((a, b) => a - b), p2 = comps.slice(1).flat().sort((a, b) => a - b);
    if (p1.length < 3 || p2.length < 3) continue;
    const sc = pref[inst.comp] * 0.35 + Math.abs(p1.length - p2.length) / Math.max(1, idsArr.length);
    if (!best || sc < best.sc) best = { sc, cid, p1, p2 };
  }
  return best;
}

export function deriveContinuations(scene, sheets) {
  const detail = sheets.map((s, idx) => ({ idx, s })).filter(x => Array.isArray(x.s.includeIds));
  sheets.forEach(s => { s.continuations = []; });
  for (const a of detail) {
    const seen = new Set();
    for (const b of detail) {
      if (a.idx === b.idx) continue;
      const setB = new Set(b.s.includeIds);
      for (const u of a.s.includeIds) for (const v of scene.adj[u]) {
        if (!setB.has(v)) continue;
        const iu = scene.instances[u], iv = scene.instances[v];
        const junc = (iu.comp === 'TEE' || iu.comp === 'REDUCER') ? iu : ((iv.comp === 'TEE' || iv.comp === 'REDUCER') ? iv : iu);
        let tag = junc.meta.ComponentId || junc.comp; if (tag.length > 10) tag = junc.comp;
        const pk = `${b.idx}|${tag}`; if (seen.has(pk)) continue; seen.add(pk);
        const pt3 = (junc.comp === 'TEE' || junc.comp === 'VALVE') ? junc.center : junc.orig;
        a.s.continuations.push({ targetSheet: b.idx + 1, junctionId: junc.id, tag, label: `${b.idx > a.idx ? 'CONT. ON' : 'CONT. FROM'} SHT ${b.idx + 1} (${tag})`, pt3: pt3.map(x => +x.toFixed(1)) });
      }
    }
  }
}

/** What the rows weigh together. A row with an unknown weight makes the total partial, never zero. */
export function mtoWeightTotal(rows) {
  const items = rows.filter(r => r.kind === 'item'), open = items.filter(r => r.wtOpen).length;
  const kg = items.reduce((s, r) => s + r.wtVal, 0);
  return { kg, open, text: !open ? `${kg.toFixed(1)} kg` : kg > 0 ? `${kg.toFixed(1)} kg + ${open} NOT STATED` : 'NOT STATED' };
}

export function buildMtoRows(scene, includeIds, st, lineVisible) {
  const idSet = includeIds ? new Set(includeIds) : null;
  const cats = st.mtoIncludeCats || { pipe: true, fittings: true, valvesFlanges: true, supports: true };
  const order = { PIPE: 1, ELBOW: 2, TEE: 3, REDUCER: 4, OLET: 5, FLANGE: 6, GASKET: 7, VALVE: 8, SUPPORT: 9 };
  const map = new Map();
  for (const inst of scene.instances) {
    if (idSet && !idSet.has(inst.id)) continue;
    if (!idSet && lineVisible && !lineVisible[inst.line]) continue;
    const m = inst.meta, tp = m.Type || inst.comp;
    if (tp === 'LINE') continue; // a centreline is drawn, never billed
    if (tp === 'PIPE' && !cats.pipe) continue;
    if (FITTING_TYPES.has(tp) && !cats.fittings) continue;
    if (VALVE_CATS.has(tp) && !cats.valvesFlanges) continue;
    if (tp === 'SUPPORT' && !cats.supports) continue;
    const nb = m.NominalBore || '', br = m.BranchBore || m.SmallBore || '';
    const mat = m.Material || m.MATERIAL || '', sch = m.SCHEDULE || '', pcls = m['PIPING-CLASS'] || '';
    const section = FAB_TYPES.has(tp) ? 'FAB' : 'ERECT', secOrd = (!st.mtoSplitFabErect || section === 'FAB') ? 0 : 1;
    let desc = tp, key = '', isPipe = false, tag = '';
    const explicitDesc = m.Description || m.DESCRIPTION || m['ITEM-DESCRIPTION'] || '';
    if (tp === 'PIPE') {
      isPipe = true;
      desc = explicitDesc || ['PIPE', sch ? `SCH ${sch}` : '', pcls].filter(Boolean).join(' ');
      key = `${secOrd}|1|${nb}|${desc}|${pcls}|${sch}|${mat}`;
    } else if (tp === 'SUPPORT') {
      const sk = m.SupportKind || inst.comp; tag = m.ComponentId || '';
      desc = explicitDesc || (st.mtoGroupSupports ? `SUPPORT / ${sk}` : `${tag || 'SUPPORT'} (${sk})`);
      key = `${secOrd}|9|${nb}|${desc}|${pcls}|${sch}|${mat}`;
    } else {
      if (explicitDesc) desc = explicitDesc;
      else if (tp === 'TEE') desc = ['TEE', nb && br ? `${nb}x${br}` : nb, sch ? `SCH ${sch}` : ''].filter(Boolean).join(' ');
      else if (tp === 'REDUCER') desc = ['REDUCER', nb && br ? `${nb}x${br}` : (m.Name || '')].filter(Boolean).join(' ');
      else if (tp === 'ELBOW') desc = [m.ANGLE ? `${m.ANGLE} DEG` : '', m.Subtype || 'ELBOW', sch ? `SCH ${sch}` : ''].filter(Boolean).join(' ');
      else if (tp === 'VALVE') desc = [m.Subtype || m.ComponentType || 'VALVE', m['END-TYPE'] || m.EndType || '', m.RATING ? `#${m.RATING}` : ''].filter(Boolean).join(' ');
      else if (tp === 'FLANGE') desc = [m.Subtype || 'FLANGE', m.RATING ? `#${m.RATING}` : '', m.FACING || m.Facing || ''].filter(Boolean).join(' ');
      else if (tp === 'GASKET') desc = [m.Subtype || 'GASKET', m.RATING ? `#${m.RATING}` : '', m.MATERIAL || mat].filter(Boolean).join(' ');
      else if (tp === 'OLET') desc = [m.Subtype || 'OLET', (m['CATALOGUE-RECORD-ID'] || '').split('|').pop() || (br ? `x${br}` : '')].filter(Boolean).join(' ');
      else if (tp !== 'UNCLASSIFIED') desc = m['STEEL-SECTION'] || m.Name || tp;
      key = `${secOrd}|${order[tp] || 9}|${nb}|${desc}|${pcls}|${sch}|${mat}`;
    }
    let g = map.get(key);
    if (!g) { g = { secOrd, section, ord: order[tp] || 9, nb: parseInt(nb || '0', 10), nbStr: nb ? `DN${nb}` : '-', desc, pcls: pcls || '-', sch: sch || '-', mat: mat || '-', qty: 0, unit: isPipe ? 'm' : 'EA', wt: 0, hasWt: isPipe, tags: [] }; map.set(key, g); }
    if (isPipe) { g.qty += inst.pipe.lengthMm / 1000; g.wt += inst.pipe.weightKg; }
    else { g.qty += 1; if (m.weightKg) { g.wt += parseFloat(m.weightKg) || 0; g.hasWt = true; } }
    if (!(isPipe ? inst.pipe.weightKg > 0 : parseFloat(m.weightKg) > 0)) g.wtOpen = true;
    if (tag && st.mtoGroupSupports && !g.tags.includes(tag)) g.tags.push(tag);
  }
  const items = Array.from(map.values()).sort((a, b) => a.secOrd - b.secOrd || a.ord - b.ord || b.nb - a.nb || a.desc.localeCompare(b.desc)).map((g, i) => ({
    kind: 'item', pt: String(i + 1), cat: g.section, qty: g.unit === 'm' ? `${g.qty.toFixed(2)}m` : String(g.qty), size: g.nbStr,
    desc: g.tags.length ? `${g.desc} [${g.tags.join(',')}]` : g.desc, class: g.pcls, sch: g.sch, mat: g.mat,
    wt: (g.hasWt && g.wt > 0) ? g.wt.toFixed(1) : '-', wtVal: g.hasWt ? g.wt : 0, wtOpen: Boolean(g.wtOpen),
  }));
  if (!st.mtoSplitFabErect || !items.length) return items;
  const out = [];
  for (const [code, title] of [['FAB', 'FABRICATION MATERIALS'], ['ERECT', 'ERECTION MATERIALS']]) {
    const sub = items.filter(r => r.cat === code); if (!sub.length) continue;
    out.push({ kind: 'section', title, subWt: mtoWeightTotal(sub).text });
    out.push(...sub);
  }
  return out;
}

export function solveSheetAnnotations(vp, reserved, allGeoSegs, dimChains, calloutSpecs, w3p, st, labelOffsets) {
  const occupied = [...reserved], placedDims = [], dimLinesAvoid = [], placedCallouts = [], leaderSegs = [];
  let stageUsed = 'R0';
  const vx0 = vp.x, vy0 = vp.y, vx1 = vp.x + vp.w, vy1 = vp.y + vp.h;
  const pillOob = r => r[0] < vx0 + 1.5 || r[2] > vx1 - 1.5 || r[1] < vy0 + 1.5 || r[3] > vy1 - 8.5;
  const evalDimPill = (r, pb = 0.7, pg = 0.6) => {
    const oob = pillOob(r) ? 1 : 0;
    let blk = 0; for (const o of occupied) if (rectOverlap(r, o, 0.7)) blk++;
    let geo = 0; for (let i = 0; i < allGeoSegs.length; i += 2) if (segHitsRect(...allGeoSegs[i], r, pb)) geo++;
    return oob * 1e6 + blk * 1e4 + geo * 120;
  };
  if (st.dimMode !== 'off' && dimChains.length) {
    const chains = st.dimMode === 'overall' ? [...dimChains].sort((a, b) => b.overallMm - a.overallMm).slice(0, 6) : dimChains;
    const baseOff = Math.max(4, Number(st.dimOffsetMm) || 14), stepOff = Math.max(3.5, Number(st.dimStepMm) || 10);
    const dimFz = Math.max(1.4, Number(st.dimFontSizeMm) || 2.8), tickSz = Math.max(0.5, Number(st.dimTickSizeMm) || 1.8);
    for (const ch of chains) {
      const p0 = w3p(ch.pStart), p1 = w3p(ch.pEnd), dx = p1[0] - p0[0], dy = p1[1] - p0[1], L = Math.hypot(dx, dy);
      if (L < 6) continue;
      let ux = dx / L, uy = dy / L, nx = -uy, ny = ux;
      if (ux < -0.15 || (Math.abs(ux) < 0.15 && uy < 0)) { ux = -ux; uy = -uy; }
      const tryChainSide = (sNx, sNy, mMul) => {
        const off = baseOff * mMul, d0 = [p0[0] + sNx * off, p0[1] + sNy * off], d1 = [p1[0] + sNx * off, p1[1] + sNy * off];
        const mx = (d0[0] + d1[0]) / 2, my = (d0[1] + d1[1]) / 2, txt = `${ch.overallMm}`;
        const pw = Math.max(approxWMm(txt, dimFz, true) + 2.8, dimFz * 1.4), ph = dimFz + 1.8;
        const rect = [mx - pw / 2, my - ph / 2, mx + pw / 2, my + ph / 2];
        return { d0, d1, mx, my, txt, rect, sNx, sNy, pen: evalDimPill(rect) };
      };
      let ov = tryChainSide(nx, ny, 1);
      for (const [snx, sny, mul] of [[nx, ny, 1], [-nx, -ny, 1], [nx, ny, 1.38], [-nx, -ny, 1.38], [nx, ny, 1.82], [-nx, -ny, 1.82]]) {
        const cand = tryChainSide(snx, sny, mul);
        if (cand.pen < ov.pen) ov = cand;
        if (ov.pen === 0) break;
      }
      occupied.push(ov.rect); dimLinesAvoid.push([ov.d0[0], ov.d0[1], ov.d1[0], ov.d1[1]]);
      placedDims.push({ p0, p1, d0: ov.d0, d1: ov.d1, mx: ov.mx, my: ov.my, ux, uy, nx: ov.sNx, ny: ov.sNy, rect: ov.rect, txt: ov.txt, tickSz, dimFz, color: ch.repPipe.color, isChain: false });
      if (st.dimMode === 'full' && ch.stations.length >= 3 && L >= 18) {
        const st2 = ch.stations.map(sVal => { const pt = [...ch.base]; pt[ch.ax] = sVal; return { sVal, pt2: w3p(pt) }; });
        for (let k = 0; k < st2.length - 1; k++) {
          const a = st2[k], b = st2[k + 1], sl = Math.hypot(b.pt2[0] - a.pt2[0], b.pt2[1] - a.pt2[1]);
          if (sl < 7) continue;
          const sgOff = Math.max(4, baseOff - stepOff * 0.55);
          const da = [a.pt2[0] + ov.sNx * sgOff, a.pt2[1] + ov.sNy * sgOff], db = [b.pt2[0] + ov.sNx * sgOff, b.pt2[1] + ov.sNy * sgOff];
          const txt = `${Math.round(b.sVal - a.sVal)}`, smx = (da[0] + db[0]) / 2, smy = (da[1] + db[1]) / 2;
          const sgFz = dimFz * 0.86, pw = approxWMm(txt, sgFz, false) + 2.2, ph = sgFz + 1.4;
          const rect = [smx - pw / 2, smy - ph / 2, smx + pw / 2, smy + ph / 2];
          if (evalDimPill(rect) >= 9000) continue;
          occupied.push(rect); dimLinesAvoid.push([da[0], da[1], db[0], db[1]]);
          placedDims.push({ p0: a.pt2, p1: b.pt2, d0: da, d1: db, mx: smx, my: smy, ux, uy, nx: ov.sNx, ny: ov.sNy, rect, txt, tickSz: tickSz * 0.82, dimFz: sgFz, color: ch.repPipe.color, isChain: true });
        }
      }
    }
  }
  const padMm = Math.max(0.6, Math.min(3.5, Number(st.annoBoxPadMm) || 1.6)), minLdr = Math.max(8, Number(st.annoLeaderMinMm) || 14);
  const items = calloutSpecs.map(c => {
    const bw = Math.max(10, ...c.lines.map((l, idx) => approxWMm(l, c.fzMm, idx === 0))) + 2 * padMm, bh = c.lines.length * c.fzMm * 1.25 + 2 * padMm;
    return { ...c, bw, bh };
  }).sort((a, b) => a.prio - b.prio || (b.bw * b.bh) - (a.bw * a.bh));
  for (const spec of items) {
    const manual = labelOffsets?.[spec.keyId];
    if (manual) {
      const box = [spec.anchor[0] + manual.dx - spec.bw / 2, spec.anchor[1] + manual.dy - spec.bh / 2, spec.anchor[0] + manual.dx + spec.bw / 2, spec.anchor[1] + manual.dy + spec.bh / 2];
      occupied.push(box); leaderSegs.push([spec.anchor[0], spec.anchor[1], (box[0] + box[2]) / 2, (box[1] + box[3]) / 2]);
      placedCallouts.push({ spec, box, color: spec.color, isSup: spec.isSup });
      continue;
    }
    let best = null;
    const ax = spec.anchor[0], ay = spec.anchor[1], hw = spec.bw / 2, hh = spec.bh / 2;
    for (const r of [minLdr, minLdr + 10, minLdr + 22, minLdr + 36]) {
      for (let a = 0; a < 16; a++) {
        const th = (a * Math.PI) / 8, cx = ax + r * Math.cos(th), cy = ay + r * Math.sin(th);
        const box = [cx - hw, cy - hh, cx + hw, cy + hh];
        const oob = pillOob(box) ? 1 : 0;
        let blk = 0; for (let oi = 0; oi < occupied.length; oi++) if (rectOverlap(box, occupied[oi], 0.8)) blk++;
        let gHit = 0; for (let i = 0; i < allGeoSegs.length; i += 2) { const gs = allGeoSegs[i]; if (segHitsRect(gs[0], gs[1], gs[2], gs[3], box, 0.3)) gHit++; }
        let lCross = 0; for (let li = 0; li < leaderSegs.length; li++) { const l = leaderSegs[li]; if (segsIntersectCoords(ax, ay, cx, cy, l[0], l[1], l[2], l[3])) lCross++; }
        const pen = oob * 1e6 + blk * 1e4 + lCross * 900 + gHit * 75 + r * 0.4;
        if (!best || pen < best.pen) best = { pen, box, cx, cy, blk };
        if (pen < 15) break;
      }
      if (best && best.pen < 15) break;
    }
    if (best && best.blk > 0) stageUsed = 'R1';
    if (best) {
      occupied.push(best.box);
      const ex = Math.max(best.box[0], Math.min(best.box[2], spec.anchor[0])), ey = Math.max(best.box[1], Math.min(best.box[3], spec.anchor[1]));
      leaderSegs.push([spec.anchor[0], spec.anchor[1], ex, ey]);
      placedCallouts.push({ spec, box: best.box, knee: null, ex, ey, color: spec.color, isSup: spec.isSup });
    }
  }
  const clashCount = placedCallouts.filter(pc => occupied.some(o => o !== pc.box && rectOverlap(pc.box, o, 0))).length;
  return { placedDims, placedCallouts, clashCount, stageUsed };
}
