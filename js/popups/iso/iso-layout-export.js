// Sheet rendering (HLR + Solid-Line + Ghost stubs + MTO + Title Block) and vector PDF 1.4 / SVG / CSV exporters.
import { DEFAULT_COMP_COLORS, SUPPORT_CATS } from './iso-scene-ingest.js';
import { sanitizeSpreadsheetCell } from '../../../core/spreadsheet-cell.js';
import { DEFAULT_PAGE_STYLE, MTO_COL_SPECS, PAPER_SIZES, buildSolidLine2D, dot3, getProjectedSegments, northDirection, scoreCamera } from './iso-hlr-math.js';
import { approxWMm, boundsOfSegs, buildDimensionChains, buildMtoRows, mtoWeightTotal, clipSegToCirclesUnion, clipSegToRect2D, evalTemplate, niceScaleBar, solveSheetAnnotations, truncateForCol } from './iso-annotations.js';

const MM_TO_PT = 72 / 25.4;
const hexToRgb = hex => { const h = String(hex || '#2e7dc7').replace('#', ''); return [parseInt(h.slice(0, 2), 16) || 0, parseInt(h.slice(2, 4), 16) || 0, parseInt(h.slice(4, 6), 16) || 0]; };
const rgbToHex = rgb => '#' + rgb.map(v => Math.max(0, Math.min(255, v)).toString(16).padStart(2, '0')).join('');

export function getSheetStyle(state, sheet) {
  const m = {
    ...DEFAULT_PAGE_STYLE,
    mtoIncludeCats: { ...DEFAULT_PAGE_STYLE.mtoIncludeCats },
    mtoColumns: [...DEFAULT_PAGE_STYLE.mtoColumns],
  };
  for (const src of [state.globalDefaults || {}, sheet?.overrides || {}]) {
    for (const [k, v] of Object.entries(src)) {
      if (v === undefined || v === null) continue;
      if (k === 'mtoIncludeCats') m.mtoIncludeCats = Object.assign({}, m.mtoIncludeCats, v);
      else if (k === 'mtoColumns' && Array.isArray(v)) m.mtoColumns = [...v];
      else m[k] = v;
    }
  }
  return m;
}

export function getPlotColors(plotMode) {
  if (plotMode === 'mono') return { bg: [255, 255, 255], ink: [15, 23, 42], muted: [100, 116, 139], panel: [241, 245, 249], boxFill: [255, 255, 255], ghost: [165, 175, 190], mtoHdr: [30, 41, 59], mtoHdrTx: [255, 255, 255] };
  if (plotMode === 'blueprint') return { bg: [10, 34, 68], ink: [224, 242, 254], muted: [125, 211, 252], panel: [15, 48, 92], boxFill: [12, 40, 78], ghost: [96, 138, 186], mtoHdr: [2, 132, 199], mtoHdrTx: [255, 255, 255] };
  if (plotMode === 'printdark') return { bg: [255, 255, 255], ink: [12, 20, 34], muted: [82, 96, 112], panel: [238, 242, 247], boxFill: [255, 255, 255], ghost: [156, 168, 184], mtoHdr: [15, 23, 42], mtoHdrTx: [255, 255, 255] };
  return { bg: [255, 255, 255], ink: [15, 23, 42], muted: [100, 116, 139], panel: [241, 245, 249], boxFill: [255, 255, 255], ghost: [160, 172, 188], mtoHdr: [15, 23, 42], mtoHdrTx: [255, 255, 255] };
}

export function getPaperDims(state) {
  const b = PAPER_SIZES[state.paperSize] || PAPER_SIZES.A3;
  return state.paperOrient === 'portrait' ? { w: Math.min(b.w, b.h), h: Math.max(b.w, b.h) } : { w: Math.max(b.w, b.h), h: Math.min(b.w, b.h) };
}

