import {
  add,
  dot,
  projectDirTo2D,
  projectPointTo2D,
  resolveViewProjection,
  roundNum,
  scale,
  sub
} from './math.js';

export const SVG_GRAPHIC_ADAPTER_SCHEMA = 'SvgGraphicAdapter.v1';

export const SVG_COLOR_PALETTE = Object.freeze({
  pipe: '#38bdf8',
  bend: '#22d3ee',
  fitting: '#60a5fa',
  flange: '#cbd5e1',
  flange_face: '#94a3b8',
  gasket: '#475569',
  valve: '#f43f5e',
  bolt: '#e2e8f0',
  rigid: '#818cf8',
  rest: '#eab308',
  holddown: '#ec4899',
  guide: '#14b8a6',
  axial: '#f97316',
  spring: '#c084fc',
  warning: '#ef4444'
});

/**
 * Renders one or more SupportGraphicIR / ComponentGraphicIR objects into a self-contained SVG string.
 * Implements automatic foreshortening (bullseye / end-on symbols) and 2D screen-space lane resolution.
 */
export function renderGraphicIrToSvg(irOrList, options = {}) {
  const items = Array.isArray(irOrList) ? irOrList.filter(Boolean) : irOrList ? [irOrList] : [];
  const view = resolveViewProjection(options.view || 'iso_ne');
  const paddingPx = Number(options.paddingPx ?? 24) || 24;
  const strokeFloor = Number(options.minStrokePx ?? 2) || 2;
  const palette = { ...SVG_COLOR_PALETTE, ...(options.palette || {}) };
  const elements = [];
  const bounds = createBounds();

  for (const ir of items) {
    if (ir.kind === 'SUPPORT') {
      renderSupportItemSvg(ir, view, palette, strokeFloor, elements, bounds);
    } else if (ir.kind === 'COMPONENT') {
      renderComponentItemSvg(ir, view, palette, strokeFloor, options, elements, bounds);
    }
  }

  const box = finalizeViewBox(bounds, paddingPx, options.minSizeMm ?? 120);
  const width = options.width || 420;
  const height = options.height || 320;
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${box.minX} ${box.minY} ${box.width} ${box.height}" data-schema="${SVG_GRAPHIC_ADAPTER_SCHEMA}" data-view="${escapeXml(view.name)}">`,
    `  <g fill="none" stroke-linecap="round" stroke-linejoin="round">`,
    ...elements.map((line) => `    ${line}`),
    `  </g>`,
    `</svg>`
  ].join('\n');
}

function renderSupportItemSvg(ir, view, palette, strokeFloor, elements, bounds) {
  const color = palette[ir.colorRole] || palette.warning;
  const anchor2d = projectPointTo2D(ir.centerMm, view);
  const od = Math.max(Number(ir.odMm) || 100, 20);
  const title = `${ir.family || 'SUPPORT'}${ir.popupRequired ? ' (popupRequired)' : ''}`;
  elements.push(`<g data-kind="SUPPORT" data-family="${escapeXml(ir.family)}" data-popup-required="${String(Boolean(ir.popupRequired))}" data-resolution-state="${escapeXml(ir.resolutionState)}"><title>${escapeXml(title)}</title>`);

  for (const p of ir.primitives || []) {
    const pColor = palette[p.colorRole] || color;
    if (p.kind === 'arrow') {
      drawSupportArrowSvg(p, anchor2d, od, view, pColor, strokeFloor, elements, bounds);
    } else if (p.kind === 'coil') {
      drawSpringCoilSvg(p, view, pColor, strokeFloor, elements, bounds);
    } else if (p.kind === 'warning_badge') {
      drawWarningBadgeSvg(p, view, pColor, strokeFloor, elements, bounds);
    } else if (p.kind === 'axis_cue') {
      const a = projectPointTo2D(p.startMm, view);
      const b = projectPointTo2D(p.endMm, view);
      includePoint(bounds, a.x, a.y);
      includePoint(bounds, b.x, b.y);
      elements.push(`<line x1="${fmt(a.x)}" y1="${fmt(a.y)}" x2="${fmt(b.x)}" y2="${fmt(b.y)}" stroke="${pColor}" stroke-width="${fmt(Math.max(strokeFloor, od * 0.04))}" stroke-dasharray="${fmt(od * 0.12)} ${fmt(od * 0.08)}" data-role="${escapeXml(p.role)}"/>`);
    }
  }
  elements.push('</g>');
}

