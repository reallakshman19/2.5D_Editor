// Pure client-side PDF 1.4 3-Sheet A3 vector writer, CSV exporter, and SVG wrapper for Plan Studio.
import { getOptText } from './plan-svg-sheets.js';

const PT = 72 / 25.4; // mm -> pt
const W_MM = 420.0, H_MM = 297.0;
const n2 = v => Number(v).toFixed(2);
const pdfEsc = s => String(s).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)').replace(/[^\x20-\x7e]/g, ' ');

function approxW(str, pt, bold) {
  return String(str || '').length * pt * (bold ? 0.56 : 0.50);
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
      const w = approxW(str, ptSize, bold);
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
  ctx.text(W_MM - 102, H_MM - 11.5, `${meta.modelId} | ${meta.p.code}`, 7.0, '#0f2238', 'left', true);
  ctx.text(W_MM - 102, H_MM - 16.2, `Calc: ${meta.calcRef}`, 6.3, '#c2590a', 'left', false);
  ctx.rect(5, 5, W_MM - 10, 14, '#f8fafc', '#0f2238', 0.6);
  ctx.text(9, 10.2, tag, 6.8, '#64748b', 'left', false);
  ctx.text(W_MM - 9, 10.2, `${meta.projectId} | GLB-PCF-2.5-Editor Plan Studio`, 6.8, '#0f2238', 'right', true);
}

