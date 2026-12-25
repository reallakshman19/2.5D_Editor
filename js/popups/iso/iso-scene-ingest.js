// Client-side ingestion for 3D DXF (BLOCK/INSERT polyfaces + MESH + LINE), DWF XML metadata lookup,
// and direct Smart 2D / 3D Edit geometry selection snapshots.

export const DEFAULT_COMP_COLORS = {
  PIPE: [46, 125, 199], ELBOW: [46, 166, 115], TEE: [56, 140, 191],
  REDUCER: [56, 140, 191], OLET: [56, 140, 191], FLANGE: [89, 99, 115],
  GASKET: [235, 204, 51], VALVE: [209, 48, 48], ANCHOR: [242, 168, 59],
  GUIDE: [23, 214, 191], REST: [247, 194, 74], LINE_STOP: [242, 168, 59],
  SUPPORT: [242, 168, 59], UNCLASSIFIED: [120, 113, 108], LINE: [100, 116, 139], SPRING_CAN: [209, 115, 255], 'STEEL-MEMBER': [100, 138, 178], 'CABLE-TRAY': [166, 112, 54],
};
export const SUPPORT_CATS = new Set(['ANCHOR', 'GUIDE', 'REST', 'LINE_STOP', 'SPRING_CAN', 'SUPPORT', 'HANGER']);
const KNOWN_COMPS = new Set(['PIPE', 'ELBOW', 'BEND', 'TEE', 'REDUCER', 'OLET', 'FLANGE', 'GASKET', 'VALVE', 'ANCHOR', 'GUIDE', 'REST', 'LINE_STOP', 'SPRING_CAN', 'SUPPORT', 'HANGER', 'STEEL-MEMBER', 'CABLE-TRAY']);

// Drawing units ISO Studio converts to mm. Anything else is read as mm and said so.
const DXF_MM_PER_UNIT = { 1: 25.4, 2: 304.8, 4: 1, 5: 10, 6: 1000, 10: 914.4, 14: 100 };
// Entities that carry no part of their own, so leaving them out loses nothing the ISO would show.
const DXF_NOTES = new Set(['TEXT', 'MTEXT', 'POINT', 'DIMENSION', 'ATTRIB', 'ATTDEF', 'VERTEX', 'SEQEND', 'LEADER', 'MULTILEADER', 'VIEWPORT']);
const SUPPORT_KINDS = { LINESTOP: 'LINE_STOP', LINE_STOP: 'LINE_STOP', SPRING: 'SPRING_CAN', SPRING_CAN: 'SPRING_CAN', REST: 'REST', GUIDE: 'GUIDE', ANCHOR: 'ANCHOR', HANGER: 'HANGER' };

/** Symbol family and printed kind of an editor support. A kind we have no symbol for keeps its own name. */
function editorSupportKind(a) {
  const stated = String(a['SUPPORT-KIND'] ?? a.SUPPORT_KIND ?? a.SUPPORT_FAMILY ?? a.supportType ?? a.SUBTYPE ?? '').trim().toUpperCase();
  const comp = SUPPORT_KINDS[stated.replace(/[\s-]+/g, '_')] || 'SUPPORT';
  return { comp, label: comp === 'LINE_STOP' ? 'LINESTOP' : comp === 'SPRING_CAN' ? 'SPRING' : stated || 'SUPPORT' };
}

export function splitLayerName(layerRaw) {
  const layer = String(layerRaw || '0').trim() || '0';
  const last = layer.lastIndexOf('_');
  if (last > 0 && KNOWN_COMPS.has(layer.slice(last + 1).toUpperCase())) {
    return { layer, line: layer.slice(0, last), comp: layer.slice(last + 1).toUpperCase() };
  }
  const first = layer.indexOf('_');
  if (first > 0) return { layer, line: layer.slice(0, first), comp: layer.slice(first + 1).toUpperCase() };
  return { layer, line: layer, comp: KNOWN_COMPS.has(layer.toUpperCase()) ? layer.toUpperCase() : 'UNCLASSIFIED' };
}