function drawSupportArrowSvg(arrow, anchor2d, od, view, color, strokeFloor, elements, bounds) {
  const dir2d = projectDirTo2D(arrow.dir, view);
  let tip2d = projectPointTo2D(arrow.tipMm, view);
  let base2d = projectPointTo2D(arrow.baseMm, view);

  // If an axial arrow's 3D radial lane collapses along camera forward, offset in 2D screen space.
  if (arrow.isAxialParallel && !dir2d.isForeshortened) {
    const perpX = -dir2d.dy;
    const perpY = dir2d.dx;
    const lateralProj = Math.abs((tip2d.x - anchor2d.x) * perpX + (tip2d.y - anchor2d.y) * perpY);
    if (lateralProj < od * 0.35) {
      const screenLane = od * (2 / 3);
      tip2d = { ...tip2d, x: tip2d.x + perpX * screenLane, y: tip2d.y + perpY * screenLane };
      base2d = { ...base2d, x: base2d.x + perpX * screenLane, y: base2d.y + perpY * screenLane };
    }
  }

  if (dir2d.isForeshortened) {
    const r = Math.max(arrow.headRadiusMm || od * 0.14, od * 0.18);
    includePoint(bounds, tip2d.x - r, tip2d.y - r);
    includePoint(bounds, tip2d.x + r, tip2d.y + r);
    const sw = Math.max(strokeFloor, r * 0.18);
    elements.push(`<g data-role="${escapeXml(arrow.role)}" data-foreshortened="true">`);
    elements.push(`<circle cx="${fmt(tip2d.x)}" cy="${fmt(tip2d.y)}" r="${fmt(r)}" stroke="${color}" stroke-width="${fmt(sw)}" fill="none"/>`);
    if (dir2d.depth >= 0) {
      elements.push(`<circle cx="${fmt(tip2d.x)}" cy="${fmt(tip2d.y)}" r="${fmt(r * 0.32)}" fill="${color}"/>`);
    } else {
      const d = r * 0.55;
      elements.push(`<path d="M ${fmt(tip2d.x - d)} ${fmt(tip2d.y - d)} L ${fmt(tip2d.x + d)} ${fmt(tip2d.y + d)} M ${fmt(tip2d.x - d)} ${fmt(tip2d.y + d)} L ${fmt(tip2d.x + d)} ${fmt(tip2d.y - d)}" stroke="${color}" stroke-width="${fmt(sw)}"/>`);
    }
    elements.push('</g>');
    return;
  }

  draw2DArrow(base2d, tip2d, color, Math.max(strokeFloor, arrow.stemRadiusMm * 2), Math.max(arrow.headLengthMm, od * 0.28), Math.max(arrow.headRadiusMm, od * 0.14), arrow.role, elements, bounds);
}

