// Two pens with the same strokes, so the sheet on screen and the sheet in the PDF are drawn by the same code.
// Both take millimetres on paper with y upwards, and text sizes in points.
import { escHtml } from '../shared/popup-dialog-host.js';

const PT = 72 / 25.4, n2 = v => Number(v).toFixed(2), n3 = v => String(+Number(v).toFixed(3));
export const textWidth = (text, pt, bold = false) => (String(text ?? '').length * pt * (bold ? 0.54 : 0.49)) / PT;
export function fitText(text, maxMm, pt, bold = false) {
  let s = String(text ?? '');
  if (textWidth(s, pt, bold) <= maxMm) return s;
  while (s.length > 2 && textWidth(`${s}..`, pt, bold) > maxMm) s = s.slice(0, -1);
  return s.length <= 2 ? s : `${s}..`;
}
const turn = (cx, cy, deg) => { const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a); return ([x, y]) => [cx + x * c - y * s, cy + x * s + y * c]; };

// Characters Helvetica in a PDF cannot show get their plain equivalent.
const PLAIN = { '—': '-', '–': '-', '·': '|', '×': 'x', '→': '->', '…': '...', '’': "'", '‘': "'", '“': '"', '”': '"', '≥': '>=', '≤': '<=', '±': '+/-', '°': ' deg', '³': '3', '²': '2' };
const pdfText = s => String(s ?? '').replace(/[^\x20-\x7e]/g, ch => PLAIN[ch] ?? '?').replace(/[\\()]/g, '\\$&');

export function makePdfPen() {
  const cmds = ['1 J 1 j'], at = (x, y) => `${n2(x * PT)} ${n2(y * PT)}`;
  const rgb = hex => [1, 3, 5].map(i => (parseInt(hex.slice(i, i + 2), 16) / 255).toFixed(3)).join(' ');
  const paint = (path, fill, stroke, width, dash) => {
    if (dash) cmds.push(`q [${dash.join(' ')}] 0 d`);
    cmds.push(`${fill ? `${rgb(fill)} rg ` : ''}${stroke ? `${rgb(stroke)} RG ${n2(width)} w ` : ''}${path} ${fill && stroke ? 'B' : fill ? 'f' : 'S'}`);
    if (dash) cmds.push('Q');
  };
  const pen = {
    line(x1, y1, x2, y2, stroke = '#0f2238', width = 0.6, dash = null) { paint(`${at(x1, y1)} m ${at(x2, y2)} l`, null, stroke, width, dash); },
    poly(points, fill, stroke, width = 0.6, dash = null) { paint(`${points.map((p, i) => `${at(...p)} ${i ? 'l' : 'm'}`).join(' ')} h`, fill, stroke, width, dash); },
    rect(x, y, w, h, fill, stroke, width = 0.6, dash = null) { pen.poly([[x, y], [x + w, y], [x + w, y + h], [x, y + h]], fill, stroke, width, dash); },
    circle(cx, cy, r, fill, stroke, width = 0.8) {
      const k = 0.55228 * r, c = (a, b, d) => `${at(...a)} ${at(...b)} ${at(...d)} c`;
      paint([`${at(cx + r, cy)} m`, c([cx + r, cy + k], [cx + k, cy + r], [cx, cy + r]), c([cx - k, cy + r], [cx - r, cy + k], [cx - r, cy]), c([cx - r, cy - k], [cx - k, cy - r], [cx, cy - r]), c([cx + k, cy - r], [cx + r, cy - k], [cx + r, cy])].join(' '), fill, stroke, width);
    },
    text(x, y, text, pt = 8, color = '#0f2238', align = 'left', bold = false) {
      const s = String(text ?? ''), dx = align === 'center' ? textWidth(s, pt, bold) / 2 : align === 'right' ? textWidth(s, pt, bold) : 0;
      cmds.push(`BT ${rgb(color)} rg ${bold ? '/F2' : '/F1'} ${n2(pt)} Tf ${at(x - dx, y)} Td (${pdfText(s)}) Tj ET`);
    },
    turned(cx, cy, deg, draw) { const to = turn(cx, cy, deg); draw({ line: (x1, y1, x2, y2, ...style) => pen.line(...to([x1, y1]), ...to([x2, y2]), ...style), poly: (points, ...style) => pen.poly(points.map(to), ...style) }); },
    spot(_attrs, draw) { draw(); },
    output: () => `${cmds.join('\n')}\n`,
  };
  return pen;
}

export function makeSvgPen(width, height) {
  const out = [], Y = y => n3(height - y), px = pt => n3(pt / PT), dashed = d => (d ? ` stroke-dasharray="${d.map(v => n3(v / PT)).join(',')}"` : '');
  const paint = (fill, stroke, w, dash) => ` fill="${fill || 'none'}"${stroke ? ` stroke="${stroke}" stroke-width="${px(w)}"` : ''}${dashed(dash)}`;
  const strokes = (X, Yy) => ({
    line(x1, y1, x2, y2, stroke = '#0f2238', w = 0.6, dash = null) { out.push(`<line x1="${X(x1)}" y1="${Yy(y1)}" x2="${X(x2)}" y2="${Yy(y2)}" stroke="${stroke}" stroke-width="${px(w)}"${dashed(dash)}/>`); },
    poly(points, fill, stroke, w = 0.6, dash = null) { out.push(`<polygon points="${points.map(p => `${X(p[0])},${Yy(p[1])}`).join(' ')}"${paint(fill, stroke, w, dash)}/>`); },
  });
  return {
    ...strokes(n3, Y),
    rect(x, y, w, h, fill, stroke, lw = 0.6, dash = null) { out.push(`<rect x="${n3(x)}" y="${Y(y + h)}" width="${n3(w)}" height="${n3(h)}"${paint(fill, stroke, lw, dash)}/>`); },
    circle(cx, cy, r, fill, stroke, w = 0.8) { out.push(`<circle cx="${n3(cx)}" cy="${Y(cy)}" r="${n3(r)}"${paint(fill, stroke, w)}/>`); },
    text(x, y, text, pt = 8, color = '#0f2238', align = 'left', bold = false) { out.push(`<text x="${n3(x)}" y="${Y(y)}" font-size="${px(pt)}" fill="${color}"${bold ? ' font-weight="700"' : ''}${align === 'left' ? '' : ` text-anchor="${align === 'center' ? 'middle' : 'end'}"`}>${escHtml(String(text ?? ''))}</text>`); },
    turned(cx, cy, deg, draw) { out.push(`<g transform="translate(${n3(cx)},${Y(cy)}) rotate(${n3(-deg)})">`); draw(strokes(n3, y => n3(-y))); out.push('</g>'); },
    /** A part of the drawing that can be clicked, for example {hold:'H5'}. */
    spot(attrs, draw) { out.push(`<g class="hotspot"${Object.entries(attrs).map(([k, v]) => ` data-${k}="${escHtml(v)}"`).join('')}>`); draw(); out.push('</g>'); },
    output: () => `<svg viewBox="0 0 ${n3(width)} ${n3(height)}" xmlns="http://www.w3.org/2000/svg" font-family="Helvetica, Arial, sans-serif">${out.join('')}</svg>`,
  };
}