export function renderSheetToTarget(scene, hlrCache, state, sheet, sIdx, totalSheets, target, forceExactHlr, isRotDragging = false) {
  const st = getSheetStyle(state, sheet), paper = getPaperDims(state), pal = getPlotColors(state.plotMode);
  const margin = state.optZones ? 12 : 8;
  const frame = { x: margin, y: margin, w: paper.w - 2 * margin, h: paper.h - 2 * margin };
  const tbH = Math.max(20, Math.min(25, paper.h * 0.085));
  const tb = { x: frame.x, y: frame.y, w: frame.w, h: tbH }, vp = { x: frame.x, y: frame.y + tbH, w: frame.w, h: frame.h - tbH };
  const incIds = sheet.includeIds || null, idSet = incIds ? new Set(incIds) : null;
  const useHlr = forceExactHlr || (state.hlrMode === 'hlr' && !isRotDragging);
  const proj = getProjectedSegments(scene, hlrCache, st.rotAngleDeg, st.elevDeg, st.rotAxis, useHlr, st.supportScale);
  const clash3d = scoreCamera(scene, st.rotAngleDeg, st.elevDeg, st.rotAxis, incIds);

  target.fillRect(0, 0, paper.w, paper.h, pal.bg);
  if (state.optZones) {
    const op = 5; target.strokeRect(op, op, paper.w - 2 * op, paper.h - 2 * op, pal.muted, 0.2);
    for (let i = 1; i < 6; i++) { const gx = frame.x + (frame.w * i) / 6; target.line(gx, op, gx, frame.y, pal.muted, 0.2); target.line(gx, frame.y + frame.h, gx, paper.h - op, pal.muted, 0.2); }
    for (let i = 0; i < 6; i++) { const gx = frame.x + (frame.w * (i + 0.5)) / 6; target.text(gx, op + 1.8, String(i + 1), 2.5, pal.muted, 'center', true); target.text(gx, frame.y + frame.h + 1.8, String(i + 1), 2.5, pal.muted, 'center', true); }
    for (let j = 1; j < 4; j++) { const gy = frame.y + (frame.h * j) / 4; target.line(op, gy, frame.x, gy, pal.muted, 0.2); target.line(frame.x + frame.w, gy, paper.w - op, gy, pal.muted, 0.2); }
    ['D', 'C', 'B', 'A'].forEach((rl, j) => { const gy = frame.y + (frame.h * (j + 0.5)) / 4 - 1; target.text(op + 3.5, gy, rl, 2.5, pal.muted, 'center', true); target.text(frame.x + frame.w + 3.5, gy, rl, 2.5, pal.muted, 'center', true); });
  }
  target.strokeRect(frame.x, frame.y, frame.w, frame.h, pal.ink, 0.55);

  const mtoCols = (st.mtoColumns || []).filter(c => c in MTO_COL_SPECS);
  const activeCols = mtoCols.length ? mtoCols : ['pt', 'qty', 'size', 'desc', 'mat', 'wt'];
  const mtoRows = st.mtoPos !== 'off' ? buildMtoRows(scene, incIds, st, state.lineVisible) : [];
  const mtoSc = Math.max(0.5, Math.min(2.5, Number(st.mtoScale) || 1.0));
  let mtoFz = Math.max(1.2, (Number(st.mtoFontSizeMm) || 2.65) * mtoSc);
  let mtoTfz = Math.max(mtoFz + 0.3, (Number(st.mtoTitleFontSizeMm) || 3.20) * mtoSc);
  let mtoRh = Math.max(mtoFz + 1.45, (Number(st.mtoRowHeightMm) || 5.00) * mtoSc);
  const mtoW = Math.max(75, Math.min(vp.w * 0.65, (Number(st.mtoWidthMm) || 152) * mtoSc)), mtoTitleH = Math.max(5.5, mtoTfz + 3.2), hasFooter = !!st.mtoShowTotalWeight;
  let mtoH = mtoRows.length ? mtoTitleH + (mtoRows.length + 1 + (hasFooter ? 1 : 0)) * mtoRh : 0;
  if (mtoRows.length && mtoH > vp.h - 14) {
    const ar = mtoRows.length + 1 + (hasFooter ? 1 : 0);
    mtoRh = Math.max(2.3, (vp.h - 14 - mtoTitleH) / Math.max(1, ar));
    mtoFz = Math.min(mtoFz, Math.max(1.2, mtoRh - 1.05));
    mtoTfz = Math.min(mtoTfz, Math.max(mtoFz + 0.3, mtoTitleH - 2.2));
    mtoH = mtoTitleH + ar * mtoRh;
  }
  let mtoRect = null;
  if (mtoRows.length) {
    const bx = st.mtoPos === 'tl' || st.mtoPos === 'bl' ? vp.x + 3 : vp.x + vp.w - mtoW - 3;
    const by = st.mtoPos === 'tl' || st.mtoPos === 'tr' ? vp.y + vp.h - mtoH - 8.5 : vp.y + 3;
    mtoRect = [bx, by, bx + mtoW, by + mtoH];
  }

  let rawB;
  if (sheet.crop) {
    rawB = { minX: sheet.crop.minX, minY: sheet.crop.minY, maxX: sheet.crop.maxX, maxY: sheet.crop.maxY, cx: (sheet.crop.minX + sheet.crop.maxX) / 2, cy: (sheet.crop.minY + sheet.crop.maxY) / 2, w: Math.max(100, sheet.crop.maxX - sheet.crop.minX), h: Math.max(100, sheet.crop.maxY - sheet.crop.minY) };
  } else {
    const bb = boundsOfSegs(proj.segs, incIds), pw = Math.max(bb.w, bb.h) * (incIds ? 0.34 : 0.28);
    rawB = { minX: bb.minX - pw, minY: bb.minY - pw, maxX: bb.maxX + pw, maxY: bb.maxY + pw, cx: bb.cx, cy: bb.cy, w: bb.w + 2 * pw, h: bb.h + 2 * pw };
  }
  const mtoBiasX = mtoRect ? ((st.mtoPos === 'tl' || st.mtoPos === 'bl' ? 1 : -1) * mtoW * (incIds ? 0.19 : 0.22)) : 0;
  const availW = Math.max(40, vp.w - 32 - (mtoRect ? mtoW * 0.42 : 0)), availH = Math.max(20, vp.h - 34);
  const mmPerMm = st.scaleMode !== 'auto' ? (1 / (parseFloat(st.scaleMode) || 30)) * (sheet.zoomMul || 1) : Math.min(availW / rawB.w, availH / rawB.h) * (sheet.zoomMul || 1);
  const effScale = 1 / mmPerMm;
  const vcx = vp.x + vp.w / 2 + mtoBiasX + (sheet.panX || 0), vcy = vp.y + vp.h / 2 - 4 + (sheet.panY || 0);
  const w2p = (wx, wy) => [vcx + (wx - rawB.cx) * mmPerMm, vcy + (wy - rawB.cy) * mmPerMm];
  const p2w = (px, py) => [rawB.cx + (px - vcx) / mmPerMm, rawB.cy + (py - vcy) / mmPerMm];
  const w3p = p3 => [vcx + (dot3(p3, proj.R) - rawB.cx) * mmPerMm, vcy + (dot3(p3, proj.U) - rawB.cy) * mmPerMm];

  target.pushClip(vp.x + 0.3, vp.y + 0.3, vp.w - 0.6, vp.h - 0.6);
  const ghostB = new Map(), actB = new Map(), allGeoPaper = [], legend = new Map();
  const rawGhost = [], actXs = [], actYs = [], pipeRep = st.pipeRepMode === 'solid_line' ? 'solid_line' : 'profile';
  const solidLw = Math.max(0.30, Math.min(2.20, Number(st.solidLineWidthMm ?? 0.85))), symLw = Math.max(0.28, solidLw * 0.68);
  const ghostPct = Math.max(0, Math.min(40, Number(st.ghostExtentPct ?? 25))), showGhost = !!st.ghostOthers && ghostPct > 0 && !!idSet;
  const resolveCol = (comp, origCol) => {
    let col = hexToRgb(state.compColors[comp] || rgbToHex(origCol));
    if (state.plotMode === 'mono') col = [15, 20, 28];
    else if (state.plotMode === 'blueprint') col = [235, 245, 255];
    else if (state.plotMode === 'printdark') col = col.map(v => Math.round(v * 0.72));
    return col;
  };
  let solidData = { segs: [], dots: [] };
  if (pipeRep === 'solid_line') {
    solidData = buildSolidLine2D(scene, w3p, mmPerMm, st.fittingSymScale ?? 1.0, st.showWeldDots !== false);
    const symbolised = new Set(solidData.segs.map(s => s[4]));
    for (const s of proj.segs) {
      const [x0, y0, x1, y1, eid, line, comp, origCol] = s;
      if (symbolised.has(eid) || state.compVisible[comp] === false || (!idSet && state.lineVisible[line] === false)) continue;
      const isFocus = !idSet || idSet.has(eid);
      const [px0, py0] = w2p(x0, y0), [px1, py1] = w2p(x1, y1);
      if ((px0 < vp.x - 5 && px1 < vp.x - 5) || (px0 > vp.x + vp.w + 5 && px1 > vp.x + vp.w + 5) || (py0 < vp.y - 5 && py1 < vp.y - 5) || (py0 > vp.y + vp.h + 5 && py1 > vp.y + vp.h + 5)) continue;
      if (isFocus) {
        const col = resolveCol(comp, origCol), lw = SUPPORT_CATS.has(comp) ? state.lwSupp : state.lwValve, k = `${col.join(',')}|${lw.toFixed(2)}`;
        let b = actB.get(k); if (!b) { b = { color: col, lw, pts: [] }; actB.set(k, b); }
        b.pts.push(px0, py0, px1, py1); actXs.push(px0, px1); actYs.push(py0, py1);
        if ((px1 - px0) ** 2 + (py1 - py0) ** 2 >= 1.5) allGeoPaper.push([px0, py0, px1, py1]);
        const lg = legend.get(comp) || { color: col, count: 0 }; lg.count++; legend.set(comp, lg);
      } else if (showGhost && (st.ghostShowSupports || !SUPPORT_CATS.has(comp))) rawGhost.push([px0, py0, px1, py1, Math.max(0.16, state.lwGhost)]);
    }
    for (const s of solidData.segs) {
      const [px0, py0, px1, py1, eid, line, comp, origCol, role] = s;
      if (state.compVisible[comp] === false || (!idSet && state.lineVisible[line] === false)) continue;
      const isFocus = !idSet || idSet.has(eid);
      if ((px0 < vp.x - 5 && px1 < vp.x - 5) || (px0 > vp.x + vp.w + 5 && px1 > vp.x + vp.w + 5) || (py0 < vp.y - 5 && py1 < vp.y - 5) || (py0 > vp.y + vp.h + 5 && py1 > vp.y + vp.h + 5)) continue;
      if (isFocus) {
        const col = resolveCol(comp, origCol), lw = role === 'symbol' ? symLw : solidLw, k = `${col.join(',')}|${lw.toFixed(2)}`;
        let b = actB.get(k); if (!b) { b = { color: col, lw, pts: [] }; actB.set(k, b); }
        b.pts.push(px0, py0, px1, py1); actXs.push(px0, px1); actYs.push(py0, py1);
        if ((px1 - px0) ** 2 + (py1 - py0) ** 2 >= 1.5) allGeoPaper.push([px0, py0, px1, py1]);
        const lg = legend.get(comp) || { color: col, count: 0 }; lg.count++; legend.set(comp, lg);
      } else if (showGhost) rawGhost.push([px0, py0, px1, py1, Math.max(0.28, solidLw * 0.55)]);
    }
  } else {
    for (const s of proj.segs) {
      const [x0, y0, x1, y1, eid, line, comp, origCol] = s;
      if (state.compVisible[comp] === false || (!idSet && state.lineVisible[line] === false)) continue;
      const isFocus = !idSet || idSet.has(eid), [px0, py0] = w2p(x0, y0), [px1, py1] = w2p(x1, y1);
      if ((px0 < vp.x - 5 && px1 < vp.x - 5) || (px0 > vp.x + vp.w + 5 && px1 > vp.x + vp.w + 5) || (py0 < vp.y - 5 && py1 < vp.y - 5) || (py0 > vp.y + vp.h + 5 && py1 > vp.y + vp.h + 5)) continue;
      if (isFocus) {
        const col = resolveCol(comp, origCol), lw = SUPPORT_CATS.has(comp) ? state.lwSupp : ((comp === 'VALVE' || comp === 'FLANGE') ? state.lwValve : state.lwPipe);
        const k = `${col.join(',')}|${lw.toFixed(2)}`; let b = actB.get(k); if (!b) { b = { color: col, lw, pts: [] }; actB.set(k, b); }
        b.pts.push(px0, py0, px1, py1); actXs.push(px0, px1); actYs.push(py0, py1);
        if ((px1 - px0) ** 2 + (py1 - py0) ** 2 >= 1.5) allGeoPaper.push([px0, py0, px1, py1]);
        const lg = legend.get(comp) || { color: col, count: 0 }; lg.count++; legend.set(comp, lg);
      } else if (showGhost && (st.ghostShowSupports || !SUPPORT_CATS.has(comp))) rawGhost.push([px0, py0, px1, py1, state.lwGhost]);
    }
  }
  if (rawGhost.length && actXs.length) {
    const rad = Math.max(12, Math.hypot(vp.w, vp.h) * (ghostPct / 100));
    const juncPts = [];
    if (sheet.continuations) for (const cn of sheet.continuations) juncPts.push(w3p(cn.pt3));
    if (!juncPts.length) juncPts.push([(Math.min(...actXs) + Math.max(...actXs)) / 2, (Math.min(...actYs) + Math.max(...actYs)) / 2]);
    const circles = juncPts.map(([jx, jy]) => [jx, jy, rad]);
    for (const [gx0, gy0, gx1, gy1, glw] of rawGhost) {
      const k = glw.toFixed(2); let b = ghostB.get(k); if (!b) { b = { lw: glw, pts: [] }; ghostB.set(k, b); }
      for (const piece of clipSegToCirclesUnion(gx0, gy0, gx1, gy1, circles)) {
        const clipped = clipSegToRect2D(...piece, [vp.x + 2, vp.y + 2, vp.x + vp.w - 2, vp.y + vp.h - 2]);
        if (clipped) b.pts.push(...clipped);
      }
    }
  }
  for (const b of ghostB.values()) if (b.pts.length) target.segments(b.pts, pal.ghost, b.lw, !!st.ghostDashed);
  for (const b of actB.values()) if (b.pts.length) target.segments(b.pts, b.color, b.lw, false);
  if (pipeRep === 'solid_line' && st.showWeldDots !== false && solidData.dots.length) {
    const dr = Math.max(0.7, solidLw * 0.92);
    for (const [dx, dy, eid, line, comp, origCol] of solidData.dots) {
      if ((idSet && !idSet.has(eid)) || state.compVisible[comp] === false || (!idSet && state.lineVisible[line] === false)) continue;
      target.dot(dx, dy, dr, resolveCol(comp, origCol));
    }
  }

  const dimChains = buildDimensionChains(scene, incIds), calloutSpecs = [];
  const asc = Math.max(0.6, Math.min(2.2, Number(st.annoScale) || 1)), active = idSet ? scene.instances.filter(x => idSet.has(x.id)) : scene.instances;
  const lf = Math.max(1.4, (Number(st.lineFontSizeMm) || 2.8) * asc), sf = Math.max(1.4, (Number(st.suppFontSizeMm) || 2.6) * asc), ff = Math.max(1.4, (Number(st.fitFontSizeMm) || 2.4) * asc), cf = Math.max(1.4, (Number(st.contFontSizeMm) || 2.5) * asc);
  if (st.showLineLabels) {
    const seen = new Set();
    for (const inst of active) {
      if (!inst.pipe || !inst.pipe.lengthMm) continue;
      const lbl = evalTemplate(st.lineTemplate, inst.meta); if (!lbl) continue;
      const k = st.lineLabelFreq === 'perLine' ? inst.line : (st.lineLabelFreq === 'perSegment' ? String(inst.id) : `${inst.line}|${inst.meta.NominalBore || ''}`);
      if (seen.has(k)) continue; seen.add(k);
      calloutSpecs.push({ keyId: `L:${k}`, prio: 1, isSup: false, anchor: w3p(inst.center), lines: [lbl], fzMm: lf, color: resolveCol(inst.comp, inst.color) });
    }
  }
  if (st.showSuppLabels) {
    for (const inst of active) {
      if (inst.meta.Type !== 'SUPPORT') continue;
      const lbl = evalTemplate(st.suppTemplate, inst.meta); if (!lbl) continue;
      const piv = [Math.min(Math.max(inst.orig[0], inst.bmin[0]), inst.bmax[0]), Math.min(Math.max(inst.orig[1], inst.bmin[1]), inst.bmax[1]), Math.min(Math.max(inst.orig[2], inst.bmin[2]), inst.bmax[2])];
      const sc = Number(st.supportScale) || 1;
      calloutSpecs.push({ keyId: `S:${inst.meta.ComponentId || inst.id}`, prio: 0, isSup: true, anchor: w3p([piv[0] + (inst.center[0] - piv[0]) * sc, piv[1] + (inst.center[1] - piv[1]) * sc, piv[2] + (inst.center[2] - piv[2]) * sc]), lines: [lbl], fzMm: sf, color: resolveCol(inst.comp, inst.color) });
    }
  }
  if (st.showFitLabels) for (const inst of active) if (inst.meta.Type !== 'SUPPORT' && inst.meta.Type !== 'PIPE') calloutSpecs.push({ keyId: `F:${inst.id}`, prio: 2, isSup: false, anchor: w3p(inst.center), lines: [inst.meta.ComponentId || inst.comp], fzMm: ff, color: resolveCol(inst.comp, inst.color) });
  if (st.showContLabels && sheet.continuations?.length) for (const cn of sheet.continuations) calloutSpecs.push({ keyId: `C:${cn.targetSheet}|${cn.tag}`, prio: 1, isSup: false, anchor: w3p(cn.pt3), lines: [cn.label], fzMm: cf, color: pal.muted });

  const reserved = []; if (mtoRect) reserved.push(mtoRect);
  if (state.optNorthArrow) reserved.push([vp.x + vp.w - 30, vp.y + vp.h - 26, vp.x + vp.w - 2, vp.y + vp.h - 2]);
  if (state.optScaleBar) reserved.push([vp.x + vp.w - 70, vp.y + 2, vp.x + vp.w - 2, vp.y + 14]);
  const lgList = Array.from(legend.entries()).sort((a, b) => a[0].localeCompare(b[0])).slice(0, 8);
  let legendRect = null;
  if (state.optLegend && lgList.length) {
    const lx = st.mtoPos === 'bl' ? vp.x + vp.w - 58 : vp.x + 3, ly = vp.y + 3, lh = 5.5 + lgList.length * 3.8;
    legendRect = [lx, ly, lx + 54, ly + lh];
    reserved.push(legendRect);
  }
  const anno = solveSheetAnnotations(vp, reserved, allGeoPaper, dimChains, calloutSpecs, w3p, st, sheet.labelOffsets);
  const extOv = Math.max(0.8, Math.min(6, Number(st.dimExtOvershootMm) || 2.4)), dimLw = Math.max(0.1, Math.min(0.6, Number(st.dimLineWidthMm) || 0.25)), annoLw = Math.max(0.1, Math.min(0.6, Number(st.annoLineWidthMm) || 0.25));
  for (const d of anno.placedDims) {
    const c = resolveCol('PIPE', d.color);
    target.line(d.p0[0], d.p0[1], d.d0[0] + d.nx * extOv, d.d0[1] + d.ny * extOv, c, dimLw * 0.72);
    target.line(d.p1[0], d.p1[1], d.d1[0] + d.nx * extOv, d.d1[1] + d.ny * extOv, c, dimLw * 0.72);
    target.line(d.d0[0], d.d0[1], d.d1[0], d.d1[1], c, dimLw);
    if (st.dimTerminator === 'arrow') { target.arrow(d.d0[0], d.d0[1], -d.ux, -d.uy, d.tickSz * 0.55, c); target.arrow(d.d1[0], d.d1[1], d.ux, d.uy, d.tickSz * 0.55, c); }
    else { const hx = (d.ux + d.nx) * d.tickSz * 0.35, hy = (d.uy + d.ny) * d.tickSz * 0.35; target.line(d.d0[0] - hx, d.d0[1] - hy, d.d0[0] + hx, d.d0[1] + hy, c, dimLw * 1.3); target.line(d.d1[0] - hx, d.d1[1] - hy, d.d1[0] + hx, d.d1[1] + hy, c, dimLw * 1.3); }
    target.fillRect(d.rect[0], d.rect[1], d.rect[2] - d.rect[0], d.rect[3] - d.rect[1], pal.boxFill);
    target.strokeRect(d.rect[0], d.rect[1], d.rect[2] - d.rect[0], d.rect[3] - d.rect[1], c, 0.22);
    target.text(d.mx, d.my - d.dimFz * 0.35, d.txt, d.dimFz, pal.ink, 'center', true);
  }
  for (const pc of anno.placedCallouts) {
    const sp = pc.spec, [bx0, by0, bx1, by1] = pc.box, lwA = annoLw * (pc.isSup ? 1.25 : 1);
    target.line(sp.anchor[0], sp.anchor[1], pc.ex ?? (bx0 + bx1) / 2, pc.ey ?? (by0 + by1) / 2, pc.color, lwA);
    if (st.annoLeaderTerm !== 'none') target.dot(sp.anchor[0], sp.anchor[1], Math.max(0.4, Number(st.annoLeaderSizeMm) || 1.05), pc.color);
    target.fillRect(bx0, by0, bx1 - bx0, by1 - by0, pal.boxFill);
    target.strokeRect(bx0, by0, bx1 - bx0, by1 - by0, pc.color, pc.isSup ? 0.36 : 0.24);
    for (let li = 0; li < sp.lines.length; li++) target.text((bx0 + bx1) / 2, by1 - 1.4 - (li + 0.82) * sp.fzMm * 1.18, sp.lines[li], sp.fzMm, pc.color, 'center', pc.isSup);
  }
  target.popClip();

  if (mtoRect) {
    const [bx, by] = mtoRect, totWt = mtoWeightTotal(mtoRows);
    const totalW = activeCols.reduce((s, k) => s + MTO_COL_SPECS[k].weight, 0);
    const colWidths = activeCols.map(k => (MTO_COL_SPECS[k].weight / totalW) * mtoW);
    target.fillRect(bx, by, mtoW, mtoH, pal.bg); target.strokeRect(bx, by, mtoW, mtoH, pal.ink, 0.35);
    let cy = by + mtoH - mtoTitleH;
    target.fillRect(bx, cy, mtoW, mtoTitleH, pal.mtoHdr);
    target.text(bx + 2.5, cy + (mtoTitleH - mtoTfz * 0.72) / 2, st.mtoTitle || 'BILL OF MATERIALS', mtoTfz, pal.mtoHdrTx, 'left', true);
    cy -= mtoRh;
    target.fillRect(bx, cy, mtoW, mtoRh, pal.panel);
    let cx = bx;
    for (let i = 0; i < activeCols.length; i++) {
      const k = activeCols[i], cw = colWidths[i], al = MTO_COL_SPECS[k].align;
      target.text(al === 'center' ? cx + cw / 2 : al === 'right' ? cx + cw - 1.5 : cx + 1.5, cy + (mtoRh - mtoFz * 0.72) / 2, MTO_COL_SPECS[k].header, mtoFz, pal.ink, al, true);
      cx += cw;
    }
    for (const r of mtoRows) {
      cy -= mtoRh; target.line(bx, cy + mtoRh, bx + mtoW, cy + mtoRh, pal.muted, 0.16);
      if (r.kind === 'section') { target.fillRect(bx, cy, mtoW, mtoRh, pal.panel); target.text(bx + 2, cy + (mtoRh - mtoFz * 0.72) / 2, `${r.title} (${r.subWt})`, mtoFz, pal.ink, 'left', true); continue; }
      cx = bx;
      for (let i = 0; i < activeCols.length; i++) {
        const k = activeCols[i], cw = colWidths[i], al = MTO_COL_SPECS[k].align;
        target.text(al === 'center' ? cx + cw / 2 : al === 'right' ? cx + cw - 1.5 : cx + 1.5, cy + (mtoRh - mtoFz * 0.72) / 2, truncateForCol(r[k], cw - 2.2, mtoFz, false), mtoFz, pal.ink, al, false);
        cx += cw;
      }
    }
    if (hasFooter) {
      cy -= mtoRh; target.fillRect(bx, cy, mtoW, mtoRh, pal.panel);
      target.text(bx + 2.5, cy + (mtoRh - mtoFz * 0.72) / 2, 'TOTAL WEIGHT', mtoFz, pal.ink, 'left', true);
      target.text(bx + mtoW - 2, cy + (mtoRh - mtoFz * 0.72) / 2, totWt.text, mtoFz, pal.ink, 'right', true);
    }
  }

  if (legendRect) {
    const [lx0, ly0, lx1, ly1] = legendRect;
    target.fillRect(lx0, ly0, lx1 - lx0, ly1 - ly0, pal.bg);
    target.strokeRect(lx0, ly0, lx1 - lx0, ly1 - ly0, pal.muted, 0.25);
    target.fillRect(lx0, ly1 - 4.8, lx1 - lx0, 4.8, pal.panel);
    target.text(lx0 + 2, ly1 - 3.4, 'LEGEND', 2.2, pal.ink, 'left', true);
    lgList.forEach(([comp, info], idx) => {
      const ry = ly1 - 5.2 - (idx + 1) * 3.8;
      target.fillRect(lx0 + 2, ry + 0.6, 3.2, 2.2, info.color);
      target.text(lx0 + 6.5, ry + 0.9, `${comp} (${info.count})`, 2.0, pal.ink, 'left', false);
    });
  }
  if (state.optNorthArrow) {
    const nx = vp.x + vp.w - 15, ny = vp.y + vp.h - 14;
    const north = northDirection(st.rotAxis), nd = [dot3(north, proj.R), dot3(north, proj.U)], nl = Math.hypot(nd[0], nd[1]) || 1;
    target.strokeRect(nx - 12, ny - 10, 24, 20, pal.muted, 0.22);
    target.arrow(nx + (nd[0] / nl) * 7, ny + (nd[1] / nl) * 7, nd[0] / nl, nd[1] / nl, 2.2, pal.ink);
    target.line(nx - (nd[0] / nl) * 5, ny - (nd[1] / nl) * 5, nx + (nd[0] / nl) * 5, ny + (nd[1] / nl) * 5, pal.ink, 0.45);
    target.text(nx, ny - 8.5, `NORTH (${st.rotAxis} ${Math.round(st.rotAngleDeg)}°)`, 2.1, pal.ink, 'center', true);
  }
  if (state.optScaleBar) {
    const sb = niceScaleBar(effScale, 42), sx1 = vp.x + vp.w - 6, sx0 = sx1 - sb.barW, sy = vp.y + 6;
    target.line(sx0, sy, sx1, sy, pal.ink, 0.55); target.line(sx0, sy - 1.5, sx0, sy + 1.5, pal.ink, 0.55); target.line(sx1, sy - 1.5, sx1, sy + 1.5, pal.ink, 0.55);
    target.text((sx0 + sx1) / 2, sy + 2.4, `${sb.label} (1:${Math.round(effScale)})`, 2.2, pal.ink, 'center', true);
  }
  target.fillRect(tb.x, tb.y, tb.w, tb.h, pal.panel); target.strokeRect(tb.x, tb.y, tb.w, tb.h, pal.ink, 0.45);
  target.text(tb.x + 4, tb.y + tb.h - 6.5, `${state.tbTitle} — ${sheet.title}`, 3.5, pal.ink, 'left', true);
  target.text(tb.x + 4, tb.y + tb.h - 11.5, sheet.subtitle || '', 2.4, pal.muted, 'left', false);
  target.text(tb.x + 4, tb.y + 3.2, `SPEC: ${state.tbSpec} | REP: ${pipeRep.toUpperCase()} | CLASH: ${clash3d.hardCount + anno.clashCount} (${anno.stageUsed}) | REV ${state.tbRev} | ${state.tbDate}`, 2.3, pal.ink, 'left', false);
  target.text(tb.x + tb.w - 4, tb.y + tb.h - 6.5, state.tbDwgNo, 3.2, pal.ink, 'right', true);
  target.text(tb.x + tb.w - 4, tb.y + 3.2, `SHEET ${sIdx + 1} OF ${totalSheets}`, 2.8, pal.ink, 'right', true);
  return { xform: { p2w, w2p, w3p }, clash3d, anno, effScale };
}