function drawSpringCoilSvg(coil, view, color, strokeFloor, elements, bounds) {
  const c2d = projectPointTo2D(coil.centerMm, view);
  const axisProj = projectDirTo2D(coil.axisDir, view);
  const crossProj = projectDirTo2D(coil.crossDir || [1, 0, 0], view);
  const axX = axisProj.isForeshortened ? 0 : axisProj.dx;
  const axY = axisProj.isForeshortened ? -1 : axisProj.dy;
  let crX = crossProj.isForeshortened ? 1 : crossProj.dx;
  let crY = crossProj.isForeshortened ? 0 : crossProj.dy;
  if (Math.abs(axX * crX + axY * crY) > 0.9) {
    crX = -axY;
    crY = axX;
  }
  const len = coil.lengthMm || 80;
  const rad = coil.coilRadiusMm || 24;
  const turns = Math.max(3, coil.coilCount || 5);
  const pts = [];
  for (let i = 0; i <= turns * 2; i += 1) {
    const t = i / (turns * 2) - 0.5;
    const amp = i === 0 || i === turns * 2 ? 0 : (i % 2 === 1 ? 1 : -1) * rad;
    const x = c2d.x + axX * len * t + crX * amp;
    const y = c2d.y + axY * len * t + crY * amp;
    pts.push(`${i === 0 ? 'M' : 'L'} ${fmt(x)} ${fmt(y)}`);
    includePoint(bounds, x, y);
  }
  const sw = Math.max(strokeFloor, coil.wireRadiusMm || 4);
  if (coil.bracketStartMm && coil.bracketEndMm) {
    const bs = projectPointTo2D(coil.bracketStartMm, view);
    const be = projectPointTo2D(coil.bracketEndMm, view);
    includePoint(bounds, bs.x, bs.y);
    includePoint(bounds, be.x, be.y);
    elements.push(`<line x1="${fmt(bs.x)}" y1="${fmt(bs.y)}" x2="${fmt(be.x)}" y2="${fmt(be.y)}" stroke="${color}" stroke-width="${fmt(sw)}" data-role="SPRING_BRACKET"/>`);
  }
  elements.push(`<path d="${pts.join(' ')}" stroke="${color}" stroke-width="${fmt(sw)}" fill="none" data-role="${escapeXml(coil.role)}"/>`);
}

function drawWarningBadgeSvg(badge, view, color, strokeFloor, elements, bounds) {
  const c = projectPointTo2D(badge.centerMm, view);
  const r = Math.max(badge.sizeMm || 40, 24) * 0.55;
  const p1 = `${fmt(c.x)},${fmt(c.y - r)}`;
  const p2 = `${fmt(c.x - r * 0.88)},${fmt(c.y + r * 0.72)}`;
  const p3 = `${fmt(c.x + r * 0.88)},${fmt(c.y + r * 0.72)}`;
  includePoint(bounds, c.x - r, c.y - r);
  includePoint(bounds, c.x + r, c.y + r);
  elements.push(`<polygon points="${p1} ${p2} ${p3}" fill="${color}" stroke="#111827" stroke-width="${fmt(strokeFloor)}" data-role="${escapeXml(badge.role)}"/>`);
  elements.push(`<text x="${fmt(c.x)}" y="${fmt(c.y + r * 0.48)}" text-anchor="middle" fill="#ffffff" stroke="none" font-family="sans-serif" font-weight="700" font-size="${fmt(r * 0.95)}">!</text>`);
}