export function weldTriMesh(verts, faces, creaseDeg = 28) {
  const cosTh = Math.cos((creaseDeg * Math.PI) / 180);
  const vmap = new Map(), nv = [], remap = new Int32Array(verts.length);
  for (let i = 0; i < verts.length; i++) {
    const [x, y, z] = verts[i];
    const qx = Math.round(x * 20), qy = Math.round(y * 20), qz = Math.round(z * 20);
    let my = vmap.get(qx); if (!my) { my = new Map(); vmap.set(qx, my); }
    let mz = my.get(qy); if (!mz) { mz = new Map(); my.set(qy, mz); }
    let id = mz.get(qz);
    if (id === undefined) { id = nv.length / 3; mz.set(qz, id); nv.push(x, y, z); }
    remap[i] = id;
  }
  const tris = [], fnorms = [], ef = new Map();
  for (const f of faces) {
    const ids = f.map(idx => remap[idx]);
    for (let j = 1; j < ids.length - 1; j++) {
      const a = ids[0], b = ids[j], c = ids[j + 1];
      if (a === b || b === c || c === a) continue;
      const ax = nv[b * 3] - nv[a * 3], ay = nv[b * 3 + 1] - nv[a * 3 + 1], az = nv[b * 3 + 2] - nv[a * 3 + 2];
      const bx = nv[c * 3] - nv[a * 3], by = nv[c * 3 + 1] - nv[a * 3 + 1], bz = nv[c * 3 + 2] - nv[a * 3 + 2];
      const cx = ay * bz - az * by, cy = az * bx - ax * bz, cz = ax * by - ay * bx;
      const ln = Math.hypot(cx, cy, cz);
      if (ln < 1e-9) continue;
      const fi = tris.length / 3;
      tris.push(a, b, c);
      fnorms.push(cx / ln, cy / ln, cz / ln);
      for (const [u, w] of [[a, b], [b, c], [c, a]]) {
        const ek = u < w ? `${u},${w}` : `${w},${u}`;
        if (!ef.has(ek)) ef.set(ek, []);
        ef.get(ek).push(fi);
      }
    }
  }
  const edges = [], MISSING_FACE = 0xFFFFFFFF;
  for (const [ek, fl] of ef.entries()) {
    const [u, w] = ek.split(',').map(Number);
    if (fl.length === 1) edges.push(u, w, fl[0], MISSING_FACE, 1);
    else if (fl.length === 2) {
      const f1 = fl[0], f2 = fl[1];
      const d = fnorms[f1 * 3] * fnorms[f2 * 3] + fnorms[f1 * 3 + 1] * fnorms[f2 * 3 + 1] + fnorms[f1 * 3 + 2] * fnorms[f2 * 3 + 2];
      if (d < cosTh) edges.push(u, w, f1, f2, 1);
      else if (d < 0.9999) edges.push(u, w, f1, f2, 0);
    } else edges.push(u, w, fl[0], fl[1], 1);
  }
  return { v: new Float64Array(nv), t: new Uint32Array(tris), n: new Float32Array(fnorms), e: new Uint32Array(edges) };
}

export function makeIsoInstance(id, layer, line, comp, color, vw, fnw, tris, edges, bmin, bmax, orig, meta, endPts = null) {
  const center = [(bmin[0] + bmax[0]) / 2, (bmin[1] + bmax[1]) / 2, (bmin[2] + bmax[2]) / 2];
  const ext = [bmax[0] - bmin[0], bmax[1] - bmin[1], bmax[2] - bmin[2]];
  const m = Object.assign({ Type: SUPPORT_CATS.has(comp) ? 'SUPPORT' : comp, Pipeline: line, Name: `${line}_${comp}` }, meta || {});
  if (m.Type === 'SUPPORT' && !m.SupportKind) {
    const rf = m.RESTRAINT_FAMILY || comp;
    m.SupportKind = rf === 'LINE_STOP' ? 'LINESTOP' : rf === 'SPRING_CAN' ? 'SPRING' : (rf || m['SUPPORT-KIND'] || 'SUPPORT');
  }
  let skel, pipe = null;
  if (comp === 'PIPE' || comp === 'STEEL-MEMBER' || comp === 'CABLE-TRAY' || comp === 'LINE') {
    let p0, p1, ax = ext[0] >= ext[1] && ext[0] >= ext[2] ? 0 : (ext[1] >= ext[2] ? 1 : 2);
    if (endPts?.p0 && endPts?.p1) {
      p0 = [...endPts.p0]; p1 = [...endPts.p1];
      const dv = [Math.abs(p1[0] - p0[0]), Math.abs(p1[1] - p0[1]), Math.abs(p1[2] - p0[2])];
      ax = dv[0] >= dv[1] && dv[0] >= dv[2] ? 0 : (dv[1] >= dv[2] ? 1 : 2);
    } else {
      p0 = [...center]; p1 = [...center]; p0[ax] = bmin[ax]; p1[ax] = bmax[ax];
    }
    const len = Math.hypot(p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]);
    const r = Math.max(15, 0.25 * (ext[0] + ext[1] + ext[2] - ext[ax]));
    const od = parseFloat(m.odMm || '0') || (2 * r), wt = parseFloat(m.wallMm || '0') || 0;
    const rho = parseFloat(m.materialDensityKgM3 || '7850') || 7850;
    const calcWt = comp === 'PIPE' && od > 0 && wt > 0
      ? Math.PI * ((od / 2000) ** 2 - (Math.max(0, od - 2 * wt) / 2000) ** 2) * (len / 1000) * rho : 0;
    const weightKg = parseFloat(m.weightKg || '0') || calcWt;
    skel = { kind: comp === 'PIPE' ? 'pipe' : 'member', p0, p1, r };
    if (comp === 'PIPE') pipe = { axis: ax, p0, p1, lengthMm: len, weightKg };
  } else {
    skel = { kind: 'feat', p0: center, p1: center, r: Math.max(50, Math.hypot(ext[0], ext[1], ext[2]) * 0.28) };
  }
  return { id, layer, line, comp, color, vw, fnw, tris, edges, bmin, bmax, center, orig: orig || center, ext, skel, pipe, meta: m };
}

