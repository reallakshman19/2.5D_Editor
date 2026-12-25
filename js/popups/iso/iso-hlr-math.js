// 1-axis isometric camera basis, visual clash heatmap, analytical HLR clipping, and Solid-Line ASME symbols.
import { SUPPORT_CATS } from './iso-scene-ingest.js';

export const ISO_ELEV_DEG = (Math.asin(1 / Math.sqrt(3)) * 180) / Math.PI;

export const PAPER_SIZES = {
  A3: { w: 420, h: 297, label: 'A3' }, A4: { w: 297, h: 210, label: 'A4' },
  A2: { w: 594, h: 420, label: 'A2' }, A1: { w: 841, h: 594, label: 'A1' },
  ANSIB: { w: 431.8, h: 279.4, label: 'ANSI B' },
};
export const VALVE_CATS = new Set(['VALVE', 'FLANGE', 'GASKET']);
export const FAB_TYPES = new Set(['PIPE', 'ELBOW', 'TEE', 'REDUCER', 'OLET', 'FLANGE']);
export const FITTING_TYPES = new Set(['ELBOW', 'TEE', 'REDUCER', 'OLET']);
export const MTO_COL_ORDER = ['pt', 'cat', 'qty', 'size', 'desc', 'class', 'sch', 'mat', 'wt'];
export const MTO_COL_SPECS = {
  pt: { header: 'PT', weight: 0.60, align: 'center' },
  cat: { header: 'CAT', weight: 0.75, align: 'center' },
  qty: { header: 'QTY', weight: 1.05, align: 'right' },
  size: { header: 'SIZE', weight: 1.00, align: 'center' },
  desc: { header: 'DESCRIPTION / TAGS', weight: 4.60, align: 'left' },
  class: { header: 'CLASS', weight: 1.75, align: 'left' },
  sch: { header: 'SCH', weight: 0.72, align: 'center' },
  mat: { header: 'MATL', weight: 1.25, align: 'left' },
  wt: { header: 'WT(kg)', weight: 1.15, align: 'right' },
};
export const DEFAULT_PAGE_STYLE = {
  rotAxis: 'Y', rotAngleDeg: -135.0, elevDeg: +ISO_ELEV_DEG.toFixed(3), lockIsoElev: true,
  supportScale: 1.0,
  pipeRepMode: 'profile', solidLineWidthMm: 0.85, fittingSymScale: 1.0, showWeldDots: true,
  lineTemplate: '{NominalBore} -{Pipeline}', lineLabelFreq: 'perBore', showLineLabels: true,
  suppTemplate: '{ComponentId} ({Type} / {SupportKind})', showSuppLabels: true,
  showFitLabels: false, showContLabels: true, nodeMode: 'terminals', coordStyle: 'plant',
  dimMode: 'full', dimFontSizeMm: 2.80, dimTickSizeMm: 1.80, dimTerminator: 'tick',
  dimOffsetMm: 14.0, dimStepMm: 10.0, dimExtOvershootMm: 2.4, dimLineWidthMm: 0.25,
  annoScale: 1.0, lineFontSizeMm: 2.80, suppFontSizeMm: 2.60, nodeFontSizeMm: 2.20,
  fitFontSizeMm: 2.40, contFontSizeMm: 2.50, annoLeaderTerm: 'dot', annoLeaderSizeMm: 0.85,
  annoLeaderMinMm: 12.0, annoBoxPadMm: 1.4, annoLineWidthMm: 0.25,
  mtoPos: 'tl', mtoTitle: 'BILL OF MATERIALS', mtoColumns: ['pt', 'qty', 'size', 'desc', 'mat', 'wt'],
  mtoScale: 1.0, mtoWidthMm: 148.0, mtoFontSizeMm: 2.40, mtoTitleFontSizeMm: 2.90, mtoRowHeightMm: 4.50,
  mtoGroupSupports: true, mtoSplitFabErect: false, mtoShowTotalWeight: true,
  mtoIncludeCats: { pipe: true, fittings: true, valvesFlanges: true, supports: true },
  ghostOthers: true, ghostExtentPct: 25.0, ghostShowSupports: false, ghostDashed: false, scaleMode: 'auto',
};