function renderComponentItemSvg(ir, view, palette, strokeFloor, options, elements, bounds) {
  const cls = ir.componentClass;
  const color = palette[cls === 'VALVE' ? 'valve' : cls === 'FLANGE' ? 'flange' : cls === 'ELBOW' ? 'bend' : cls === 'PIPE' ? 'pipe' : 'fitting'];
  const p1 = projectPointTo2D(ir.ep1Mm, view);
  const p2 = projectPointTo2D(ir.ep2Mm, view);
  const dir2d = projectDirTo2D(ir.dir, view);
  const od = Math.max(Number(ir.odMm) || 100, 20);
  const r = od / 2;
  const sw = Math.max(strokeFloor, od * 0.055);
  elements.push(`<g data-kind="COMPONENT" data-class="${escapeXml(cls)}" data-subtype="${escapeXml(ir.subtype || '')}" data-id="${escapeXml(ir.id)}"><title>${escapeXml(`${cls}: ${ir.id}`)}</title>`);

  if (cls === 'ELBOW') {
    const arc = (ir.primitives || []).find((p) => p.kind === 'arc_elbow');
    const cp = projectPointTo2D(arc?.cpMm || ir.schematicHints?.cpMm || ir.ep1Mm, view);
    includePoint(bounds, p1.x, p1.y);
    includePoint(bounds, cp.x, cp.y);
    includePoint(bounds, p2.x, p2.y);
    elements.push(`<path d="M ${fmt(p1.x)} ${fmt(p1.y)} Q ${fmt(cp.x)} ${fmt(cp.y)} ${fmt(p2.x)} ${fmt(p2.y)}" stroke="${color}" stroke-width="${fmt(Math.max(sw, od * 0.12))}" fill="none" data-role="ELBOW_CURVE"/>`);
    elements.push('</g>');
    return;
  }

  // End-on foreshortening for vertical pipes/valves/flanges viewed down the bore
  if (dir2d.isForeshortened && (cls === 'VALVE' || cls === 'FLANGE')) {
    renderEndOnValveOrFlangeSvg(ir, p1, r, view, color, sw, elements, bounds);
    elements.push('</g>');
    return;
  }

  if (cls === 'FLANGE') {
    renderFlangeSchematicSvg(ir, p1, p2, dir2d, r, color, sw, elements, bounds);
  } else if (cls === 'VALVE') {
    renderValveSchematicSvg(ir, view, p1, p2, dir2d, r, color, palette.flange, sw, elements, bounds);
  } else if (cls === 'REDUCER') {
    renderReducerSchematicSvg(ir, p1, p2, dir2d, r, color, sw, elements, bounds);
  } else if (cls === 'TEE' || cls === 'OLET') {
    renderTeeOrOletSvg(ir, view, p1, p2, r, color, sw, elements, bounds);
  } else {
    includePoint(bounds, p1.x, p1.y);
    includePoint(bounds, p2.x, p2.y);
    elements.push(`<line x1="${fmt(p1.x)}" y1="${fmt(p1.y)}" x2="${fmt(p2.x)}" y2="${fmt(p2.y)}" stroke="${color}" stroke-width="${fmt(Math.max(sw, r * 0.3))}" data-role="${escapeXml(cls)}"/>`);
  }

  elements.push('</g>');
}

function renderEndOnValveOrFlangeSvg(ir, center2d, pipeR, view, color, sw, elements, bounds) {
  const outerR = Math.max(ir.schematicHints?.flangeRadiusMm || pipeR * 1.65, pipeR * 1.35);
  includePoint(bounds, center2d.x - outerR, center2d.y - outerR);
  includePoint(bounds, center2d.x + outerR, center2d.y + outerR);
  elements.push(`<circle cx="${fmt(center2d.x)}" cy="${fmt(center2d.y)}" r="${fmt(outerR)}" stroke="${color}" stroke-width="${fmt(sw)}" fill="none" data-end-on="true"/>`);
  elements.push(`<circle cx="${fmt(center2d.x)}" cy="${fmt(center2d.y)}" r="${fmt(pipeR * 0.72)}" stroke="${color}" stroke-width="${fmt(sw * 0.75)}" fill="none"/>`);
  if (ir.componentClass === 'VALVE') {
    const op = projectDirTo2D(ir.operatorDir || [1, 0, 0], view);
    const ox = op.isForeshortened ? 0 : op.dx;
    const oy = op.isForeshortened ? -1 : op.dy;
    const stemEndX = center2d.x + ox * outerR * 1.65;
    const stemEndY = center2d.y + oy * outerR * 1.65;
    includePoint(bounds, stemEndX, stemEndY);
    elements.push(`<line x1="${fmt(center2d.x)}" y1="${fmt(center2d.y)}" x2="${fmt(stemEndX)}" y2="${fmt(stemEndY)}" stroke="${color}" stroke-width="${fmt(sw)}"/>`);
    elements.push(`<circle cx="${fmt(stemEndX)}" cy="${fmt(stemEndY)}" r="${fmt(pipeR * 0.35)}" stroke="${color}" stroke-width="${fmt(sw)}" fill="none"/>`);
  }
}