export function makeCanvasTarget(ctx, paper, pxPerMm) {
  const tr = y => (paper.h - y) * pxPerMm, rgb = c => `rgb(${c[0]},${c[1]},${c[2]})`;
  return {
    fillRect(x, y, w, h, c) { ctx.fillStyle = rgb(c); ctx.fillRect(x * pxPerMm, tr(y + h), w * pxPerMm, h * pxPerMm); },
    strokeRect(x, y, w, h, c, lw) { ctx.strokeStyle = rgb(c); ctx.lineWidth = lw * pxPerMm; ctx.strokeRect(x * pxPerMm, tr(y + h), w * pxPerMm, h * pxPerMm); },
    line(x1, y1, x2, y2, c, lw) { ctx.beginPath(); ctx.moveTo(x1 * pxPerMm, tr(y1)); ctx.lineTo(x2 * pxPerMm, tr(y2)); ctx.strokeStyle = rgb(c); ctx.lineWidth = lw * pxPerMm; ctx.stroke(); },
    dot(x, y, r, c) { ctx.beginPath(); ctx.arc(x * pxPerMm, tr(y), r * pxPerMm, 0, Math.PI * 2); ctx.fillStyle = rgb(c); ctx.fill(); },
    arrow(tx, ty, dx, dy, sz, c) {
      const ln = Math.hypot(dx, dy); if (ln < 1e-6) return;
      const ux = dx / ln, uy = dy / ln, px = -uy, py = ux, len = sz * 2.1, hw = sz * 0.65, bx = tx - ux * len, by = ty - uy * len;
      ctx.beginPath(); ctx.moveTo(tx * pxPerMm, tr(ty)); ctx.lineTo((bx + px * hw) * pxPerMm, tr(by + py * hw)); ctx.lineTo((bx - px * hw) * pxPerMm, tr(by - py * hw)); ctx.closePath(); ctx.fillStyle = rgb(c); ctx.fill();
    },
    segments(pts, c, lw, dashed) {
      ctx.save(); ctx.beginPath();
      if (dashed) ctx.setLineDash([2 * pxPerMm, 1.2 * pxPerMm]);
      for (let i = 0; i < pts.length; i += 4) { ctx.moveTo(pts[i] * pxPerMm, tr(pts[i + 1])); ctx.lineTo(pts[i + 2] * pxPerMm, tr(pts[i + 3])); }
      ctx.strokeStyle = rgb(c); ctx.lineWidth = lw * pxPerMm; ctx.lineCap = 'round'; ctx.stroke(); ctx.restore();
    },
    text(x, y, str, sz, c, al, b) {
      ctx.font = `${b ? '700 ' : ''}${Math.max(6, sz * pxPerMm)}px Helvetica, Arial, sans-serif`;
      ctx.fillStyle = rgb(c); ctx.textAlign = al === 'center' ? 'center' : (al === 'right' ? 'right' : 'left'); ctx.textBaseline = 'alphabetic';
      ctx.fillText(String(str), x * pxPerMm, tr(y));
    },
    pushClip(x, y, w, h) { ctx.save(); ctx.beginPath(); ctx.rect(x * pxPerMm, tr(y + h), w * pxPerMm, h * pxPerMm); ctx.clip(); },
    popClip() { ctx.restore(); },
  };
}