export function finalizeIsoScene(title, rawInstances, metaInfo = {}) {
  const instances = rawInstances.filter(Boolean), n = instances.length;
  const adj = Array.from({ length: n }, () => new Set());
  // 1D Sweep-and-Prune on X bounds turns O(N^2) adjacency lookup into O(N log N + E).
  // A part without a finite place has no neighbours, and must not disturb the order of the others.
  const order = instances.map((_, i) => i).filter(i => Number.isFinite(instances[i].bmin[0]) && Number.isFinite(instances[i].bmax[0]))
    .sort((a, b) => instances[a].bmin[0] - instances[b].bmin[0]);
  for (let ii = 0; ii < order.length; ii++) {
    const i = order[ii], a = instances[i], limitX = a.bmax[0] + 25;
    for (let jj = ii + 1; jj < order.length; jj++) {
      const j = order[jj], b = instances[j];
      if (b.bmin[0] >= limitX) break;
      const gx = Math.max(0, a.bmin[0] - b.bmax[0], b.bmin[0] - a.bmax[0]);
      const gy = Math.max(0, a.bmin[1] - b.bmax[1], b.bmin[1] - a.bmax[1]);
      const gz = Math.max(0, a.bmin[2] - b.bmax[2], b.bmin[2] - a.bmax[2]);
      if (gx * gx + gy * gy + gz * gz < 625) { adj[i].add(j); adj[j].add(i); }
    }
  }
  // Walks along a line follow this order, so it must not depend on where the parts are.
  for (let i = 0; i < n; i++) if (adj[i].size > 1) adj[i] = new Set([...adj[i]].sort((a, b) => a - b));
  const votes = [0, 0, 0];
  for (const inst of instances) {
    // Only a rest is reliably taller than it is wide; a valve is longest along its pipe.
    if (inst.comp === 'REST') {
      votes[inst.ext[0] >= inst.ext[1] && inst.ext[0] >= inst.ext[2] ? 0 : (inst.ext[1] >= inst.ext[2] ? 1 : 2)]++;
    }
  }
  const upAxisAuto = metaInfo.rotAxis || (votes[1] > votes[2] ? 'Y' : 'Z');
  const lines = Array.from(new Set(instances.map(x => x.line))).sort();
  const comps = Array.from(new Set(instances.map(x => x.comp))).sort();
  return { title: title || 'ISO_MODEL', instances, adj, lines, comps, upAxisAuto, sourceKind: metaInfo.sourceKind || 'dxf', warnings: metaInfo.warnings || [] };
}

function buildDxfTransformMatrix(ins) {
  const sx = parseFloat(ins['41'] || '1'), sy = parseFloat(ins['42'] || '1'), sz = parseFloat(ins['43'] || '1');
  const ang = (parseFloat(ins['50'] || '0') * Math.PI) / 180, c = Math.cos(ang), s = Math.sin(ang);
  const tx = parseFloat(ins['10'] || '0'), ty = parseFloat(ins['20'] || '0'), tz = parseFloat(ins['30'] || '0');
  let nx = parseFloat(ins['210'] || '0'), ny = parseFloat(ins['220'] || '0'), nz = parseFloat(ins['230'] || '1');
  const nl = Math.hypot(nx, ny, nz) || 1; nx /= nl; ny /= nl; nz /= nl;
  let ax, ay, az;
  if (Math.abs(nx) < 1 / 64 && Math.abs(ny) < 1 / 64) { ax = nz; ay = 0; az = -nx; } else { ax = -ny; ay = nx; az = 0; }
  const al = Math.hypot(ax, ay, az) || 1; ax /= al; ay /= al; az /= al;
  const bx = ny * az - nz * ay, by = nz * ax - nx * az, bz = nx * ay - ny * ax;
  const bl = Math.hypot(bx, by, bz) || 1, bxx = bx / bl, byy = by / bl, bzz = bz / bl;
  return [
    ax * c * sx + bxx * s * sx, -ax * s * sy + bxx * c * sy, nx * sz, ax * tx + bxx * ty + nx * tz,
    ay * c * sx + byy * s * sx, -ay * s * sy + byy * c * sy, ny * sz, ay * tx + byy * ty + ny * tz,
    az * c * sx + bzz * s * sx, -az * s * sy + bzz * c * sy, nz * sz, az * tx + bzz * ty + nz * tz,
  ];
}

