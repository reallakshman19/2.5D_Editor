// Pure client-side DWF (.dwf eModel ZIP + XML metadata + uncompressed HOOPS W3D) reader.
// Supports both metadata enrichment on DXF/Smart 2D scenes and standalone 3D DWF -> ISO loading.
import { DEFAULT_COMP_COLORS, finalizeIsoScene, makeIsoInstance, weldTriMesh } from './iso-scene-ingest.js';

const DEC = new TextDecoder();

async function inflateZipEntry(raw, method) {
  if (method === 0) return raw;
  if (method === 8 && typeof DecompressionStream !== 'undefined') {
    const ds = new DecompressionStream('deflate-raw');
    const writer = ds.writable.getWriter();
    const readDone = new Response(ds.readable).arrayBuffer();
    await writer.write(new Uint8Array(raw));
    await writer.close();
    return new Uint8Array(await readDone);
  }
  throw new Error(`Unsupported DWF ZIP compression method ${method}`);
}

function readZipCentralEntries(u8, dv) {
  let eocd = -1;
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65560); i--) {
    if (u8[i] === 0x50 && u8[i + 1] === 0x4b && u8[i + 2] === 0x05 && u8[i + 3] === 0x06) { eocd = i; break; }
  }
  if (eocd < 0) return null;
  const cdSize = dv.getUint32(eocd + 12, true), cdOff = dv.getUint32(eocd + 16, true);
  const out = [];
  let p = cdOff;
  const end = Math.min(u8.length, cdOff + cdSize);
  while (p + 46 <= end && u8[p] === 0x50 && u8[p + 1] === 0x4b && u8[p + 2] === 0x01 && u8[p + 3] === 0x02) {
    const method = dv.getUint16(p + 10, true);
    const cSize = dv.getUint32(p + 20, true);
    const nLen = dv.getUint16(p + 28, true);
    const xLen = dv.getUint16(p + 30, true);
    const cLen = dv.getUint16(p + 32, true);
    const lfhOff = dv.getUint32(p + 42, true);
    const name = DEC.decode(u8.subarray(p + 46, p + 46 + nLen));
    if (lfhOff + 30 <= u8.length && u8[lfhOff] === 0x50 && u8[lfhOff + 1] === 0x4b) {
      const lN = dv.getUint16(lfhOff + 26, true), lX = dv.getUint16(lfhOff + 28, true);
      const dataStart = lfhOff + 30 + lN + lX;
      out.push({ name, method, raw: u8.subarray(dataStart, dataStart + cSize) });
    }
    p += 46 + nLen + xLen + cLen;
  }
  return out;
}

export async function extractDwfArchive(fileOrBytes) {
  if (typeof fileOrBytes === 'string') return { xmlText: fileOrBytes, w3dBytes: null, entryNames: [] };
  const ab = fileOrBytes.arrayBuffer ? await fileOrBytes.arrayBuffer() : (fileOrBytes.buffer
    ? fileOrBytes.buffer.slice(fileOrBytes.byteOffset, fileOrBytes.byteOffset + fileOrBytes.byteLength)
    : fileOrBytes);
  const head = DEC.decode(new Uint8Array(ab, 0, Math.min(256, ab.byteLength)));
  if (head.trimStart().startsWith('<')) return { xmlText: DEC.decode(ab), w3dBytes: null, entryNames: ['inline.xml'] };

  const u8 = new Uint8Array(ab), dv = new DataView(ab);
  let entries = readZipCentralEntries(u8, dv);
  if (!entries) {
    entries = [];
    for (let pos = 0; pos + 30 < u8.length;) {
      if (u8[pos] === 0x50 && u8[pos + 1] === 0x4b && u8[pos + 2] === 0x03 && u8[pos + 3] === 0x04) {
        const method = dv.getUint16(pos + 8, true), cSize = dv.getUint32(pos + 18, true);
        const nLen = dv.getUint16(pos + 26, true), xLen = dv.getUint16(pos + 28, true);
        const name = DEC.decode(u8.subarray(pos + 30, pos + 30 + nLen)), ds = pos + 30 + nLen + xLen;
        entries.push({ name, method, raw: u8.subarray(ds, ds + cSize) });
        pos = ds + Math.max(0, cSize);
      } else pos++;
    }
  }

  let xmlText = null, w3dBytes = null;
  for (const ent of entries) {
    const low = ent.name.toLowerCase();
    if (!xmlText && low.endsWith('.xml') && !low.endsWith('manifest.xml') && !low.endsWith('descriptor.xml')) {
      xmlText = DEC.decode(await inflateZipEntry(ent.raw, ent.method));
    } else if (!w3dBytes && low.endsWith('.w3d')) {
      w3dBytes = await inflateZipEntry(ent.raw, ent.method);
    }
  }
  return { xmlText, w3dBytes, entryNames: entries.map(e => e.name) };
}