export function buildMultiSheetPdfBytes(scene, hlrCache, state) {
  const paper = getPaperDims(state), pageW = paper.w * MM_TO_PT, pageH = paper.h * MM_TO_PT, objects = [], pageIds = [];
  const pdfEsc = s => String(s).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)').replace(/[^\x20-\x7e]/g, ' ');
  const n2 = v => Number(v).toFixed(2), c2 = rgb => `${(rgb[0] / 255).toFixed(3)} ${(rgb[1] / 255).toFixed(3)} ${(rgb[2] / 255).toFixed(3)}`;
  for (let idx = 0; idx < state.sheets.length; idx++) {
    const cmds = ['1 J 1 j'];
    const target = {
      fillRect(x, y, w, h, c) { cmds.push(`${c2(c)} rg ${n2(x * MM_TO_PT)} ${n2(y * MM_TO_PT)} ${n2(w * MM_TO_PT)} ${n2(h * MM_TO_PT)} re f`); },
      strokeRect(x, y, w, h, c, lw) { cmds.push(`${c2(c)} RG ${n2(lw * MM_TO_PT)} w ${n2(x * MM_TO_PT)} ${n2(y * MM_TO_PT)} ${n2(w * MM_TO_PT)} ${n2(h * MM_TO_PT)} re S`); },
      line(x1, y1, x2, y2, c, lw) { cmds.push(`${c2(c)} RG ${n2(lw * MM_TO_PT)} w ${n2(x1 * MM_TO_PT)} ${n2(y1 * MM_TO_PT)} m ${n2(x2 * MM_TO_PT)} ${n2(y2 * MM_TO_PT)} l S`); },
      dot(x, y, r, c) { let p = `${c2(c)} rg `; for (let k = 0; k < 8; k++) { const a = (k * Math.PI) / 4; p += `${n2((x + r * Math.cos(a)) * MM_TO_PT)} ${n2((y + r * Math.sin(a)) * MM_TO_PT)} ${k === 0 ? 'm' : 'l'} `; } cmds.push(p + 'f'); },
      arrow(tx, ty, dx, dy, sz, c) { const ln = Math.hypot(dx, dy); if (ln < 1e-6) return; const ux = dx / ln, uy = dy / ln, px = -uy, py = ux, len = sz * 2.1, hw = sz * 0.65, bx = tx - ux * len, by = ty - uy * len; cmds.push(`${c2(c)} rg ${n2(tx * MM_TO_PT)} ${n2(ty * MM_TO_PT)} m ${n2((bx + px * hw) * MM_TO_PT)} ${n2((by + py * hw) * MM_TO_PT)} l ${n2((bx - px * hw) * MM_TO_PT)} ${n2((by - py * hw) * MM_TO_PT)} l f`); },
      segments(pts, c, lw, dashed) { if (dashed) cmds.push('q [3.5 2.0] 0 d'); cmds.push(`${c2(c)} RG ${n2(lw * MM_TO_PT)} w`); for (let st = 0; st < pts.length; st += 1000) { let b = ''; const en = Math.min(pts.length, st + 1000); for (let i = st; i < en; i += 4) b += `${n2(pts[i] * MM_TO_PT)} ${n2(pts[i + 1] * MM_TO_PT)} m ${n2(pts[i + 2] * MM_TO_PT)} ${n2(pts[i + 3] * MM_TO_PT)} l\n`; cmds.push(b + 'S'); } if (dashed) cmds.push('Q'); },
      text(x, y, str, sz, c, al, b) { const sp = sz * MM_TO_PT; let tx = x * MM_TO_PT; const wp = approxWMm(str, sz, b) * MM_TO_PT; if (al === 'center') tx -= wp / 2; else if (al === 'right') tx -= wp; cmds.push(`BT ${c2(c)} rg ${b ? '/F2' : '/F1'} ${n2(sp)} Tf ${n2(tx)} ${n2(y * MM_TO_PT)} Td (${pdfEsc(str)}) Tj ET`); },
      pushClip(x, y, w, h) { cmds.push(`q ${n2(x * MM_TO_PT)} ${n2(y * MM_TO_PT)} ${n2(w * MM_TO_PT)} ${n2(h * MM_TO_PT)} re W n`); },
      popClip() { cmds.push('Q'); },
    };
    renderSheetToTarget(scene, hlrCache, state, state.sheets[idx], idx, state.sheets.length, target, true);
    const stream = cmds.join('\n') + '\n', pid = 5 + idx * 2, cid = 6 + idx * 2; pageIds.push(pid);
    objects[pid] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${n2(pageW)} ${n2(pageH)}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${cid} 0 R >>`;
    objects[cid] = `<< /Length ${stream.length} >>\nstream\n${stream}endstream`;
  }
  objects[1] = '<< /Type /Catalog /Pages 2 0 R >>'; objects[2] = `<< /Type /Pages /Kids [${pageIds.map(id => id + ' 0 R').join(' ')}] /Count ${pageIds.length} >>`;
  objects[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'; objects[4] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>';
  const enc = new TextEncoder(), chunks = []; let off = 0; const push = s => { const b = enc.encode(s); chunks.push(b); off += b.length; };
  push('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n'); const offs = [0];
  for (let id = 1; id < objects.length; id++) { offs[id] = off; push(`${id} 0 obj\n${objects[id]}\nendobj\n`); }
  const xref = off; push(`xref\n0 ${objects.length}\n0000000000 65535 f \n`);
  for (let id = 1; id < objects.length; id++) push(String(offs[id]).padStart(10, '0') + ' 00000 n \n');
  push(`trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  const out = new Uint8Array(chunks.reduce((s, b) => s + b.length, 0)); let pos = 0; for (const b of chunks) { out.set(b, pos); pos += b.length; } return out;
}