function renderFlangeSchematicSvg(ir, p1, p2, dir2d, r, color, sw, elements, bounds) {
  const halfBar = Math.max(ir.schematicHints?.flangeRadiusMm || r * 1.65, r * 1.3);
  const nx = -dir2d.dy;
  const ny = dir2d.dx;
  const sub = ir.subtype;
  includePoint(bounds, p1.x, p1.y);
  includePoint(bounds, p2.x, p2.y);

  const drawBar = (pt, role) => {
    const x1 = pt.x - nx * halfBar;
    const y1 = pt.y - ny * halfBar;
    const x2 = pt.x + nx * halfBar;
    const y2 = pt.y + ny * halfBar;
    includePoint(bounds, x1, y1);
    includePoint(bounds, x2, y2);
    elements.push(`<line x1="${fmt(x1)}" y1="${fmt(y1)}" x2="${fmt(x2)}" y2="${fmt(y2)}" stroke="${color}" stroke-width="${fmt(sw * 1.35)}" data-role="${role}"/>`);
  };

  if (sub === 'FLANGE_PAIR') {
    const midX = (p1.x + p2.x) / 2;
    const midY = (p1.y + p2.y) / 2;
    const gap = Math.max(sw * 1.8, r * 0.24);
    elements.push(`<line x1="${fmt(p1.x)}" y1="${fmt(p1.y)}" x2="${fmt(p2.x)}" y2="${fmt(p2.y)}" stroke="${color}" stroke-width="${fmt(sw)}"/>`);
    drawBar({ x: midX - dir2d.dx * gap, y: midY - dir2d.dy * gap }, 'FLANGE_BAR_A');
    drawBar({ x: midX + dir2d.dx * gap, y: midY + dir2d.dy * gap }, 'FLANGE_BAR_B');
    return;
  }

  if (sub === 'FLANGE_BLIND') {
    elements.push(`<line x1="${fmt(p1.x)}" y1="${fmt(p1.y)}" x2="${fmt(p2.x)}" y2="${fmt(p2.y)}" stroke="${color}" stroke-width="${fmt(sw)}"/>`);
    drawBar(p2, 'FLANGE_BLIND_BAR');
    return;
  }

  elements.push(`<line x1="${fmt(p1.x)}" y1="${fmt(p1.y)}" x2="${fmt(p2.x)}" y2="${fmt(p2.y)}" stroke="${color}" stroke-width="${fmt(sw)}"/>`);
  const matingPt = ir.schematicHints?.matingFace === 'EP1' ? p1 : p2;
  drawBar(matingPt, 'FLANGE_FACE_BAR');
}