export function parseDwfObjectProperties(xmlText) {
  const comps = [], byObjId = new Map(), byKey = new Map();
  if (!xmlText) return { comps, byObjId, byKey };
  const normalizeProps = (props, objId) => {
    if (objId) props._objId = objId;
    if (props.Type === 'SUPPORT' && !props.SupportKind) {
      const rf = props.RESTRAINT_FAMILY || '';
      props.SupportKind = rf === 'LINE_STOP' ? 'LINESTOP' : rf === 'SPRING_CAN' ? 'SPRING' : (rf || props['SUPPORT-KIND'] || 'SUPPORT');
    }
    if (objId) byObjId.set(objId, props);
    for (const k of [props.ComponentId, props.Name, props.UxmlName].filter(Boolean)) {
      if (!byKey.has(k)) byKey.set(k, props);
    }
    if (props.Type) comps.push(props);
  };

  const parsed = typeof DOMParser !== 'undefined' ? new DOMParser().parseFromString(xmlText, 'application/xml') : null;
  if (parsed && !parsed.getElementsByTagName('parsererror').length && parsed.documentElement) {
    // Single-pass DFS avoids O(N^2) getElementsByTagName('*') scans per nested <Object>.
    // The objects are kept in the order of the document: the first one with a name wins.
    const found = [], objStack = [], frameStack = [[parsed.documentElement, 0]];
    while (frameStack.length) {
      const top = frameStack[frameStack.length - 1], node = top[0];
      if (top[1] === 0) {
        top[1] = 1;
        const ln = node.localName;
        if (ln === 'Object') {
          const obj = { id: node.getAttribute('id') || '', props: {} };
          found.push(obj); objStack.push(obj);
        } else if (ln === 'Property' && objStack.length && node.getAttribute('category') !== 'hidden') {
          const k = node.getAttribute('name');
          if (k) {
            const val = node.getAttribute('value') ?? '';
            for (let i = 0; i < objStack.length; i++) objStack[i].props[k] = val;
          }
        }
        const kids = node.children;
        if (kids && kids.length) {
          for (let i = kids.length - 1; i >= 0; i--) frameStack.push([kids[i], 0]);
        }
      } else {
        frameStack.pop();
        if (node.localName === 'Object') objStack.pop();
      }
    }
    for (const obj of found) normalizeProps(obj.props, obj.id);
  } else {
    const objRe = /<(?:[\w-]+:)?Object\b([^>]*)>([\s\S]*?)<\/(?:[\w-]+:)?Object>/g;
    const propRe = /category="([^"]*)"\s+name="([^"]*)"\s+value="([^"]*)"/g;
    let om;
    while ((om = objRe.exec(xmlText))) {
      const idM = /\bid="([^"]*)"/.exec(om[1]);
      const props = {}; let pm;
      while ((pm = propRe.exec(om[2]))) if (pm[1] !== 'hidden') props[pm[2]] = pm[3];
      normalizeProps(props, idM ? idM[1] : '');
    }
  }
  return { comps, byObjId, byKey };
}

