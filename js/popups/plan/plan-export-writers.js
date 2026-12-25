// Pure client-side PDF 1.4 3-Sheet A3 data-driven vector writer & CSV exporter for Plan Studio.
import { getDetailCards, getOptText } from './plan-svg-sheets.js';

const PT = 72 / 25.4;
const W_MM = 420.0, H_MM = 297.0;
const n2 = v => Number(v).toFixed(2);
const pdfEsc = s => String(s ?? '').replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)').replace(/[^\x20-\x7e]/g, ' ');

function fitPdfText(str, maxWidthMm, ptSize, bold) {
  let s = String(str ?? '');
  const charFactor = bold ? 0.54 : 0.49;
  const widthMm = txt => (txt.length * ptSize * charFactor) / PT;
  if (widthMm(s) <= maxWidthMm) return s;
  while (s.length > 2 && widthMm(s + '..') > maxWidthMm) s = s.slice(0, -1);
  return s.length <= 2 ? s : s + '..';
}

function makePdfCanvas() {
  const cmds = ['1 J 1 j'];
  const yPt = yMm => n2(yMm * PT);
  const rgb = hex => {
    const h = hex.replace('#', '');
    return `${(parseInt(h.slice(0, 2), 16) / 255).toFixed(3)} ${(parseInt(h.slice(2, 4), 16) / 255).toFixed(3)} ${(parseInt(h.slice(4, 6), 16) / 255).toFixed(3)}`;
  };
  return {
    cmds,
    rect(x, y, w, h, fillHex, strokeHex, lwPt = 0.6, dash = null) {
      if (dash) cmds.push(`q [${dash.join(' ')}] 0 d`);
      if (fillHex) cmds.push(`${rgb(fillHex)} rg ${n2(x * PT)} ${yPt(y)} ${n2(w * PT)} ${n2(h * PT)} re f`);
      if (strokeHex) cmds.push(`${rgb(strokeHex)} RG ${n2(lwPt)} w ${n2(x * PT)} ${yPt(y)} ${n2(w * PT)} ${n2(h * PT)} re S`);
      if (dash) cmds.push('Q');
    },
    line(x1, y1, x2, y2, strokeHex = '#0f2238', lwPt = 0.6, dash = null) {
      if (dash) cmds.push(`q [${dash.join(' ')}] 0 d`);
      cmds.push(`${rgb(strokeHex)} RG ${n2(lwPt)} w ${n2(x1 * PT)} ${yPt(y1)} m ${n2(x2 * PT)} ${yPt(y2)} l S`);
      if (dash) cmds.push('Q');
    },
    circle(cx, cy, r, fillHex, strokeHex, lwPt = 0.8) {
      const k = 0.55228 * r;
      const pts = [
        `${n2((cx + r) * PT)} ${yPt(cy)} m`,
        `${n2((cx + r) * PT)} ${yPt(cy + k)} ${n2((cx + k) * PT)} ${yPt(cy + r)} ${n2(cx * PT)} ${yPt(cy + r)} c`,
        `${n2((cx - k) * PT)} ${yPt(cy + r)} ${n2((cx - r) * PT)} ${yPt(cy + k)} ${n2((cx - r) * PT)} ${yPt(cy)} c`,
        `${n2((cx - r) * PT)} ${yPt(cy - k)} ${n2((cx - k) * PT)} ${yPt(cy - r)} ${n2(cx * PT)} ${yPt(cy - r)} c`,
        `${n2((cx + k) * PT)} ${yPt(cy - r)} ${n2((cx + r) * PT)} ${yPt(cy - k)} ${n2((cx + r) * PT)} ${yPt(cy)} c`,
      ].join(' ');
      if (fillHex && strokeHex) cmds.push(`${rgb(fillHex)} rg ${rgb(strokeHex)} RG ${n2(lwPt)} w ${pts} B`);
      else if (fillHex) cmds.push(`${rgb(fillHex)} rg ${pts} f`);
      else if (strokeHex) cmds.push(`${rgb(strokeHex)} RG ${n2(lwPt)} w ${pts} S`);
    },
    text(x, y, txt, ptSize = 8, hex = '#0f2238', align = 'left', bold = false) {
      const str = String(txt ?? '');
      let tx = x * PT;
      const w = str.length * ptSize * (bold ? 0.54 : 0.49);
      if (align === 'center') tx -= w / 2;
      else if (align === 'right') tx -= w;
      cmds.push(`BT ${rgb(hex)} rg ${bold ? '/F2' : '/F1'} ${n2(ptSize)} Tf ${n2(tx)} ${yPt(y)} Td (${pdfEsc(str)}) Tj ET`);
    },
  };
}