function renderValveSchematicSvg(ir, view, p1, p2, dir2d, r, color, flangeColor, sw, elements, bounds) {
  const hints = ir.schematicHints || {};
  const halfBody = Math.max(r * 1.35, 18);
  const nx = -dir2d.dy;
  const ny = dir2d.dx;
  const cpFrac = clampFrac(hints.cpFraction ?? 0.5);
  const midX = p1.x + (p2.x - p1.x) * cpFrac;
  const midY = p1.y + (p2.y - p1.y) * cpFrac;
  const bodySpan = Math.max(Math.hypot(p2.x - p1.x, p2.y - p1.y) * 0.65, halfBody * 1.5);
  const b1 = { x: midX - dir2d.dx * (bodySpan / 2), y: midY - dir2d.dy * (bodySpan / 2) };
  const b2 = { x: midX + dir2d.dx * (bodySpan / 2), y: midY + dir2d.dy * (bodySpan / 2) };

  includePoint(bounds, p1.x, p1.y);
  includePoint(bounds, p2.x, p2.y);

  if (ir.endPrep === 'FLANGED') {
    for (const pt of [p1, p2]) {
      const fx1 = pt.x - nx * halfBody * 1.05;
      const fy1 = pt.y - ny * halfBody * 1.05;
      const fx2 = pt.x + nx * halfBody * 1.05;
      const fy2 = pt.y + ny * halfBody * 1.05;
      includePoint(bounds, fx1, fy1);
      includePoint(bounds, fx2, fy2);
      elements.push(`<line x1="${fmt(fx1)}" y1="${fmt(fy1)}" x2="${fmt(fx2)}" y2="${fmt(fy2)}" stroke="${flangeColor}" stroke-width="${fmt(sw * 1.2)}" data-role="VALVE_END_FLANGE"/>`);
    }
  }

  elements.push(`<line x1="${fmt(p1.x)}" y1="${fmt(p1.y)}" x2="${fmt(p2.x)}" y2="${fmt(p2.y)}" stroke="${color}" stroke-width="${fmt(sw)}"/>`);

  if (hints.valveSubtype === 'VALVE_CHECK') {
    const flow = projectDirTo2D(hints.flowDir || ir.dir, view);
    const fx = flow.isForeshortened ? dir2d.dx : flow.dx;
    const fy = flow.isForeshortened ? dir2d.dy : flow.dy;
    const tip = { x: midX + fx * (bodySpan * 0.45), y: midY + fy * (bodySpan * 0.45) };
    const tail = { x: midX - fx * (bodySpan * 0.45), y: midY - fy * (bodySpan * 0.45) };
    const w1 = `${fmt(tail.x + nx * halfBody)},${fmt(tail.y + ny * halfBody)}`;
    const w2 = `${fmt(tail.x - nx * halfBody)},${fmt(tail.y - ny * halfBody)}`;
    const stop1 = { x: tip.x + nx * halfBody, y: tip.y + ny * halfBody };
    const stop2 = { x: tip.x - nx * halfBody, y: tip.y - ny * halfBody };
    includePoint(bounds, stop1.x, stop1.y);
    includePoint(bounds, stop2.x, stop2.y);
    elements.push(`<polygon points="${w1} ${w2} ${fmt(tip.x)},${fmt(tip.y)}" fill="${color}" stroke="${color}" stroke-width="${fmt(sw)}" data-role="VALVE_CHECK_SYMBOL"/>`);
    elements.push(`<line x1="${fmt(stop1.x)}" y1="${fmt(stop1.y)}" x2="${fmt(stop2.x)}" y2="${fmt(stop2.y)}" stroke="${color}" stroke-width="${fmt(sw * 1.2)}"/>`);
    return;
  }

  if (hints.valveSubtype === 'VALVE_BUTTERFLY') {
    const top = { x: midX + nx * halfBody, y: midY + ny * halfBody };
    const bot = { x: midX - nx * halfBody, y: midY - ny * halfBody };
    includePoint(bounds, top.x, top.y);
    includePoint(bounds, bot.x, bot.y);
    elements.push(`<line x1="${fmt(top.x)}" y1="${fmt(top.y)}" x2="${fmt(bot.x)}" y2="${fmt(bot.y)}" stroke="${color}" stroke-width="${fmt(sw * 1.3)}" data-role="BUTTERFLY_DISC"/>`);
    elements.push(`<circle cx="${fmt(midX)}" cy="${fmt(midY)}" r="${fmt(halfBody * 0.42)}" fill="${color}"/>`);
  } else {
    // Canonical bowtie glyph: two opposing triangles meeting at center
    const l1 = `${fmt(b1.x + nx * halfBody)},${fmt(b1.y + ny * halfBody)}`;
    const l2 = `${fmt(b1.x - nx * halfBody)},${fmt(b1.y - ny * halfBody)}`;
    const r1 = `${fmt(b2.x + nx * halfBody)},${fmt(b2.y + ny * halfBody)}`;
    const r2 = `${fmt(b2.x - nx * halfBody)},${fmt(b2.y - ny * halfBody)}`;
    includePoint(bounds, b1.x + nx * halfBody, b1.y + ny * halfBody);
    includePoint(bounds, b2.x - nx * halfBody, b2.y - ny * halfBody);
    elements.push(`<polygon points="${l1} ${l2} ${fmt(midX)},${fmt(midY)}" stroke="${color}" stroke-width="${fmt(sw)}" fill="${color}" fill-opacity="0.22" data-role="BOWTIE_A"/>`);
    elements.push(`<polygon points="${r1} ${r2} ${fmt(midX)},${fmt(midY)}" stroke="${color}" stroke-width="${fmt(sw)}" fill="${color}" fill-opacity="0.22" data-role="BOWTIE_B"/>`);
    if (hints.valveSubtype === 'VALVE_GLOBE') {
      elements.push(`<circle cx="${fmt(midX)}" cy="${fmt(midY)}" r="${fmt(halfBody * 0.4)}" fill="${color}"/>`);
    } else if (hints.valveSubtype === 'VALVE_BALL' || hints.valveSubtype === 'VALVE_PLUG') {
      elements.push(`<circle cx="${fmt(midX)}" cy="${fmt(midY)}" r="${fmt(halfBody * 0.42)}" fill="#0f172a" stroke="${color}" stroke-width="${fmt(sw)}"/>`);
    }
  }

  // Stem & Operator in projected operatorDir (or screen normal fallback)
  const op2d = projectDirTo2D(hints.operatorDir || ir.operatorDir || [0, 1, 0], view);
  const sx = op2d.isForeshortened ? nx : op2d.dx;
  const sy = op2d.isForeshortened ? ny : op2d.dy;
  const stemLen = halfBody * 1.45;
  const tipX = midX + sx * stemLen;
  const tipY = midY + sy * stemLen;
  includePoint(bounds, tipX, tipY);
  elements.push(`<line x1="${fmt(midX)}" y1="${fmt(midY)}" x2="${fmt(tipX)}" y2="${fmt(tipY)}" stroke="${color}" stroke-width="${fmt(sw)}" data-role="VALVE_STEM_SVG"/>`);

  const opPerpX = -sy;
  const opPerpY = sx;
  if (hints.operatorStyle === 'actuator') {
    const actR = halfBody * 0.85;
    elements.push(`<path d="M ${fmt(tipX - opPerpX * actR)} ${fmt(tipY - opPerpY * actR)} A ${fmt(actR)} ${fmt(actR)} 0 0 1 ${fmt(tipX + opPerpX * actR)} ${fmt(tipY + opPerpY * actR)} Z" stroke="${color}" stroke-width="${fmt(sw)}" fill="${color}" fill-opacity="0.3"/>`);
  } else if (hints.operatorStyle === 'lever') {
    const lx = tipX + dir2d.dx * halfBody * 1.1;
    const ly = tipY + dir2d.dy * halfBody * 1.1;
    includePoint(bounds, lx, ly);
    elements.push(`<line x1="${fmt(tipX)}" y1="${fmt(tipY)}" x2="${fmt(lx)}" y2="${fmt(ly)}" stroke="${color}" stroke-width="${fmt(sw * 1.2)}"/>`);
  } else {
    const hw = halfBody * 0.9;
    elements.push(`<line x1="${fmt(tipX - opPerpX * hw)}" y1="${fmt(tipY - opPerpY * hw)}" x2="${fmt(tipX + opPerpX * hw)}" y2="${fmt(tipY + opPerpY * hw)}" stroke="${color}" stroke-width="${fmt(sw * 1.2)}"/>`);
  }
}