function transformWeldedProto(p, m) {
  const nv = p.v.length / 3, vw = new Float64Array(p.v.length);
  let minX = Infinity, minY = Infinity, minZ = Infinity, maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (let i = 0; i < nv; i++) {
    const lx = p.v[i * 3], ly = p.v[i * 3 + 1], lz = p.v[i * 3 + 2];
    const wx = m[0] * lx + m[1] * ly + m[2] * lz + m[3];
    const wy = m[4] * lx + m[5] * ly + m[6] * lz + m[7];
    const wz = m[8] * lx + m[9] * ly + m[10] * lz + m[11];
    vw[i * 3] = wx; vw[i * 3 + 1] = wy; vw[i * 3 + 2] = wz;
    if (wx < minX) minX = wx; if (wx > maxX) maxX = wx;
    if (wy < minY) minY = wy; if (wy > maxY) maxY = wy;
    if (wz < minZ) minZ = wz; if (wz > maxZ) maxZ = wz;
  }
  const c00 = m[5] * m[10] - m[6] * m[9], c01 = m[6] * m[8] - m[4] * m[10], c02 = m[4] * m[9] - m[5] * m[8];
  const c10 = m[2] * m[9] - m[1] * m[10], c11 = m[0] * m[10] - m[2] * m[8], c12 = m[1] * m[8] - m[0] * m[9];
  const c20 = m[1] * m[6] - m[2] * m[5], c21 = m[2] * m[4] - m[0] * m[6], c22 = m[0] * m[5] - m[1] * m[4];
  const detSign = (m[0] * c00 + m[1] * c01 + m[2] * c02) < 0 ? -1 : 1;
  const nt = p.n.length / 3, fnw = new Float32Array(p.n.length);
  for (let i = 0; i < nt; i++) {
    const x = p.n[i * 3], y = p.n[i * 3 + 1], z = p.n[i * 3 + 2];
    const wx = (c00 * x + c01 * y + c02 * z) * detSign;
    const wy = (c10 * x + c11 * y + c12 * z) * detSign;
    const wz = (c20 * x + c21 * y + c22 * z) * detSign;
    const l = Math.hypot(wx, wy, wz) || 1;
    fnw[i * 3] = wx / l; fnw[i * 3 + 1] = wy / l; fnw[i * 3 + 2] = wz / l;
  }
  return { vw, fnw, bmin: [minX, minY, minZ], bmax: [maxX, maxY, maxZ] };
}

function parseDxfMeshEntity(pairs, startIdx) {
  const tags = [];
  let i = startIdx;
  while (i < pairs.length && pairs[i][0] !== '0') { tags.push({ code: parseInt(pairs[i][0], 10), value: pairs[i][1] }); i++; }
  const layer = tags.find(t => t.code === 8)?.value || '0';
  const start = tags.findIndex(t => t.code === 100 && t.value.trim() === 'AcDbSubDMesh');
  const body = start >= 0 ? tags.slice(start + 1) : tags;
  let k = body.findIndex(t => t.code === 92);
  if (k < 0) return { nextIdx: i, instance: null };
  const take = () => Number(body[k++]?.value);
  const nv = take(); if (!Number.isInteger(nv) || nv < 3) return { nextIdx: i, instance: null };
  const verts = [];
  for (let j = 0; j < nv; j++) verts.push([take(), take(), take()]);
  const nf = take(); if (!Number.isInteger(nf) || nf < 1) return { nextIdx: i, instance: null };
  const faces = []; let read = 0;
  while (read < nf) { const n = take(); read++; const f = []; for (let m = 0; m < n; m++) { f.push(take()); read++; } if (f.length >= 3) faces.push(f); }
  return { nextIdx: i, layer, verts, faces };
}

