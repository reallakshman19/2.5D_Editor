// Plan Studio's PDF 1.4 file and quantity list (CSV), written in the browser.
import { sanitizeSpreadsheetCell } from '../../../core/spreadsheet-cell.js';
import { SHEET_H, SHEET_W, detailSheets, gaSheets, tableSheets } from './plan-sheets.js';
import { makePdfPen } from './plan-sheet-pen.js';

const PT = 72 / 25.4, n2 = v => Number(v).toFixed(2);

export function buildPlanPdfBytes(state, meta, mto, loadedDoc = null) {
  const streams = [gaSheets, detailSheets, tableSheets].flatMap(make => make(state, meta, mto, loadedDoc)).map(sheet => { const pen = makePdfPen(); sheet.draw(pen); return pen.output(); });
  const objects = [], pageIds = [], pageW = SHEET_W * PT, pageH = SHEET_H * PT;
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
  const esc = v => `"${sanitizeSpreadsheetCell(v).replace(/"/g, '""')}"`;
  const lines = [cols.map(esc).join(',')];
  for (const r of mto.rows) lines.push([r.cat, r.scope, r.size, r.qty, r.unit, r.lv, r.mass, r.basis].map(esc).join(','));
  return lines.join('\n') + '\n';
}