function renderReducerSchematicSvg(ir, p1, p2, dir2d, fallbackR, color, sw, elements, bounds) {
  const hints = ir.schematicHints || {};
  const r1 = Math.max(hints.radiusStartMm || fallbackR, 6);
  const r2 = Math.max(hints.radiusEndMm || fallbackR * 0.7, 6);
  const nx = -dir2d.dy;
  const ny = dir2d.dx;
  const pts = [
    [p1.x + nx * r1, p1.y + ny * r1],
    [p2.x + nx * r2, p2.y + ny * r2],
    [p2.x - nx * r2, p2.y - ny * r2],
    [p1.x - nx * r1, p1.y - ny * r1]
  ];
  pts.forEach(([x, y]) => includePoint(bounds, x, y));
  elements.push(`<polygon points="${pts.map(([x, y]) => `${fmt(x)},${fmt(y)}`).join(' ')}" stroke="${color}" stroke-width="${fmt(sw)}" fill="${color}" fill-opacity="0.16" data-role="REDUCER_TRAPEZOID"/>`);
}

function renderTeeOrOletSvg(ir, view, p1, p2, r, color, sw, elements, bounds) {
  const hints = ir.schematicHints || {};
  includePoint(bounds, p1.x, p1.y);
  includePoint(bounds, p2.x, p2.y);
  elements.push(`<line x1="${fmt(p1.x)}" y1="${fmt(p1.y)}" x2="${fmt(p2.x)}" y2="${fmt(p2.y)}" stroke="${color}" stroke-width="${fmt(Math.max(sw, r * 0.35))}" data-role="${escapeXml(ir.componentClass)}_RUN"/>`);
  if (hints.cpMm && hints.bpMm) {
    const cp = projectPointTo2D(hints.cpMm, view);
    const bp = projectPointTo2D(hints.bpMm, view);
    includePoint(bounds, cp.x, cp.y);
    includePoint(bounds, bp.x, bp.y);
    elements.push(`<line x1="${fmt(cp.x)}" y1="${fmt(cp.y)}" x2="${fmt(bp.x)}" y2="${fmt(bp.y)}" stroke="${color}" stroke-width="${fmt(Math.max(sw, (hints.branchRadiusMm || r) * 0.35))}" data-role="TEE_BRANCH"/>`);
    elements.push(`<circle cx="${fmt(cp.x)}" cy="${fmt(cp.y)}" r="${fmt(Math.max(sw * 1.4, r * 0.3))}" fill="${color}"/>`);
  }
}