export function parseDxfTextToScene(text, fileName = 'model.dxf') {
  const rawLines = String(text || '').split(/\r?\n/), pairs = [];
  for (let i = 0; i + 1 < rawLines.length; i += 2) pairs.push([rawLines[i].trim(), rawLines[i + 1].trim()]);
  const blocks = {}, inserts = [], meshes = [], looseLines = [];
  let sec = null, bname = null, curEnt = null, curData = {}, curV = [], curF = [], unitCode = null;
  const notDrawn = new Map(), warnings = [];
  const skip = type => notDrawn.set(type, (notDrawn.get(type) || 0) + 1);
  const closeEntity = () => {
    if (curEnt === 'INSERT') inserts.push(curData);
    else if (curEnt === 'LINE') looseLines.push(curData);
    else if (curEnt && !DXF_NOTES.has(curEnt)) skip(curEnt);
    curEnt = null; curData = {};
  };
  const flushVert = d => {
    const fl = parseInt(d['70'] || '0', 10);
    if ((fl & 128) && !(fl & 64)) {
      const ids = ['71', '72', '73', '74'].map(k => parseInt(d[k] || '0', 10)).filter(Boolean);
      if (ids.length >= 3) curF.push(ids);
    } else if ((fl & 64) || fl === 192) {
      curV.push([parseFloat(d['10'] || '0'), parseFloat(d['20'] || '0'), parseFloat(d['30'] || '0')]);
    }
  };
  for (let i = 0; i < pairs.length; i++) {
    const [c, v] = pairs[i];
    if (c === '0' && v === 'SECTION' && i + 1 < pairs.length && pairs[i + 1][0] === '2') { sec = pairs[i + 1][1]; i++; continue; }
    if (c === '0' && v === 'ENDSEC') { if (sec === 'ENTITIES') closeEntity(); curEnt = null; sec = null; continue; }
    if (sec === 'HEADER' && c === '9' && v === '$INSUNITS') { unitCode = parseInt(pairs[i + 1]?.[1], 10); continue; }
    if (sec === 'BLOCKS') {
      if (c === '0') {
        if (curEnt === 'VERTEX') flushVert(curData);
        if (v === 'BLOCK') { bname = null; curV = []; curF = []; curEnt = 'BLOCK'; curData = {}; }
        else if (v === 'ENDBLK') { if (bname !== null) blocks[bname] = { v: curV, f: curF }; bname = null; curEnt = null; }
        else { curEnt = v; curData = {}; }
      } else { if (curEnt === 'BLOCK' && c === '2') bname = v; else if (curEnt === 'VERTEX') curData[c] = v; }
    } else if (sec === 'ENTITIES') {
      if (c === '0') {
        closeEntity();
        if (v === 'MESH') {
          const m = parseDxfMeshEntity(pairs, i + 1);
          if (m.faces?.length) meshes.push(m); else skip('MESH');
          i = m.nextIdx - 1; curEnt = null; curData = {}; continue;
        }
        curEnt = v; curData = {};
      } else if (curEnt === 'INSERT' || curEnt === 'LINE') curData[c] = v;
    }
  }
  const mm = DXF_MM_PER_UNIT[unitCode] ?? 1;
  if (!unitCode) warnings.push('The drawing does not state its unit; sizes are read as mm.');
  else if (!DXF_MM_PER_UNIT[unitCode]) warnings.push(`Drawing unit code ${unitCode} is not supported; sizes are read as mm.`);
  const protos = {};
  for (const [k, blk] of Object.entries(blocks)) {
    const faces0 = blk.f.map(f => f.map(x => Math.abs(x) - 1));
    protos[k] = weldTriMesh(blk.v, faces0);
  }
  const instances = [];
  inserts.forEach(ins => {
    const p = protos[ins['2']]; if (!p?.t.length) { skip('INSERT'); return; }
    const m = buildDxfTransformMatrix(ins).map(x => x * mm);
    const { vw, fnw, bmin, bmax } = transformWeldedProto(p, m);
    const { layer, line, comp } = splitLayerName(ins['8']);
    instances.push(makeIsoInstance(instances.length, layer, line, comp, DEFAULT_COMP_COLORS[comp] || [46, 125, 199], vw, fnw, p.t, p.e, bmin, bmax, [m[3], m[7], m[11]], null));
  });
  meshes.forEach(mh => {
    const p = weldTriMesh(mm === 1 ? mh.verts : mh.verts.map(q => q.map(x => x * mm)), mh.faces);
    if (!p.t.length) { skip('MESH'); return; }
    let minX = Infinity, minY = Infinity, minZ = Infinity, maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    for (let j = 0; j < p.v.length; j += 3) {
      minX = Math.min(minX, p.v[j]); maxX = Math.max(maxX, p.v[j]);
      minY = Math.min(minY, p.v[j + 1]); maxY = Math.max(maxY, p.v[j + 1]);
      minZ = Math.min(minZ, p.v[j + 2]); maxZ = Math.max(maxZ, p.v[j + 2]);
    }
    const { layer, line, comp } = splitLayerName(mh.layer);
    instances.push(makeIsoInstance(instances.length, layer, line, comp, DEFAULT_COMP_COLORS[comp] || [46, 125, 199], p.v, p.n, p.t, p.e, [minX, minY, minZ], [maxX, maxY, maxZ], [(minX + maxX) / 2, (minY + maxY) / 2, (minZ + maxZ) / 2], null));
  });
  const drawnLines = new Set(); let uncounted = 0;
  for (const ln of looseLines) {
    const a = ['10', '20', '30'].map(k => parseFloat(ln[k] || '0') * mm);
    const b = ['11', '21', '31'].map(k => parseFloat(ln[k] || '0') * mm);
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], L = Math.hypot(dx, dy, dz);
    if (L < 1) continue;
    const u = [dx / L, dy / L, dz / L], up = Math.abs(u[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    let rx = up[1] * u[2] - up[2] * u[1], ry = up[2] * u[0] - up[0] * u[2], rz = up[0] * u[1] - up[1] * u[0];
    const rl = Math.hypot(rx, ry, rz) || 1; rx /= rl; ry /= rl; rz /= rl;
    const sx = u[1] * rz - u[2] * ry, sy = u[2] * rx - u[0] * rz, sz = u[0] * ry - u[1] * rx, r = 12;
    const vs = [a, b].flatMap(p => [
      [p[0] - rx * r - sx * r, p[1] - ry * r - sy * r, p[2] - rz * r - sz * r],
      [p[0] + rx * r - sx * r, p[1] + ry * r - sy * r, p[2] + rz * r - sz * r],
      [p[0] + rx * r + sx * r, p[1] + ry * r + sy * r, p[2] + rz * r + sz * r],
      [p[0] - rx * r + sx * r, p[1] - ry * r + sy * r, p[2] - rz * r + sz * r],
    ]);
    const p = weldTriMesh(vs, [[0, 1, 2, 3], [4, 7, 6, 5], [0, 4, 5, 1], [1, 5, 6, 2], [2, 6, 7, 3], [3, 7, 4, 0]]);
    if (!p.t.length) continue;
    // A line is a pipe only when its layer says so. Otherwise it is a centreline: drawn once, never
    // billed, because exporters put the same run in the file as a guide, a stub and a solid.
    const named = splitLayerName(ln['8']), { layer } = named, isPart = KNOWN_COMPS.has(layer.slice(layer.lastIndexOf('_') + 1).toUpperCase());
    const line = isPart ? named.line : layer, comp = isPart ? named.comp : 'LINE';
    const ends = [a, b].map(q => q.map(x => Math.round(x * 10)).join()).sort().join('|') + '|' + layer;
    if (drawnLines.has(ends)) continue;
    drawnLines.add(ends); if (!isPart) uncounted++;
    const bmin = [0, 1, 2].map(k => Math.min(a[k], b[k]) - r), bmax = [0, 1, 2].map(k => Math.max(a[k], b[k]) + r);
    instances.push(makeIsoInstance(instances.length, layer, line, comp, DEFAULT_COMP_COLORS[comp] || [46, 125, 199], p.v, p.n, p.t, p.e, bmin, bmax, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], null, { p0: a, p1: b }));
  }
  const unclassified = instances.filter(x => x.comp === 'UNCLASSIFIED').length;
  if (unclassified) warnings.push(`${unclassified} solid(s) are listed as unclassified: their layer names no component.`);
  if (uncounted) warnings.push(`${uncounted} line(s) are drawn but not counted in the bill of materials: their layer names no component.`);
  if (notDrawn.size) warnings.push('Not drawn: ' + [...notDrawn].map(([type, n]) => `${n} ${type}`).join(', ') + '.');
  return finalizeIsoScene(String(fileName || 'model').replace(/\.(dxf|dwf|xml)$/i, ''), instances, { sourceKind: 'dxf', warnings });
}