export function buildActiveSheetSvg(scene, hlrCache, state) {
  const s = state.sheets[state.activeIdx], paper = getPaperDims(state), els = [], defs = []; let cid = 0, ic = false;
  const esc = v => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const rgb = c => `rgb(${c[0]},${c[1]},${c[2]})`, fy = y => (paper.h - y).toFixed(2);
  const target = {
    fillRect(x, y, w, h, c) { els.push(`<rect x="${x.toFixed(2)}" y="${fy(y + h)}" width="${w.toFixed(2)}" height="${h.toFixed(2)}" fill="${rgb(c)}"/>`); },
    strokeRect(x, y, w, h, c, lw) { els.push(`<rect x="${x.toFixed(2)}" y="${fy(y + h)}" width="${w.toFixed(2)}" height="${h.toFixed(2)}" fill="none" stroke="${rgb(c)}" stroke-width="${lw.toFixed(2)}"/>`); },
    line(x1, y1, x2, y2, c, lw) { els.push(`<line x1="${x1.toFixed(2)}" y1="${fy(y1)}" x2="${x2.toFixed(2)}" y2="${fy(y2)}" stroke="${rgb(c)}" stroke-width="${lw.toFixed(2)}" stroke-linecap="round"/>`); },
    dot(x, y, r, c) { els.push(`<circle cx="${x.toFixed(2)}" cy="${fy(y)}" r="${r.toFixed(2)}" fill="${rgb(c)}"/>`); },
    arrow(tx, ty, dx, dy, sz, c) { const ln = Math.hypot(dx, dy); if (ln < 1e-6) return; const ux = dx / ln, uy = dy / ln, px = -uy, py = ux, len = sz * 2.1, hw = sz * 0.65, bx = tx - ux * len, by = ty - uy * len; els.push(`<polygon points="${tx.toFixed(2)},${fy(ty)} ${(bx + px * hw).toFixed(2)},${fy(by + py * hw)} ${(bx - px * hw).toFixed(2)},${fy(by - py * hw)}" fill="${rgb(c)}"/>`); },
    segments(pts, c, lw, dashed) { let d = ''; for (let i = 0; i < pts.length; i += 4) d += `M${pts[i].toFixed(2)} ${fy(pts[i + 1])}L${pts[i + 2].toFixed(2)} ${fy(pts[i + 3])}`; els.push(`<path d="${d}" fill="none" stroke="${rgb(c)}" stroke-width="${lw.toFixed(2)}" stroke-linecap="round"${dashed ? ' stroke-dasharray="1.8 1.0"' : ''}/>`); },
    text(x, y, str, sz, c, al, b) { const anc = al === 'center' ? 'middle' : (al === 'right' ? 'end' : 'start'); els.push(`<text x="${x.toFixed(2)}" y="${fy(y)}" font-family="Helvetica,Arial,sans-serif" font-size="${sz.toFixed(2)}" font-weight="${b ? '700' : '400'}" fill="${rgb(c)}" text-anchor="${anc}">${esc(str)}</text>`); },
    pushClip(x, y, w, h) { cid++; defs.push(`<clipPath id="c${cid}"><rect x="${x.toFixed(2)}" y="${fy(y + h)}" width="${w.toFixed(2)}" height="${h.toFixed(2)}"/></clipPath>`); els.push(`<g clip-path="url(#c${cid})">`); ic = true; },
    popClip() { if (ic) { els.push('</g>'); ic = false; } },
  };
  renderSheetToTarget(scene, hlrCache, state, s, state.activeIdx, state.sheets.length, target, true);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="${paper.w}mm" height="${paper.h}mm" viewBox="0 0 ${paper.w} ${paper.h}">\n<defs>${defs.join('')}</defs>\n${els.join('\n')}\n</svg>`;
}

export function buildActiveSheetMtoCsv(scene, state) {
  const s = state.sheets[state.activeIdx], st = getSheetStyle(state, s);
  const cols = (st.mtoColumns || []).filter(c => c in MTO_COL_SPECS);
  const useCols = cols.length ? cols : ['pt', 'qty', 'size', 'desc', 'mat', 'wt'];
  const rows = buildMtoRows(scene, s.includeIds, st, state.lineVisible);
  const esc = v => `"${sanitizeSpreadsheetCell(v).replace(/"/g, '""')}"`;
  const lines = [esc(`${st.mtoTitle} - ${s.title}`), useCols.map(c => esc(MTO_COL_SPECS[c].header)).join(',')];
  for (const r of rows) {
    if (r.kind === 'section') lines.push(esc(`--- ${r.title} (Subtotal: ${r.subWt}) ---`));
    else lines.push(useCols.map(c => esc(r[c])).join(','));
  }
  const total = mtoWeightTotal(rows);
  lines.push(`${esc('TOTAL WEIGHT (kg)')},${esc(total.open ? total.text : total.kg.toFixed(1))}`);
  return lines.join('\n') + '\n';
}

export function buildPlanJsonObject(scene, state) {
  return {
    schemaVersion: 'iso3d-plan-v7',
    modelTitle: scene.title,
    paper: { size: state.paperSize, orient: state.paperOrient },
    titleBlock: { title: state.tbTitle, dwgNo: state.tbDwgNo, rev: state.tbRev, spec: state.tbSpec, date: state.tbDate },
    globalDefaults: JSON.parse(JSON.stringify(state.globalDefaults)),
    sheets: state.sheets.map(s => JSON.parse(JSON.stringify(s))),
  };
}