function drawFrame(ctx, title, sub, tag, meta) {
  ctx.rect(5, 5, W_MM - 10, H_MM - 10, '#ffffff', '#0f2238', 1.1);
  ctx.rect(5, H_MM - 20, W_MM - 10, 15, '#f1f5f9', '#0f2238', 0.8);
  ctx.text(9, H_MM - 11.5, title, 10.5, '#0f2238', 'left', true);
  ctx.text(9, H_MM - 16.5, sub, 7.0, '#64748b', 'left', false);
  ctx.rect(W_MM - 105, H_MM - 18.5, 96, 12, '#ffffff', '#64748b', 0.5);
  ctx.text(W_MM - 102, H_MM - 11.5, fitPdfText(`${meta.modelId} | ${meta.p.code}`, 90, 7.0, true), 7.0, '#0f2238', 'left', true);
  ctx.text(W_MM - 102, H_MM - 16.2, fitPdfText(`Ref: ${meta.calcRef}`, 90, 6.3, false), 6.3, '#c2590a', 'left', false);
  ctx.rect(5, 5, W_MM - 10, 14, '#f8fafc', '#0f2238', 0.6);
  ctx.text(9, 10.2, tag, 6.8, '#64748b', 'left', false);
  ctx.text(W_MM - 9, 10.2, `${meta.projectId} | GLB-PCF-2.5-Editor`, 6.8, '#0f2238', 'right', true);
}