export async function extractDwfXmlText(fileOrBytes) {
  if (typeof fileOrBytes === 'string') return fileOrBytes;
  const ab = fileOrBytes.arrayBuffer ? await fileOrBytes.arrayBuffer() : (fileOrBytes.buffer
    ? fileOrBytes.buffer.slice(fileOrBytes.byteOffset, fileOrBytes.byteOffset + fileOrBytes.byteLength)
    : fileOrBytes);
  const dec = new TextDecoder();
  const head = dec.decode(new Uint8Array(ab, 0, Math.min(256, ab.byteLength)));
  if (head.trimStart().startsWith('<')) return dec.decode(ab);
  const u8 = new Uint8Array(ab), dv = new DataView(ab);
  const inflate = async (raw, method) => {
    if (method === 0) return dec.decode(raw);
    if (method === 8 && typeof DecompressionStream !== 'undefined') {
      const st = new DecompressionStream('deflate-raw'), w = st.writable.getWriter();
      const done = new Response(st.readable).text();
      await w.write(new Uint8Array(raw)); await w.close();
      return await done;
    }
    return '';
  };
  let eocd = -1;
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65560); i--) {
    if (u8[i] === 0x50 && u8[i + 1] === 0x4B && u8[i + 2] === 0x05 && u8[i + 3] === 0x06) { eocd = i; break; }
  }
  if (eocd >= 0) {
    const cdSize = dv.getUint32(eocd + 12, true), cdOff = dv.getUint32(eocd + 16, true);
    for (let p = cdOff, end = Math.min(u8.length, cdOff + cdSize); p + 46 <= end && u8[p] === 0x50 && u8[p + 1] === 0x4B && u8[p + 2] === 0x01 && u8[p + 3] === 0x02;) {
      const method = dv.getUint16(p + 10, true), cSize = dv.getUint32(p + 20, true), nLen = dv.getUint16(p + 28, true), xLen = dv.getUint16(p + 30, true), cLen = dv.getUint16(p + 32, true), lfh = dv.getUint32(p + 42, true);
      const name = dec.decode(u8.subarray(p + 46, p + 46 + nLen)).toLowerCase();
      if (name.endsWith('.xml') && !name.endsWith('manifest.xml') && !name.endsWith('descriptor.xml') && lfh + 30 <= u8.length) {
        const ds = lfh + 30 + dv.getUint16(lfh + 26, true) + dv.getUint16(lfh + 28, true);
        const xml = await inflate(u8.subarray(ds, ds + cSize), method);
        if (xml) return xml;
      }
      p += 46 + nLen + xLen + cLen;
    }
  }
  for (let pos = 0; pos + 30 < u8.length;) {
    if (u8[pos] === 0x50 && u8[pos + 1] === 0x4B && u8[pos + 2] === 0x03 && u8[pos + 3] === 0x04) {
      const method = dv.getUint16(pos + 8, true), cSize = dv.getUint32(pos + 18, true), nLen = dv.getUint16(pos + 26, true), xLen = dv.getUint16(pos + 28, true);
      const name = dec.decode(u8.subarray(pos + 30, pos + 30 + nLen)).toLowerCase(), ds = pos + 30 + nLen + xLen;
      if (name.endsWith('.xml') && !name.endsWith('manifest.xml') && !name.endsWith('descriptor.xml')) {
        const xml = await inflate(u8.subarray(ds, ds + cSize), method);
        if (xml) return xml;
      }
      pos = ds + Math.max(0, cSize);
    } else pos++;
  }
  throw new Error('No eModel XML metadata entry found in .dwf archive');
}