function mulMat4(a, b) {
  const o = new Float64Array(16);
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    }
  }
  return o;
}

const idMat4 = () => new Float64Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);

function readW3dShell(u8, dv, startPos) {
  let pos = startPos + 2; // subop + lod
  const nPts = dv.getInt32(pos, true); pos += 4;
  const verts = [];
  for (let i = 0; i < nPts; i++) {
    verts.push([dv.getFloat32(pos, true), dv.getFloat32(pos + 4, true), dv.getFloat32(pos + 8, true)]);
    pos += 12;
  }
  const comp = u8[pos++], ws = dv.getInt32(pos, true); pos += 4;
  if (comp !== 1) throw new Error('Compressed W3D shell geometry is not supported without DXF; please load the accompanying .DXF file');
  const bps = u8[pos], flistBytes = ws - 1;
  const step = bps >> 3, nVals = Math.floor(flistBytes / step);
  const fEnd = pos + ws;
  pos += 1;
  const readIdx = () => {
    const v = step === 1 ? u8[pos] : step === 2 ? dv.getUint16(pos, true) : dv.getInt32(pos, true);
    pos += step;
    return v;
  };
  const faces = [];
  for (let k = 0; k < nVals;) {
    const n = readIdx(); k++;
    if (n >= 3) {
      const poly = [];
      for (let j = 0; j < n && k < nVals; j++, k++) poly.push(readIdx());
      for (let j = 1; j + 1 < poly.length; j++) faces.push([poly[0], poly[j], poly[j + 1]]);
    } else {
      for (let j = 0; j < n && k < nVals; j++, k++) readIdx();
    }
  }
  return { nextPos: fEnd, verts, faces };
}