export function buildPlanPdfBytes(state, meta, mto, loadedDoc = null) {
  const { p, s, xLabels, yLabels } = meta;
  const webX = state.decisions.H5.value === 'WEB_PARALLEL_TO_X_GRID_AB';
  const streams = [];

  // SHT-01 GA PROJECTION (Data-driven from uploaded UXML or multi-bay preset)
  {
    const ctx = makePdfCanvas();
    drawFrame(ctx, `${meta.projectId} — GA PROJECTION`, `${loadedDoc?.schemaVersion || 'parametric-rack'} | ${p.colSec} / ${p.beamSec} | ${p.grade}`, 'SHT-01 | A3 Landscape | GA Plan & Elevations', meta);
    ctx.line(210, 22, 210, 274, '#cbd5e1', 0.5);
    ctx.line(8, 152, 412, 152, '#cbd5e1', 0.5);

    const drawPdfPlanQ = (ox, oy, wBox, hBox, label, targetZ, isUp) => {
      ctx.text(ox, oy + hBox + 14, label, 8.8, '#0f2238', 'left', true);
      if (state.sample === 'uploaded' && loadedDoc && (loadedDoc.columns?.length || loadedDoc.beams?.length || loadedDoc.pipes?.length)) {
        const anchors = loadedDoc.Anchors || {};
        const pts = [...loadedDoc.columns, ...loadedDoc.beams, ...loadedDoc.trays, ...loadedDoc.pipes].flatMap(c => (c.anchorIds || []).map(id => anchors[id]?.point).filter(Boolean));
        const xs = pts.map(q => q.x), ys = pts.map(q => q.y);
        const x0 = xs.length ? Math.min(...xs) : 0, x1 = Math.max(x0 + 1000, xs.length ? Math.max(...xs) : 6000);
        const y0 = ys.length ? Math.min(...ys) : 0, y1 = Math.max(y0 + 1000, ys.length ? Math.max(...ys) : 4000);
        const sc = Math.min(wBox / (x1 - x0), hBox / (y1 - y0));
        const px = x => ox + (x - x0) * sc, py = y => oy + (y - y0) * sc;
        (loadedDoc.GridSystem?.xGrids || []).forEach((xg, i) => {
          const gx = px(xg.coordMm);
          ctx.line(gx, oy - 4, gx, oy + hBox + 4, '#94a3b8', 0.35, [3, 2]);
          ctx.text(gx, oy - 9, xLabels[i] || xg.label, 6.5, '#0f2238', 'center', true);
        });
        (loadedDoc.GridSystem?.yGrids || []).forEach((yg, i) => {
          const gy = py(yg.coordMm);
          ctx.line(ox - 4, gy, ox + wBox + 4, gy, '#94a3b8', 0.35, [3, 2]);
          ctx.text(ox - 8, gy - 1.5, yLabels[i] || yg.label, 6.5, '#0f2238', 'right', true);
        });
        for (const bm of loadedDoc.beams) {
          const a = anchors[bm.anchorIds?.[0]]?.point, b = anchors[bm.anchorIds?.[1]]?.point; if (!a || !b) continue;
          if (Math.abs(a.z - targetZ) > 150 && loadedDoc.beams.some(ob => Math.abs((anchors[ob.anchorIds?.[0]]?.point?.z || 0) - targetZ) <= 150)) continue;
          ctx.line(px(a.x), py(a.y), px(b.x), py(b.y), '#0f2238', 1.6);
        }
        if (isUp) for (const tr of loadedDoc.trays) {
          const a = anchors[tr.anchorIds?.[0]]?.point, b = anchors[tr.anchorIds?.[1]]?.point;
          if (a && b) ctx.line(px(a.x), py(a.y), px(b.x), py(b.y), '#8c5215', 1.1, [3, 2]);
        }
        for (const pp of loadedDoc.pipes) {
          const a = anchors[pp.anchorIds?.[0]]?.point, b = anchors[pp.anchorIds?.[1]]?.point;
          if (a && b) ctx.line(px(a.x), py(a.y), px(b.x), py(b.y), '#0284c7', 1.0);
        }
        for (const col of loadedDoc.columns) {
          const a = anchors[col.anchorIds?.[0]]?.point;
          if (a) ctx.rect(px(a.x) - 2.5, py(a.y) - 2.5, 5, 5, '#dcebf7', '#1e3a5f', 0.65);
        }
        return;
      }
      const bays = Math.min(s.bays, 6), dx = wBox / bays;
      ctx.line(ox, oy, ox + wBox, oy, '#94a3b8', 0.35, [3, 2]);
      ctx.line(ox, oy + hBox, ox + wBox, oy + hBox, '#94a3b8', 0.35, [3, 2]);
      ctx.text(ox - 6, oy, yLabels[0] || 'A', 6.8, '#0f2238', 'right', true);
      ctx.text(ox - 6, oy + hBox, yLabels[1] || 'B', 6.8, '#0f2238', 'right', true);
      for (let i = 0; i <= bays; i++) {
        const gx = ox + i * dx;
        ctx.line(gx, oy - 4, gx, oy + hBox + 4, '#94a3b8', 0.35, [3, 2]);
        ctx.text(gx, oy - 10, xLabels[i] || String(i + 1), 6.8, '#0f2238', 'center', true);
        if (isUp || i > 0) ctx.rect(gx - 1.5, oy + 2, 3, hBox - 4, '#eef4fa', '#0f2238', 0.6);
        if (i < bays) {
          ctx.rect(gx + 2, oy - 1.5, dx - 4, 3, '#eef4fa', '#0f2238', 0.6);
          if (isUp) {
            ctx.rect(gx + 2, oy + hBox - 1.5, dx - 4, 3, '#eef4fa', '#0f2238', 0.6);
            ctx.rect(gx + 2, oy + hBox / 2 - 1.5, dx - 4, 3, '#eef4fa', '#0f2238', 0.5);
          }
        }
        ctx.rect(gx - 2.8, oy - 2.8, 5.6, 5.6, '#dcebf7', '#1e3a5f', 0.65);
        ctx.rect(gx - 2.8, oy + hBox - 2.8, 5.6, 5.6, '#dcebf7', '#1e3a5f', 0.65);
      }
      if (isUp) ctx.line(ox, oy + hBox * 0.25, ox + wBox, oy + hBox * 0.25, '#8c5215', 0.9, [4, 2]);
    };

    const topZ = s.levels[0]?.z || s.colH, midZ = s.levels[1]?.z || Math.round(s.colH * 0.55);
    drawPdfPlanQ(26, 174, 160, 74, `V1 UPPER TIER PLAN (EL +${Math.round(topZ)})`, topZ, true);
    drawPdfPlanQ(230, 174, 160, 74, `V2 LOWER TIER (${webX ? 'Web || X' : 'Web || Y'})`, midZ, false);
    ctx.text(28, 140, `V3/V4 ELEVATIONS | Plant E:${meta.originE} N:${meta.originN} EL:${meta.originEL}`, 8.8, '#0f2238', 'left', true);
    ctx.rect(40, 56, 6, 70, '#eef4fa', '#0f2238', 0.8); ctx.rect(180, 56, 6, 70, '#eef4fa', '#0f2238', 0.8);
    ctx.rect(46, 118, 134, 8, '#eef4fa', '#0f2238', 0.8);
    ctx.rect(240, 56, 6, 70, '#eef4fa', '#0f2238', 0.8); ctx.rect(360, 56, 6, 70, '#eef4fa', '#0f2238', 0.8);
    ctx.rect(246, 118, 114, 8, '#eef4fa', '#0f2238', 0.8);
    ctx.text(12, 32, fitPdfText(`HOLD REGISTER: ${Object.entries(state.decisions).map(([id, d]) => `${id}:${d.confirmed ? 'OK' : 'HOLD'}`).join(' | ')}`, 390, 7.2, true), 7.2, '#c2590a', 'left', true);
    streams.push(ctx.cmds.join('\n') + '\n');
  }

  // SHT-02 DETAILS 1:10 (renders true bolt rows x cols per template)
  {
    const ctx = makePdfCanvas();
    drawFrame(ctx, `${meta.projectId} — CONNECTION DETAILS (1:10)`, 'Generated from ConnectionTemplates & active fixity', 'SHT-02 | A3 Landscape | 1:10 Connection Templates', meta);
    ctx.line(210, 22, 210, 274, '#cbd5e1', 0.5); ctx.line(8, 148, 412, 148, '#cbd5e1', 0.5);
    const cards = getDetailCards(state, meta, mto, loadedDoc);
    const coords = [[18, 165], [222, 165], [18, 38], [222, 38]];
    cards.forEach((c, idx) => {
      const [ox, oy] = coords[idx];
      const pw = Math.min(44, Math.max(16, c.wMm * 0.11)), ph = Math.min(44, Math.max(22, c.hMm * 0.16));
      ctx.text(ox, oy + 78, c.title, 9.0, '#0f2238', 'left', true);
      ctx.rect(ox + 10, oy + 18, pw, ph, '#dcebf7', '#1e3a5f', 0.9);
      ctx.line(ox + 10, oy + 18, ox + 10, oy + 18 + ph, '#c2590a', 1.4);
      for (let r = 0; r < c.rows; r++) for (let cl = 0; cl < c.cols; cl++) {
        const bx = c.cols === 1 ? ox + 10 + pw * 0.62 : ox + 10 + ((cl + 0.5) / c.cols) * pw * 0.78 + pw * 0.12;
        const by = oy + 18 + ((r + 0.5) / c.rows) * ph;
        ctx.circle(bx, by, 1.5, '#ffffff', '#b91c1c', 0.85);
      }
      ctx.text(ox + 72, oy + 52, `PL ${c.spec}`, 7.4, '#0f2238', 'left', true);
      ctx.text(ox + 72, oy + 42, c.boltsLabel, 7.0, '#1e293b', 'left', false);
      ctx.text(ox + 72, oy + 32, c.weld, 6.8, '#64748b', 'left', false);
    });
    streams.push(ctx.cmds.join('\n') + '\n');
  }

  // SHT-03 MTO & HOLD LEDGER (with width-aware column clipping)
  {
    const ctx = makePdfCanvas();
    drawFrame(ctx, `${meta.projectId} — SOURCE-DERIVED MTO & HOLD LEDGER`, `Gross Steel: ${mto.mGross.toFixed(3)} kg | Bolts: ${mto.totalBolts} pcs | Linear Weld: ${mto.linearWeldM.toFixed(3)} m`, 'SHT-03 | A3 Landscape | Reconciled MTO & Holds', meta);
    const cols = [42, 46, 56, 15, 18, 32, 25, 164], hdrs = ['Category', 'Scope', 'Size / Material', 'Qty', 'Unit', 'Len / Vol', 'Mass kg', 'Status / Basis'];
    let tx = 11, ty = 264, rh = 7.4;
    ctx.rect(tx, ty - rh, 398, rh, '#0f2238', '#0f2238', 0.4);
    let cx = tx;
    hdrs.forEach((h, i) => { ctx.text(i === 3 || i === 5 || i === 6 ? cx + cols[i] - 2 : cx + 2, ty - rh + 2.2, fitPdfText(h, cols[i] - 4, 7.0, true), 7.0, '#ffffff', i === 3 || i === 5 || i === 6 ? 'right' : 'left', true); cx += cols[i]; });
    ty -= rh;
    for (const r of mto.rows) {
      const bg = r.cls === 'sub' ? '#f1f5f9' : r.cls === 'total' ? '#dcebf7' : r.cls === 'warn' ? '#fff7ed' : null;
      ctx.rect(tx, ty - rh, 398, rh, bg, '#cbd5e1', 0.3);
      const tc = r.cls === 'warn' ? '#c2590a' : '#0f2238', bold = !!r.cls;
      const vals = [r.cat, r.scope, r.size, String(r.qty), r.unit, r.lv, r.mass, r.basis];
      cx = tx;
      vals.forEach((v, i) => {
        const fitted = fitPdfText(v, cols[i] - 4, 6.5, bold);
        ctx.text(i === 3 || i === 5 || i === 6 ? cx + cols[i] - 2 : cx + 2, ty - rh + 2.2, fitted, 6.5, tc, i === 3 || i === 5 || i === 6 ? 'right' : 'left', bold);
        cx += cols[i];
      });
      ty -= rh;
    }
    ty -= 8;
    ctx.text(tx, ty, 'ENGINEERING HOLD LEDGER', 8.5, '#0f2238', 'left', true); ty -= 6;
    for (const [id, d] of Object.entries(state.decisions)) {
      const lineTxt = fitPdfText(`${id} [${d.confirmed ? 'CONFIRMED' : 'HOLD'}] — ${d.cat}: ${getOptText(state, id)}`, 396, 6.8, !d.confirmed);
      ctx.text(tx, ty, lineTxt, 6.8, d.confirmed ? '#15803d' : '#c2590a', 'left', !d.confirmed);
      ty -= 5.2;
    }
    streams.push(ctx.cmds.join('\n') + '\n');
  }

  const objects = [], pageIds = [], pageW = W_MM * PT, pageH = H_MM * PT;
  streams.forEach((stream, idx) => {
    const pid = 5 + idx * 2, cid = 6 + idx * 2; pageIds.push(pid);
    objects[pid] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${n2(pageW)} ${n2(pageH)}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${cid} 0 R >>`;
    objects[cid] = `<< /Length ${stream.length} >>\nstream\n${stream}endstream`;
  });
  objects[1] = '<< /Type /Catalog /Pages 2 0 R >>';
  objects[2] = `<< /Type /Pages /Kids [${pageIds.map(id => id + ' 0 R').join(' ')}] /Count ${pageIds.length} >>`;
  objects[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>';
  objects[4] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>';
  const enc = new TextEncoder(), chunks = []; let off = 0;
  const push = s => { const b = enc.encode(s); chunks.push(b); off += b.length; };
  push('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
  const offs = [0];
  for (let id = 1; id < objects.length; id++) { offs[id] = off; push(`${id} 0 obj\n${objects[id]}\nendobj\n`); }
  const xref = off;
  push(`xref\n0 ${objects.length}\n0000000000 65535 f \n`);
  for (let id = 1; id < objects.length; id++) push(String(offs[id]).padStart(10, '0') + ' 00000 n \n');
  push(`trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  const out = new Uint8Array(chunks.reduce((s, b) => s + b.length, 0)); let pos = 0;
  for (const b of chunks) { out.set(b, pos); pos += b.length; }
  return out;
}

export function buildPlanMtoCsv(mto) {
  const cols = ['Category', 'Scope', 'Size or material', 'Qty', 'Unit', 'Length or volume', 'Mass kg', 'Status or basis'];
  const esc = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = [cols.map(esc).join(',')];
  for (const r of mto.rows) lines.push([r.cat, r.scope, r.size, r.qty, r.unit, r.lv, r.mass, r.basis].map(esc).join(','));
  return lines.join('\n') + '\n';
}