export function applyDwfXmlMetadataToScene(scene, xmlText) {
  if (!scene || !xmlText) return 0;
  const parsed = typeof DOMParser !== 'undefined' ? new DOMParser().parseFromString(xmlText, 'application/xml') : null;
  const comps = [];
  if (parsed) {
    const objs = Array.from(parsed.getElementsByTagName('*')).filter(el => el.localName === 'Object');
    for (const obj of objs) {
      const props = {};
      for (const p of Array.from(obj.getElementsByTagName('*')).filter(el => el.localName === 'Property')) {
        if (p.getAttribute('category') !== 'hidden') props[p.getAttribute('name')] = p.getAttribute('value');
      }
      if (props.Type) comps.push(props);
    }
  } else {
    const objRe = /<(?:[\w-]+:)?Object\b[\s\S]*?<\/(?:[\w-]+:)?Object>/g;
    const propRe = /category="([^"]*)"\s+name="([^"]*)"\s+value="([^"]*)"/g;
    let om;
    while ((om = objRe.exec(xmlText))) {
      const props = {}; let pm;
      while ((pm = propRe.exec(om[0]))) if (pm[1] !== 'hidden') props[pm[2]] = pm[3];
      if (props.Type) comps.push(props);
    }
  }
  for (const props of comps) {
    if (props.Type === 'SUPPORT') {
      const rf = props.RESTRAINT_FAMILY || '';
      props.SupportKind = rf === 'LINE_STOP' ? 'LINESTOP' : rf === 'SPRING_CAN' ? 'SPRING' : (rf || props['SUPPORT-KIND'] || 'SUPPORT');
    }
  }
  if (!comps.length) return 0;
  const byKey = new Map();
  for (const p of comps) for (const k of [p.ComponentId, p.UxmlName, p.Name].filter(Boolean)) if (!byKey.has(k)) byKey.set(k, p);
  let matched = 0;
  for (const inst of scene.instances) {
    const props = byKey.get(inst.meta.ComponentId) || byKey.get(inst.meta.UxmlName) || byKey.get(inst.meta.Name);
    if (props) {
      Object.assign(inst.meta, props);
      if (props.Pipeline && (!inst.line || inst.line === 'GENERAL')) inst.line = String(props.Pipeline).trim();
      matched++;
    }
  }
  if (matched) scene.lines = Array.from(new Set(scene.instances.map(x => x.line))).sort();
  return matched;
}