export function buildPlanPdfBytes(state, meta, mto, loadedDoc = null) {
  const { p, s, xLabels, yLabels } = meta;
  const webX = state.decisions.H5.value === 'WEB_PARALLEL_TO_X_GRID_AB';
  const streams = [];

  // SHT-01 GA PROJECTION
  {
    const ctx = makePdfCanvas();
    drawFrame(ctx, `${meta.projectId} — GA PROJECTION`, `${loadedDoc?.schemaVersion || 'uxml-topology-v2.1'} | ${p.colSec} / ${p.beamSec} | ${p.grade}`, 'SHT-01 | A3 Landscape | GA Plan & Elevations', meta);
    ctx.line(210, 22, 210, 274, '#cbd5e1', 0.5);
    ctx.line(8, 152, 412, 152, '#cbd5e1', 0.5);
    const drawPlanQ = (ox, oy, label, isUp) => {
      ctx.text(ox, oy + 92, label, 9.0, '#0f2238', 'left', true);
      ctx.line(ox, oy, ox + 150, oy, '#94a3b8', 0.4, [3, 2]);
      ctx.line(ox, oy + 72, ox + 150, oy + 72, '#94a3b8', 0.4, [3, 2]);
      ctx.line(ox, oy - 6, ox, oy + 80, '#94a3b8', 0.4, [3, 2]);
      ctx.line(ox + 150, oy - 6, ox + 150, oy + 80, '#94a3b8', 0.4, [3, 2]);
      ctx.text(ox, oy - 12, xLabels[0] || '1', 7, '#0f2238', 'center', true);
      ctx.text(ox + 150, oy - 12, xLabels[xLabels.length - 1] || '2', 7, '#0f2238', 'center', true);
      ctx.text(ox - 8, oy, yLabels[0] || 'A', 7, '#0f2238', 'center', true);
      ctx.text(ox - 8, oy + 72, yLabels[1] || 'B', 7, '#0f2238', 'center', true);
      ctx.rect(ox + 3, oy - 2, 144, 4, '#eef4fa', '#0f2238', 0.7);
      ctx.rect(ox + 148, oy + 3, 4, 66, '#eef4fa', '#0f2238', 0.7);
      if (isUp) {
        ctx.rect(ox + 3, oy + 70, 144, 4, '#eef4fa', '#0f2238', 0.7);
        ctx.rect(ox - 2, oy + 3, 4, 66, '#eef4fa', '#0f2238', 0.7);
        ctx.rect(ox + 3, oy + 34, 144, 3.5, '#eef4fa', '#0f2238', 0.6);
        ctx.line(ox, oy + 18, ox + 150, oy + 18, '#8c5215', 0.9, [4, 2]);
      }
      for (const [cx, cy] of [[ox, oy], [ox + 150, oy], [ox, oy + 72], [ox + 150, oy + 72]]) {
        ctx.rect(cx - 3.5, cy - 3.5, 7, 7, '#dcebf7', '#1e3a5f', 0.7);
      }
    };
    drawPlanQ(28, 172, `V1 UPPER TIER PLAN (EL +${s.colH})`, true);
    drawPlanQ(232, 172, `V2 MID TIER PLAN (${webX ? 'Web || X' : 'Web || Y'})`, false);
    ctx.text(28, 140, `V3/V4 ELEVATIONS | Plant E:${meta.originE} N:${meta.originN} EL:${meta.originEL}`, 9.0, '#0f2238', 'left', true);
    ctx.rect(40, 56, 6, 70, '#eef4fa', '#0f2238', 0.8); ctx.rect(180, 56, 6, 70, '#eef4fa', '#0f2238', 0.8);
    ctx.rect(46, 118, 134, 8, '#eef4fa', '#0f2238', 0.8);
    ctx.rect(240, 56, 6, 70, '#eef4fa', '#0f2238', 0.8); ctx.rect(360, 56, 6, 70, '#eef4fa', '#0f2238', 0.8);
    ctx.rect(246, 118, 114, 8, '#eef4fa', '#0f2238', 0.8);
    ctx.text(12, 32, `HOLD SUMMARY: ${Object.entries(state.decisions).map(([id, d]) => `${id}:${d.confirmed ? 'OK' : 'WARN'}`).join(' | ')}`, 7.2, '#c2590a', 'left', true);
    streams.push(ctx.cmds.join('\n') + '\n');
  }

  // SHT-02 DETAILS 1:10
  {
    const ctx = makePdfCanvas();
    drawFrame(ctx, `${meta.projectId} — STANDARD CONNECTION DETAILS (1:10)`, 'Provisional templates from UXML / ConnectionTemplates', 'SHT-02 | A3 Landscape | 1:10 Connection Templates', meta);
    ctx.line(210, 22, 210, 274, '#cbd5e1', 0.5); ctx.line(8, 148, 412, 148, '#cbd5e1', 0.5);
    const det = (ox, oy, ttl, pw, ph, info) => {
      ctx.text(ox, oy + 78, ttl, 9.0, '#0f2238', 'left', true);
      ctx.rect(ox + 10, oy + 18, pw, ph, '#dcebf7', '#1e3a5f', 0.9);
      ctx.line(ox + 10, oy + 18, ox + 10, oy + 18 + ph, '#c2590a', 1.4);
      ctx.circle(ox + 10 + pw * 0.65, oy + 18 + ph * 0.3, 1.8, '#ffffff', '#b91c1c', 0.9);
      ctx.circle(ox + 10 + pw * 0.65, oy + 18 + ph * 0.7, 1.8, '#ffffff', '#b91c1c', 0.9);
      ctx.text(ox + 75, oy + 46, info[0], 7.5, '#0f2238', 'left', true);
      ctx.text(ox + 75, oy + 36, info[1], 7.0, '#1e293b', 'left', false);
    };
    det(18, 165, `D1 BASE PLATE (${mto.d1Qty}x)`, 35, 35, [`PL 350x350x20 (${p.grade})`, `4-${p.abSpec}`]);
    det(222, 165, `D2A FLANGE FIN (${mto.d2aQty}x)`, 18, 32, [`PL 100x180x10 (${p.grade})`, `3-${p.wbSpec}`]);
    det(18, 38, `D2B WEB EXT FIN (${mto.d2bQty}x)`, 30, 32, [`PL 195x180x10 (${p.grade})`, 'Clears column flange tips']);
    det(222, 38, `D3 COPED FIN (${mto.d3Qty}x)`, 18, 30, [`PL 100x170x10 (${p.grade})`, '85x25 R15 flange cope']);
    streams.push(ctx.cmds.join('\n') + '\n');
  }

  // SHT-03 MTO & HOLD LEDGER
  {
    const ctx = makePdfCanvas();
    drawFrame(ctx, `${meta.projectId} — SOURCE-DERIVED 16-ROW MTO & HOLD LEDGER`, `Gross Steel: ${mto.mGross.toFixed(3)} kg | Bolts: ${mto.totalBolts} pcs | Linear Weld: ${mto.linearWeldM.toFixed(3)} m`, 'SHT-03 | A3 Landscape | Reconciled MTO & Warnings', meta);
    const cols = [38, 42, 56, 14, 18, 32, 24, 174], hdrs = ['Category', 'Scope', 'Size or material', 'Qty', 'Unit', 'Len / Vol', 'Mass kg', 'Status or basis'];
    let tx = 11, ty = 264, rh = 7.4;
    ctx.rect(tx, ty - rh, 398, rh, '#0f2238', '#0f2238', 0.4);
    let cx = tx;
    hdrs.forEach((h, i) => { ctx.text(i === 3 || i === 5 || i === 6 ? cx + cols[i] - 2 : cx + 2, ty - rh + 2.2, h, 7.0, '#ffffff', i === 3 || i === 5 || i === 6 ? 'right' : 'left', true); cx += cols[i]; });
    ty -= rh;
    for (const r of mto.rows) {
      const bg = r.cls === 'sub' ? '#f1f5f9' : r.cls === 'total' ? '#dcebf7' : r.cls === 'warn' ? '#fff7ed' : null;
      ctx.rect(tx, ty - rh, 398, rh, bg, '#cbd5e1', 0.3);
      const tc = r.cls === 'warn' ? '#c2590a' : '#0f2238', bold = !!r.cls;
      const vals = [r.cat, r.scope, r.size, String(r.qty), r.unit, r.lv, r.mass, r.basis];
      cx = tx;
      vals.forEach((v, i) => {
        ctx.text(i === 3 || i === 5 || i === 6 ? cx + cols[i] - 2 : cx + 2, ty - rh + 2.2, v.slice(0, 62), 6.5, tc, i === 3 || i === 5 || i === 6 ? 'right' : 'left', bold);
        cx += cols[i];
      });
      ty -= rh;
    }
    ty -= 8;
    ctx.text(tx, ty, 'NON-BLOCKING WARNING & HOLD LEDGER', 8.5, '#0f2238', 'left', true); ty -= 6;
    for (const [id, d] of Object.entries(state.decisions)) {
      ctx.text(tx, ty, `${id} [${d.confirmed ? 'CONFIRMED' : 'WARN_FALLBACK'}] — ${d.cat}: ${getOptText(state, id).slice(0, 95)}`, 6.8, d.confirmed ? '#15803d' : '#c2590a', 'left', !d.confirmed);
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