export function dot3(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
/** Plant north in the axes of the scene: the editor stores Y up with north on -Z, a drawing Z up with north on +Y. */
export const northDirection = rotAxis => rotAxis === 'Z' ? [0, 1, 0] : [0, 0, -1];
export function wrapAngle180(a) { const x = (((a + 180) % 360) + 360) % 360 - 180; return x === -180 ? 180 : x; }

export function cameraBasis1Axis(rotAngleDeg, rotAxis = 'Y', elevDeg = ISO_ELEV_DEG) {
  const az = (rotAngleDeg * Math.PI) / 180, el = (elevDeg * Math.PI) / 180;
  const ce = Math.cos(el), se = Math.sin(el), ca = Math.cos(az), sa = Math.sin(az);
  let eye, upRef;
  if (rotAxis === 'Z') { eye = [ce * ca, ce * sa, se]; upRef = [0, 0, 1]; }
  else if (rotAxis === 'X') { eye = [se, ce * sa, ce * ca]; upRef = [1, 0, 0]; }
  else { eye = [ce * sa, se, ce * ca]; upRef = [0, 1, 0]; }
  let rx = upRef[1] * eye[2] - upRef[2] * eye[1], ry = upRef[2] * eye[0] - upRef[0] * eye[2], rz = upRef[0] * eye[1] - upRef[1] * eye[0];
  let rl = Math.hypot(rx, ry, rz);
  if (rl < 1e-6) { rx = rotAxis === 'X' ? 0 : 1; ry = rotAxis === 'X' ? 1 : 0; rz = 0; rl = 1; }
  const R = [rx / rl, ry / rl, rz / rl];
  const ux = eye[1] * R[2] - eye[2] * R[1], uy = eye[2] * R[0] - eye[0] * R[2], uz = eye[0] * R[1] - eye[1] * R[0];
  const ul = Math.hypot(ux, uy, uz) || 1;
  return { R, U: [ux / ul, uy / ul, uz / ul], E: eye };
}

export function scoreCamera(scene, rotAngleDeg, elevDeg, rotAxis, includeIds) {
  const { R, U } = cameraBasis1Axis(rotAngleDeg, rotAxis, elevDeg);
  const idSet = includeIds ? new Set(includeIds) : null;
  const ps = [];
  for (const inst of scene.instances) {
    if (idSet && !idSet.has(inst.id)) continue;
    ps.push({ id: inst.id, kind: inst.skel.kind, r: inst.skel.r, a: [dot3(inst.skel.p0, R), dot3(inst.skel.p0, U)], b: [dot3(inst.skel.p1, R), dot3(inst.skel.p1, U)] });
  }
  let collinearMm = 0, featOcc = 0, crossings = 0;
  for (let i = 0; i < ps.length; i++) {
    const p1 = ps[i];
    for (let j = i + 1; j < ps.length; j++) {
      const p2 = ps[j];
      if (scene.adj[p1.id].has(p2.id)) continue;
      let sh = false; for (const nb of scene.adj[p1.id]) if (scene.adj[p2.id].has(nb)) { sh = true; break; }
      if (sh) continue;
      if ((p1.kind === 'pipe' || p1.kind === 'member') && (p2.kind === 'pipe' || p2.kind === 'member')) {
        const d1x = p1.b[0] - p1.a[0], d1y = p1.b[1] - p1.a[1], d2x = p2.b[0] - p2.a[0], d2y = p2.b[1] - p2.a[1];
        const L1 = Math.hypot(d1x, d1y), L2 = Math.hypot(d2x, d2y); if (L1 < 1e-3 || L2 < 1e-3) continue;
        const u1x = d1x / L1, u1y = d1y / L1, u2x = d2x / L2, u2y = d2y / L2;
        if (Math.abs(u1x * u2y - u1y * u2x) < 0.035) {
          const perp = Math.abs((p2.a[0] - p1.a[0]) * (-u1y) + (p2.a[1] - p1.a[1]) * u1x);
          if (perp < (p1.r + p2.r) * 1.45) {
            const t3 = (p2.a[0] - p1.a[0]) * u1x + (p2.a[1] - p1.a[1]) * u1y, t4 = (p2.b[0] - p1.a[0]) * u1x + (p2.b[1] - p1.a[1]) * u1y;
            const lo = Math.max(0, Math.min(t3, t4)), hi = Math.min(L1, Math.max(t3, t4));
            if (hi > lo + 10) collinearMm += hi - lo;
          }
        } else {
          const den = d1x * d2y - d1y * d2x;
          const t = ((p2.a[0] - p1.a[0]) * d2y - (p2.a[1] - p1.a[1]) * d2x) / den;
          const u = ((p2.a[0] - p1.a[0]) * d1y - (p2.a[1] - p1.a[1]) * d1x) / den;
          if (t > 0.02 && t < 0.98 && u > 0.02 && u < 0.98) crossings++;
        }
      } else if (p1.kind === 'feat' && p2.kind === 'feat') {
        if (Math.hypot(p1.a[0] - p2.a[0], p1.a[1] - p2.a[1]) < (p1.r + p2.r) * 0.72) featOcc++;
      } else {
        const pp = p1.kind === 'feat' ? p2 : p1, fp = p1.kind === 'feat' ? p1 : p2;
        const dx = pp.b[0] - pp.a[0], dy = pp.b[1] - pp.a[1], L2 = dx * dx + dy * dy; if (L2 < 1e-3) continue;
        const t = Math.max(0, Math.min(1, ((fp.a[0] - pp.a[0]) * dx + (fp.a[1] - pp.a[1]) * dy) / L2));
        if (t > 0.05 && t < 0.95 && Math.hypot(pp.a[0] + t * dx - fp.a[0], pp.a[1] + t * dy - fp.a[1]) < (pp.r + fp.r) * 0.72) featOcc++;
      }
    }
  }
  const hardCount = Math.round(collinearMm > 15 ? collinearMm / 100 : 0) + featOcc;
  return { collinearMm: +collinearMm.toFixed(1), featOcc, crossings, hardCount, score: +(collinearMm * 12 + featOcc * 800 + crossings * 35).toFixed(1) };
}

export function snapNearestZeroClash(scene, curAngle, elevDeg, rotAxis, includeIds) {
  let best = { ang: curAngle, ...scoreCamera(scene, curAngle, elevDeg, rotAxis, includeIds) };
  for (let a = -180; a <= 179; a += 2) {
    const r = scoreCamera(scene, a, elevDeg, rotAxis, includeIds);
    const d0 = Math.abs(wrapAngle180(best.ang - curAngle)), d1 = Math.abs(wrapAngle180(a - curAngle));
    if (r.score < best.score - 1 || (Math.abs(r.score - best.score) <= 1 && d1 < d0)) best = { ang: a, ...r };
  }
  return best;
}

export function getProjectedSegments(scene, hlrCache, rotAngleDeg, elevDeg, rotAxis, exactHlr, supportScale = 1.0) {
  const sSc = Math.max(0.25, Number(supportScale) || 1.0);
  const key = `${rotAngleDeg.toFixed(1)}|${Number(elevDeg).toFixed(1)}|${rotAxis}|${exactHlr ? 1 : 0}|${sSc.toFixed(2)}`;
  if (hlrCache.has(key)) return hlrCache.get(key);
  if (hlrCache.size > 24) hlrCache.clear();
  const { R, U, E } = cameraBasis1Axis(rotAngleDeg, rotAxis, elevDeg);
  const [rx, ry, rz] = R, [ux, uy, uz] = U, [ex, ey, ez] = E;
  const triList = [], candEdges = [];
  let gUmin = Infinity, gUmax = -Infinity, gVmin = Infinity, gVmax = -Infinity;
  for (const inst of scene.instances) {
    const isSupp = inst.meta.Type === 'SUPPORT' && Math.abs(sSc - 1.0) > 1e-3;
    let pvx = 0, pvy = 0, pvz = 0;
    if (isSupp) {
      pvx = Math.min(Math.max(inst.orig[0], inst.bmin[0]), inst.bmax[0]);
      pvy = Math.min(Math.max(inst.orig[1], inst.bmin[1]), inst.bmax[1]);
      pvz = Math.min(Math.max(inst.orig[2], inst.bmin[2]), inst.bmax[2]);
    }
    const vw = inst.vw, nv = vw.length / 3, us = new Float64Array(nv), vs = new Float64Array(nv), ds = new Float64Array(nv);
    for (let i = 0; i < nv; i++) {
      let x = vw[i * 3], y = vw[i * 3 + 1], z = vw[i * 3 + 2];
      if (isSupp) { x = pvx + (x - pvx) * sSc; y = pvy + (y - pvy) * sSc; z = pvz + (z - pvz) * sSc; }
      const u = x * rx + y * ry + z * rz, v = x * ux + y * uy + z * uz, d = x * ex + y * ey + z * ez;
      us[i] = u; vs[i] = v; ds[i] = d;
      if (u < gUmin) gUmin = u; if (u > gUmax) gUmax = u;
      if (v < gVmin) gVmin = v; if (v > gVmax) gVmax = v;
    }
    const fnw = inst.fnw, nt = fnw.length / 3, front = new Uint8Array(nt);
    for (let i = 0; i < nt; i++) if (fnw[i * 3] * ex + fnw[i * 3 + 1] * ey + fnw[i * 3 + 2] * ez > 1e-4) front[i] = 1;
    if (exactHlr) {
      const tris = inst.tris;
      for (let fi = 0; fi < nt; fi++) {
        if (!front[fi]) continue;
        let a = tris[fi * 3], b = tris[fi * 3 + 1], c = tris[fi * 3 + 2];
        let u0 = us[a], v0 = vs[a], d0 = ds[a], u1 = us[b], v1 = vs[b], d1 = ds[b], u2 = us[c], v2 = vs[c], d2 = ds[c];
        let area2 = (u1 - u0) * (v2 - v0) - (v1 - v0) * (u2 - u0); if (Math.abs(area2) < 1e-3) continue;
        if (area2 < 0) { [u1, u2] = [u2, u1]; [v1, v2] = [v2, v1]; [d1, d2] = [d2, d1]; [b, c] = [c, b]; area2 = -area2; }
        const ia = 1 / area2;
        triList.push({
          u0, v0, d0, u1, v1, d1, u2, v2, d2,
          gu: ((d1 - d0) * (v2 - v0) - (d2 - d0) * (v1 - v0)) * ia,
          gv: ((u1 - u0) * (d2 - d0) - (u2 - u0) * (d1 - d0)) * ia,
          umin: Math.min(u0, u1, u2), umax: Math.max(u0, u1, u2), vmin: Math.min(v0, v1, v2), vmax: Math.max(v0, v1, v2),
          dmax: Math.max(d0, d1, d2), id: inst.id, a, b, c,
        });
      }
    }
    const edges = inst.edges;
    for (let k = 0; k < edges.length; k += 5) {
      const va = edges[k], vb = edges[k + 1], f1 = edges[k + 2], f2 = edges[k + 3], isC = edges[k + 4];
      const ff1 = front[f1] === 1, ff2 = f2 !== 0xFFFFFFFF && f2 < nt ? front[f2] === 1 : false;
      if (!(isC ? (ff1 || ff2) : (ff1 !== ff2))) continue;
      const u0 = us[va], v0 = vs[va], d0 = ds[va], u1 = us[vb], v1 = vs[vb], d1 = ds[vb];
      if ((u1 - u0) ** 2 + (v1 - v0) ** 2 < 0.04) continue;
      candEdges.push({ u0, v0, d0, u1, v1, d1, id: inst.id, va, vb, line: inst.line, comp: inst.comp, color: inst.color });
    }
  }
  const outSegs = [];
  if (!exactHlr) {
    for (const e of candEdges) outSegs.push([e.u0, e.v0, e.u1, e.v1, e.id, e.line, e.comp, e.color]);
  } else {
    const GRID = 64, invCu = GRID / Math.max(1, gUmax - gUmin), invCv = GRID / Math.max(1, gVmax - gVmin);
    const grid = Array.from({ length: GRID * GRID }, () => []);
    for (let ti = 0; ti < triList.length; ti++) {
      const tr = triList[ti];
      const ix0 = Math.max(0, Math.min(GRID - 1, Math.floor((tr.umin - gUmin) * invCu))), ix1 = Math.max(0, Math.min(GRID - 1, Math.floor((tr.umax - gUmin) * invCu)));
      const iy0 = Math.max(0, Math.min(GRID - 1, Math.floor((tr.vmin - gVmin) * invCv))), iy1 = Math.max(0, Math.min(GRID - 1, Math.floor((tr.vmax - gVmin) * invCv)));
      for (let ix = ix0; ix <= ix1; ix++) for (let iy = iy0; iy <= iy1; iy++) grid[iy * GRID + ix].push(ti);
    }
    const epsD = 1.5, seen = new Int32Array(triList.length).fill(-1);
    for (let ei = 0; ei < candEdges.length; ei++) {
      const e = candEdges[ei], eu0 = e.u0, ev0 = e.v0, ed0 = e.d0, eu1 = e.u1, ev1 = e.v1, ed1 = e.d1;
      const eUmin = Math.min(eu0, eu1), eUmax = Math.max(eu0, eu1), eVmin = Math.min(ev0, ev1), eVmax = Math.max(ev0, ev1), eDmin = Math.min(ed0, ed1);
      const du = eu1 - eu0, dv = ev1 - ev0, dd = ed1 - ed0;
      const ix0 = Math.max(0, Math.min(GRID - 1, Math.floor((eUmin - gUmin) * invCu))), ix1 = Math.max(0, Math.min(GRID - 1, Math.floor((eUmax - gUmin) * invCu)));
      const iy0 = Math.max(0, Math.min(GRID - 1, Math.floor((eVmin - gVmin) * invCv))), iy1 = Math.max(0, Math.min(GRID - 1, Math.floor((eVmax - gVmin) * invCv)));
      let vis = [[0, 1]];
      for (let ix = ix0; ix <= ix1 && vis.length; ix++) {
        for (let iy = iy0; iy <= iy1 && vis.length; iy++) {
          const cell = grid[iy * GRID + ix];
          for (let ci = 0; ci < cell.length; ci++) {
            const ti = cell[ci]; if (seen[ti] === ei) continue; seen[ti] = ei;
            const tr = triList[ti];
            if (tr.dmax <= eDmin + epsD || tr.umax < eUmin || tr.umin > eUmax || tr.vmax < eVmin || tr.vmin > eVmax) continue;
            if (tr.id === e.id && (e.va === tr.a || e.va === tr.b || e.va === tr.c || e.vb === tr.a || e.vb === tr.b || e.vb === tr.c)) continue;
            let t0c = 0, t1c = 1, ok = true;
            const hxs = [tr.u0, tr.u1, tr.u2], hys = [tr.v0, tr.v1, tr.v2];
            for (let s = 0; s < 3; s++) {
              const ax = hxs[s], ay = hys[s], bx = hxs[(s + 1) % 3], by = hys[(s + 1) % 3];
              const exs = bx - ax, eys = by - ay, f0 = exs * (ev0 - ay) - eys * (eu0 - ax), df = exs * dv - eys * du;
              if (Math.abs(df) < 1e-12) { if (f0 < 0) { ok = false; break; } }
              else { const th = -f0 / df; if (df > 0) { if (th > t0c) t0c = th; } else if (th < t1c) t1c = th; if (t0c >= t1c) { ok = false; break; } }
            }
            if (!ok || t1c - t0c < 1e-4) continue;
            const ua = eu0 + du * t0c, va = ev0 + dv * t0c, da = ed0 + dd * t0c, ub = eu0 + du * t1c, vb = ev0 + dv * t1c, db = ed0 + dd * t1c;
            const ga = tr.d0 + tr.gu * (ua - tr.u0) + tr.gv * (va - tr.v0) - da - epsD, gb = tr.d0 + tr.gu * (ub - tr.u0) + tr.gv * (vb - tr.v0) - db - epsD;
            if (ga <= 0 && gb <= 0) continue;
            let o0, o1;
            if (ga > 0 && gb > 0) { o0 = t0c; o1 = t1c; }
            else { const tm = t0c + (t1c - t0c) * (ga / (ga - gb)); if (ga > 0) { o0 = t0c; o1 = tm; } else { o0 = tm; o1 = t1c; } }
            if (o1 - o0 < 1e-4) continue;
            const nv2 = [];
            for (const [ai, bi] of vis) { if (o1 <= ai || o0 >= bi) nv2.push([ai, bi]); else { if (o0 > ai + 1e-4) nv2.push([ai, o0]); if (o1 < bi - 1e-4) nv2.push([o1, bi]); } }
            vis = nv2; if (!vis.length) break;
          }
        }
      }
      for (const [ai, bi] of vis) { const x0 = eu0 + du * ai, y0 = ev0 + dv * ai, x1 = eu0 + du * bi, y1 = ev0 + dv * bi; if ((x1 - x0) ** 2 + (y1 - y0) ** 2 >= 0.25) outSegs.push([x0, y0, x1, y1, e.id, e.line, e.comp, e.color]); }
    }
  }
  const res = { segs: outSegs, R, U, E }; hlrCache.set(key, res); return res;
}

const dist3 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const nearestEnd = (inst, ref) => (dist3(inst.pipe.p0, ref) <= dist3(inst.pipe.p1, ref) ? inst.pipe.p0 : inst.pipe.p1);
const unit2d = (dx, dy) => { const L = Math.hypot(dx, dy); return L < 1e-6 ? [1, 0, 0] : [dx / L, dy / L, L]; };

export function buildSolidLine2D(scene, w3p, mmPerWorld, fittingSymScale, showWeldDots) {
  const insts = scene.instances, adj = scene.adj, symSc = Math.max(0.4, Math.min(2.5, Number(fittingSymScale) || 1.0));
  const segs = [], dots = [], upIdx = scene.upAxisAuto === 'Z' ? 2 : scene.upAxisAuto === 'X' ? 0 : 1;
  const addSeg = (inst, ax, ay, bx, by, role = 'pipe') => { if ((bx - ax) ** 2 + (by - ay) ** 2 >= 0.04) segs.push([ax, ay, bx, by, inst.id, inst.line, inst.comp, inst.color, role]); };
  const addDot = (inst, px, py) => { if (showWeldDots) dots.push([px, py, inst.id, inst.line, inst.comp, inst.color]); };
  for (const inst of insts) {
    const comp = inst.comp;
    if (inst.meta?.Type === 'SUPPORT') continue;
    const nbAll = Array.from(adj[inst.id] || []).sort((a, b) => a - b).map(j => insts[j]).filter(Boolean);
    const nbPipes = nbAll.filter(x => !!x.pipe);
    if ((comp === 'PIPE' || comp === 'STEEL-MEMBER' || comp === 'CABLE-TRAY' || comp === 'LINE') && (inst.pipe || inst.skel?.kind === 'member')) {
      const p0 = inst.pipe ? inst.pipe.p0 : inst.skel.p0, p1 = inst.pipe ? inst.pipe.p1 : inst.skel.p1;
      const [x0, y0] = w3p(p0), [x1, y1] = w3p(p1);
      addSeg(inst, x0, y0, x1, y1, 'pipe');
    } else if (comp === 'ELBOW') {
      if (nbPipes.length >= 2) {
        const pa = nbPipes[0], pb = nbPipes[1], pA = nearestEnd(pa, inst.center), pB = nearestEnd(pb, inst.center);
        const axA = pa.pipe.axis, V = [...pA]; V[axA] = pB[axA];
        const pts = [];
        for (let k = 0; k <= 8; k++) {
          const t = k / 8, mt = 1 - t;
          pts.push(w3p([mt * mt * pA[0] + 2 * mt * t * V[0] + t * t * pB[0], mt * mt * pA[1] + 2 * mt * t * V[1] + t * t * pB[1], mt * mt * pA[2] + 2 * mt * t * V[2] + t * t * pB[2]]));
        }
        for (let k = 0; k < 8; k++) addSeg(inst, pts[k][0], pts[k][1], pts[k + 1][0], pts[k + 1][1], 'pipe');
        addDot(inst, pts[0][0], pts[0][1]); addDot(inst, pts[8][0], pts[8][1]);
      } else { const [x0, y0] = w3p(inst.orig), [x1, y1] = w3p(inst.center); addSeg(inst, x0, y0, x1, y1, 'pipe'); }
    } else if (comp === 'TEE') {
      const byAx = new Map();
      for (const p of nbPipes) { const a = p.pipe.axis; if (!byAx.has(a)) byAx.set(a, []); byAx.get(a).push(p); }
      let runPipes = []; for (const arr of byAx.values()) if (arr.length > runPipes.length) runPipes = arr;
      const brPipes = nbPipes.filter(p => !runPipes.includes(p));
      if (runPipes.length >= 2) {
        const p0 = nearestEnd(runPipes[0], inst.center), p1 = nearestEnd(runPipes[1], inst.center);
        const C = [(p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2, (p0[2] + p1[2]) / 2];
        const [x0, y0] = w3p(p0), [x1, y1] = w3p(p1);
        if (brPipes.length) {
          const pb = nearestEnd(brPipes[0], C); C[runPipes[0].pipe.axis] = pb[runPipes[0].pipe.axis];
          const [cx, cy] = w3p(C), [bx, by] = w3p(pb);
          addSeg(inst, x0, y0, x1, y1, 'pipe'); addSeg(inst, cx, cy, bx, by, 'pipe');
          addDot(inst, x0, y0); addDot(inst, x1, y1); addDot(inst, bx, by);
        } else { addSeg(inst, x0, y0, x1, y1, 'pipe'); addDot(inst, x0, y0); addDot(inst, x1, y1); }
      } else {
        const [cx, cy] = w3p(inst.center);
        for (const p of nbPipes) { const [ex, ey] = w3p(nearestEnd(p, inst.center)); addSeg(inst, cx, cy, ex, ey, 'pipe'); addDot(inst, ex, ey); }
      }
    } else if (comp === 'REDUCER') {
      if (nbPipes.length >= 2) {
        let pa = nbPipes[0], pb = nbPipes[1], rA = pa.skel.r, rB = pb.skel.r;
        if (rA < rB) [pa, pb, rA, rB] = [pb, pa, rB, rA];
        const [x0, y0] = w3p(nearestEnd(pa, inst.center)), [x1, y1] = w3p(nearestEnd(pb, inst.center));
        const [ux, uy] = unit2d(x1 - x0, y1 - y0), nx = -uy, ny = ux;
        const hLg = Math.max(2.2, Math.min(6.5, rA * mmPerWorld * 1.15)) * symSc, hSm = Math.max(0.85, hLg * 0.4);
        addSeg(inst, x0 - nx * hLg, y0 - ny * hLg, x0 + nx * hLg, y0 + ny * hLg, 'symbol');
        addSeg(inst, x1 - nx * hSm, y1 - ny * hSm, x1 + nx * hSm, y1 + ny * hSm, 'symbol');
        addSeg(inst, x0 + nx * hLg, y0 + ny * hLg, x1 + nx * hSm, y1 + ny * hSm, 'symbol');
        addSeg(inst, x0 - nx * hLg, y0 - ny * hLg, x1 - nx * hSm, y1 - ny * hSm, 'symbol');
        addDot(inst, x0, y0); addDot(inst, x1, y1);
      } else { const [x0, y0] = w3p(inst.orig), [x1, y1] = w3p(inst.center); addSeg(inst, x0, y0, x1, y1, 'pipe'); }
    } else if (comp === 'OLET') {
      if (nbPipes.length >= 2) {
        const sp = [...nbPipes].sort((a, b) => a.skel.r - b.skel.r), pBr = sp[0], pHdr = sp[sp.length - 1];
        const bEnd = nearestEnd(pBr, inst.center), hax = pHdr.pipe.axis, hPt = [...pHdr.pipe.p0]; hPt[hax] = bEnd[hax];
        const [hx, hy] = w3p(hPt), [bx, by] = w3p(bEnd);
        addSeg(inst, hx, hy, bx, by, 'pipe');
        const hDir = [...hPt]; hDir[hax] += 100;
        const [h2x, h2y] = w3p(hDir), [hux, huy] = unit2d(h2x - hx, h2y - hy);
        const sw = Math.max(2.0, Math.min(5.0, pBr.skel.r * mmPerWorld * 1.9)) * symSc;
        const mx = hx + 0.65 * (bx - hx), my = hy + 0.65 * (by - hy);
        addSeg(inst, hx - hux * sw, hy - huy * sw, mx, my, 'symbol');
        addSeg(inst, hx + hux * sw, hy + huy * sw, mx, my, 'symbol');
        addDot(inst, bx, by);
      } else { const [x0, y0] = w3p(inst.orig), [x1, y1] = w3p(inst.center); addSeg(inst, x0, y0, x1, y1, 'pipe'); }
    } else if (comp === 'FLANGE') {
      const gsk = nbAll.find(x => x.comp === 'GASKET'), pAdj = nbPipes[0];
      if (pAdj) {
        const pEnd = nearestEnd(pAdj, inst.center), ax = pAdj.pipe.axis, face = [...pEnd];
        face[ax] = gsk ? gsk.orig[ax] : 2 * inst.center[ax] - pEnd[ax];
        const [x0, y0] = w3p(pEnd), [x1, y1] = w3p(face);
        addSeg(inst, x0, y0, x1, y1, 'pipe');
        let [ux, uy, L] = unit2d(x1 - x0, y1 - y0);
        if (L < 1e-4) { const f2 = [...face]; f2[ax] += 100; const [tx, ty] = w3p(f2); [ux, uy] = unit2d(tx - x1, ty - y1); }
        const nx = -uy, ny = ux, fh = Math.max(2.8, Math.min(7.5, pAdj.skel.r * mmPerWorld * 1.45)) * symSc;
        addSeg(inst, x1 - nx * fh, y1 - ny * fh, x1 + nx * fh, y1 + ny * fh, 'symbol');
        addDot(inst, x0, y0);
      }
    } else if (comp === 'GASKET') {
      if (nbAll.some(x => x.comp === 'FLANGE')) {
        const p0 = inst.orig, p1 = [p0[0] + 2 * (inst.center[0] - p0[0]), p0[1] + 2 * (inst.center[1] - p0[1]), p0[2] + 2 * (inst.center[2] - p0[2])];
        const [x0, y0] = w3p(p0), [x1, y1] = w3p(p1);
        addSeg(inst, x0, y0, x1, y1, 'pipe');
      }
    } else if (comp === 'VALVE') {
      const gsks = nbAll.filter(x => x.comp === 'GASKET'), flgs = nbAll.filter(x => x.comp === 'FLANGE');
      const ends = gsks.length >= 2 ? gsks : flgs;
      if (ends.length >= 2) {
        const pA = [...ends[0].center], pB = [...ends[1].center], d = [Math.abs(pB[0] - pA[0]), Math.abs(pB[1] - pA[1]), Math.abs(pB[2] - pA[2])];
        const vax = d[0] >= d[1] && d[0] >= d[2] ? 0 : (d[1] >= d[2] ? 1 : 2);
        const midA = pA.map((v, k) => (k === vax ? v : inst.orig[k])), midB = pB.map((v, k) => (k === vax ? v : inst.orig[k]));
        const [x0, y0] = w3p(midA), [x1, y1] = w3p(midB);
        const [ux, uy, L] = unit2d(x1 - x0, y1 - y0), nx = -uy, ny = ux;
        const bt = Math.max(2.6, Math.min(6.2, Math.max(...d) * 0.08 * mmPerWorld)) * symSc;
        const mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
        addSeg(inst, x0 - nx * bt, y0 - ny * bt, x0 + nx * bt, y0 + ny * bt, 'symbol');
        addSeg(inst, x1 - nx * bt, y1 - ny * bt, x1 + nx * bt, y1 + ny * bt, 'symbol');
        addSeg(inst, x0 - nx * bt, y0 - ny * bt, x1 + nx * bt, y1 + ny * bt, 'symbol');
        addSeg(inst, x0 + nx * bt, y0 + ny * bt, x1 - nx * bt, y1 - ny * bt, 'symbol');
        if (L > 0.1) addSeg(inst, x0 - ux * 0.6, y0 - uy * 0.6, x1 + ux * 0.6, y1 + uy * 0.6, 'symbol');
        let stMax = 0, stemTop = inst.center;
        for (let k = 0; k < inst.vw.length; k += 3) {
          const vp = [inst.vw[k], inst.vw[k + 1], inst.vw[k + 2]], sd = Math.abs(vp[upIdx] - inst.orig[upIdx]);
          if (sd > stMax) { stMax = sd; stemTop = vp; }
        }
        const [sx, sy] = w3p(stemTop), [snx, sny] = unit2d(sx - mx, sy - my), stH = Math.max(3.5, Math.min(8.5, Math.hypot(sx - mx, sy - my))) * symSc;
        const tx = mx + snx * stH, ty = my + sny * stH, px = -sny, py = snx, hw = bt * 1.1;
        addSeg(inst, mx, my, tx, ty, 'symbol');
        addSeg(inst, tx - px * hw, ty - py * hw, tx + px * hw, ty + py * hw, 'symbol');
      }
    }
  }
  return { segs, dots };
}