/** What the studio knows about a part of the editor besides its shape. A DWF file of the editor carries the same. */
export function isoPartMeta(c, ent = {}) {
  const a = c?.attributes || {}, g = c?.geometry || {}, ownerId = ent.ownerId || ent.id || c?.id;
  const line = String(a['PIPELINE-REFERENCE'] || a.PIPELINE || c?.layer || 'GENERAL').trim() || 'GENERAL';
  const rawType = String(c?.type || ent.type || 'PIPE').toUpperCase();
  const isTray = rawType === 'STEEL-MEMBER' && /TRAY/i.test(String(a['STEEL-SECTION'] || a.CATALOGUE || ''));
  const support = rawType === 'SUPPORT' ? editorSupportKind(a) : null;
  const comp = rawType === 'BEND' ? 'ELBOW' : support ? support.comp : isTray ? 'CABLE-TRAY' : rawType;
  const meta = {
    Type: SUPPORT_CATS.has(comp) ? 'SUPPORT' : comp,
    ComponentId: a['SOURCE-ID'] || a.NAME || a['STEEL-MARK'] || ownerId,
    Pipeline: line,
    Name: a.NAME || ownerId,
    NominalBore: a.SIZE ?? g.bore ?? '',
    BranchBore: a.BRANCH_BORE ?? g.branchBore ?? '',
    SCHEDULE: a.SCHEDULE ?? g.schedule ?? '',
    'PIPING-CLASS': a['PIPING-CLASS'] ?? a.CLASS ?? '',
    RATING: a.RATING ?? '',
    Material: a.MATERIAL ?? a['MATERIAL-GRADE'] ?? '',
    odMm: g.odMm ?? a.OD_MM ?? '',
    wallMm: g.wallThicknessMm ?? a.WALL_THICKNESS_MM ?? '',
    SupportKind: support?.label ?? '',
    'STEEL-SECTION': a['STEEL-SECTION'] ?? '',
  };
  return { comp, line, meta };
}

export function captureEditorSelectionToIsoScene({ components = [], snapshot, selectionIds = [], title = 'Smart 2D selection' }) {
  const selSet = selectionIds.length ? new Set(selectionIds) : null;
  const compById = new Map(components.filter(Boolean).map(c => [c.id, c]));
  const rawInstances = [];
  const toIsoMmPt = p => (p && [p.x, p.y, p.z].every(Number.isFinite)) ? [p.x, p.z, -p.y] : null;

  for (const ent of snapshot?.entities || []) {
    const ownerId = ent.ownerId || ent.id;
    if (selSet && !selSet.has(ent.id) && !selSet.has(ownerId)) continue;
    const c = compById.get(ownerId) || compById.get(ent.id);
    const a = c?.attributes || {}, g = c?.geometry || {};
    const verts = [], faces = [];
    for (const part of ent.parts || []) {
      const geo = snapshot.geometries[part.geometry]; if (!geo) continue;
      const base = verts.length, m = part.matrix, pos = geo.positions;
      for (let i = 0; i < pos.length; i += 3) {
        const lx = pos[i], ly = pos[i + 1], lz = pos[i + 2];
        const wx = (m[0] * lx + m[4] * ly + m[8] * lz + m[12]) * 1000;
        const wy = (m[1] * lx + m[5] * ly + m[9] * lz + m[13]) * 1000;
        const wz = (m[2] * lx + m[6] * ly + m[10] * lz + m[14]) * 1000;
        verts.push([wx, wy, wz]);
      }
      if (geo.indices) {
        for (let i = 0; i + 2 < geo.indices.length; i += 3) faces.push([base + geo.indices[i], base + geo.indices[i + 1], base + geo.indices[i + 2]]);
      } else {
        const vCount = pos.length / 3;
        for (let i = 0; i + 2 < vCount; i += 3) faces.push([base + i, base + i + 1, base + i + 2]);
      }
    }
    if (!faces.length) continue;
    const welded = weldTriMesh(verts, faces, 28);
    if (!welded.t.length) continue;
    let minX = Infinity, minY = Infinity, minZ = Infinity, maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    for (let i = 0; i < welded.v.length; i += 3) {
      const x = welded.v[i], y = welded.v[i + 1], z = welded.v[i + 2];
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
      if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
    }
    const { comp, line, meta } = isoPartMeta(c, ent);
    const orig = toIsoMmPt(g.origin || g.cp || g.ep1) || [(minX + maxX) / 2, (minY + maxY) / 2, (minZ + maxZ) / 2];
    const p0 = toIsoMmPt(g.ep1), p1 = toIsoMmPt(g.ep2);
    rawInstances.push(makeIsoInstance(rawInstances.length, `${line}_${comp}`, line, comp, DEFAULT_COMP_COLORS[comp] || [46, 125, 199], welded.v, welded.n, welded.t, welded.e, [minX, minY, minZ], [maxX, maxY, maxZ], orig, meta, p0 && p1 ? { p0, p1 } : null));
  }
  const warnings = selSet ? [`Filtered to ${rawInstances.length} selected part(s) from the editor`] : [`Loaded all ${rawInstances.length} parts from the editor`];
  return finalizeIsoScene(title, rawInstances, { rotAxis: 'Y', sourceKind: 'editor-selection', warnings });
}