function draw2DArrow(base, tip, color, stemW, headLen, headRadius, role, elements, bounds) {
  const dx = tip.x - base.x;
  const dy = tip.y - base.y;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  const actualHeadLen = Math.min(headLen, len * 0.45);
  const shaftEndX = tip.x - ux * actualHeadLen;
  const shaftEndY = tip.y - uy * actualHeadLen;
  const px = -uy * headRadius;
  const py = ux * headRadius;
  includePoint(bounds, base.x, base.y);
  includePoint(bounds, tip.x, tip.y);
  includePoint(bounds, shaftEndX + px, shaftEndY + py);
  includePoint(bounds, shaftEndX - px, shaftEndY - py);
  elements.push(`<g data-role="${escapeXml(role)}">`);
  elements.push(`<line x1="${fmt(base.x)}" y1="${fmt(base.y)}" x2="${fmt(shaftEndX)}" y2="${fmt(shaftEndY)}" stroke="${color}" stroke-width="${fmt(stemW)}"/>`);
  elements.push(`<polygon points="${fmt(tip.x)},${fmt(tip.y)} ${fmt(shaftEndX + px)},${fmt(shaftEndY + py)} ${fmt(shaftEndX - px)},${fmt(shaftEndY - py)}" fill="${color}"/>`);
  elements.push('</g>');
}

function createBounds() {
  return { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
}

function includePoint(bounds, x, y) {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return;
  if (x < bounds.minX) bounds.minX = x;
  if (y < bounds.minY) bounds.minY = y;
  if (x > bounds.maxX) bounds.maxX = x;
  if (y > bounds.maxY) bounds.maxY = y;
}

function finalizeViewBox(bounds, padding, minSize) {
  if (!Number.isFinite(bounds.minX)) {
    return { minX: -minSize / 2, minY: -minSize / 2, width: minSize, height: minSize };
  }
  const w = Math.max(bounds.maxX - bounds.minX, minSize * 0.5);
  const h = Math.max(bounds.maxY - bounds.minY, minSize * 0.5);
  const pad = Math.max(padding, Math.max(w, h) * 0.14);
  return {
    minX: fmt(bounds.minX - pad),
    minY: fmt(bounds.minY - pad),
    width: fmt(w + pad * 2),
    height: fmt(h + pad * 2)
  };
}

function clampFrac(v) {
  return Math.min(0.85, Math.max(0.15, Number(v) || 0.5));
}

function fmt(v) {
  return String(roundNum(v, 2));
}

function escapeXml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}