export function parseW3dToScene(w3dBytes, xmlText = null, fileName = 'model.dwf') {
  const u8 = w3dBytes instanceof Uint8Array ? w3dBytes : new Uint8Array(w3dBytes);
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const { byObjId, byKey } = parseDwfObjectProperties(xmlText);
  const protos = new Map(), stack = [], draws = [];
  let pos = 0, nextTag = 0;

  while (pos < u8.length) {
    const op = u8[pos++];
    if (op === 0x00) break;
    if (op === 0x3b) {
      const nl = u8.indexOf(0x0a, pos);
      pos = nl >= 0 ? nl + 1 : u8.length;
    } else if (op === 0x49) {
      pos += 4;
    } else if (op === 0x5a || op === 0x7a) {
      throw new Error('Compressed HSF W3D streams require the accompanying .DXF geometry file');
    } else if (op === 0x28) {
      const ln = u8[pos++];
      const name = DEC.decode(u8.subarray(pos, pos + ln)); pos += ln;
      const parentMat = stack.length ? stack[stack.length - 1].mat : idMat4();
      const parentColor = stack.length ? stack[stack.length - 1].color : null;
      stack.push({ name, path: stack.map(s => s.name).concat(name).join('/'), mat: parentMat, color: parentColor, tag: null });
    } else if (op === 0x29) {
      stack.pop();
    } else if (op === 0x71) {
      if (stack.length) stack[stack.length - 1].tag = nextTag++;
    } else if (op === 0x55) {
      const ln = dv.getUint16(pos, true); pos += 2 + ln;
    } else if (op === 0x7e) {
      pos++; // mask
      const rgb = [u8[pos++], u8[pos++], u8[pos++]];
      if (stack.length) stack[stack.length - 1].color = rgb;
    } else if (op === 0x25) {
      const m = new Float64Array(16);
      for (let i = 0; i < 3; i++) m[i] = dv.getFloat32(pos + i * 4, true);
      for (let i = 0; i < 3; i++) m[4 + i] = dv.getFloat32(pos + 12 + i * 4, true);
      for (let i = 0; i < 3; i++) m[8 + i] = dv.getFloat32(pos + 24 + i * 4, true);
      for (let i = 0; i < 3; i++) m[12 + i] = dv.getFloat32(pos + 36 + i * 4, true);
      m[15] = 1;
      pos += 48;
      if (stack.length) stack[stack.length - 1].mat = mulMat4(stack[stack.length - 1].mat, m);
    } else if (op === 0x3c) {
      const ln = u8[pos++];
      const inc = DEC.decode(u8.subarray(pos, pos + ln)); pos += ln;
      const top = stack[stack.length - 1];
      if (top) draws.push({ kind: 'include', target: inc, mat: top.mat, color: top.color, name: top.name, tag: top.tag, path: top.path });
    } else if (op === 0x53) {
      const sh = readW3dShell(u8, dv, pos); pos = sh.nextPos;
      const top = stack[stack.length - 1];
      if (top?.path.startsWith('?Include Library/')) {
        protos.set(top.path, { verts: sh.verts, faces: sh.faces });
      } else if (top && sh.faces.length) {
        draws.push({ kind: 'shell', shell: sh, mat: top.mat, color: top.color, name: top.name, tag: top.tag, path: top.path });
      }
    } else {
      throw new Error(`Unsupported W3D opcode 0x${op.toString(16)} at offset ${pos - 1}`);
    }
  }

  // A file of this editor tells what is up and where the line of a pipe runs. The box of a sloping pipe does not.
  const up = byObjId.get('obj_0')?.UpAxis;
  const place = text => {
    const p = String(text || '').trim().split(/\s+/).map(Number);
    return p.length !== 3 || !p.every(Number.isFinite) ? null : up === 'Z' ? p : up === 'Y' ? [p[0], p[2], -p[1]] : null;
  };
  const rawInstances = [];
  for (const d of draws) {
    const geom = d.kind === 'include' ? protos.get(d.target) : d.shell;
    if (!geom || !geom.faces.length) continue;
    const m = d.mat;
    const worldVerts = geom.verts.map(([lx, ly, lz]) => [
      m[0] * lx + m[4] * ly + m[8] * lz + m[12],
      m[1] * lx + m[5] * ly + m[9] * lz + m[13],
      m[2] * lx + m[6] * ly + m[10] * lz + m[14],
    ]);
    const welded = weldTriMesh(worldVerts, geom.faces, 28);
    if (!welded.t.length) continue;
    let minX = Infinity, minY = Infinity, minZ = Infinity, maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    for (let i = 0; i < welded.v.length; i += 3) {
      const x = welded.v[i], y = welded.v[i + 1], z = welded.v[i + 2];
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
      if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
    }
    const segParts = d.path.split('/');
    const xmlProps = (d.tag != null && byObjId.get(`obj_${d.tag}`)) || byKey.get(d.name) || {};
    const rawType = String(xmlProps.Type || segParts[1] || 'PIPE').toUpperCase();
    const comp = rawType === 'SUPPORT' ? String(xmlProps.SupportKind || 'REST').toUpperCase() : rawType;
    const line = String(xmlProps.Pipeline || (segParts.length >= 3 ? segParts[1] : 'GENERAL')).trim() || 'GENERAL';
    const meta = {
      Type: xmlProps.Type || comp,
      ComponentId: xmlProps.ComponentId || d.name,
      Pipeline: line,
      Name: xmlProps.Name || d.name,
      ...xmlProps,
    };
    const orig = [m[12], m[13], m[14]];
    const p0 = place(xmlProps.FROM_MM), p1 = place(xmlProps.TO_MM);
    const color = d.color || DEFAULT_COMP_COLORS[comp] || [46, 125, 199];
    rawInstances.push(makeIsoInstance(rawInstances.length, `${line}_${comp}`, line, comp, color, welded.v, welded.n, welded.t, welded.e, [minX, minY, minZ], [maxX, maxY, maxZ], orig, meta, p0 && p1 ? { p0, p1 } : null));
  }
  return finalizeIsoScene(String(fileName || 'model').replace(/\.(dwf|xml)$/i, ''), rawInstances, { rotAxis: up === 'Z' ? 'Z' : 'Y', sourceKind: 'dwf-w3d' });
}
