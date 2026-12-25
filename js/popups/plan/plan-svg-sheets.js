// Data-driven Bent Section SVG, Plan Level x Zone SVG, and 3-Sheet A3 CAD renderers
// with HTML escaping, multi-bay / uploaded UXML projection, and template bolt-grid rendering.
import { DEFAULT_TEMPLATES } from './uxml-universal-parser.js';
import { escHtml } from '../shared/popup-dialog-host.js';

export function getOptText(state, hId) {
  const d = state.decisions[hId];
  return (d.options.find(o => o.v === d.value) || d.options[0]).txt;
}

export function getDetailCards(state, meta, mto, loadedDoc = null) {
  const { p } = meta, fixity = state.decisions.H6.value;
  const isMoment = fixity === 'MOMENT_FRAME_X_AND_Y', isIntentOnly = fixity === 'INTENT_ONLY_FABRICATOR';
  const tpls = loadedDoc?.ConnectionTemplates || DEFAULT_TEMPLATES;
  const makeCard = (tplId, title, fallbackW, fallbackH, defaultRows, defaultCols, weldNote, specLine) => {
    const t = tpls[tplId] || DEFAULT_TEMPLATES[tplId] || {};
    const pt = t.parts?.find(x => x.shape !== 'GROUT_PAD' && x.shape !== 'CLIP_BRACKET') || {};
    const bg = t.boltGroups?.[0] || {};
    const rows = isIntentOnly ? 0 : Number(bg.rows || defaultRows), cols = isIntentOnly ? 0 : Number(bg.cols || defaultCols);
    const thkMm = Number(pt.thicknessMm || 10);
    const dims = [Number(pt.lengthXjMm), Number(pt.widthYjMm), Number(pt.heightZjMm)].filter(v => Number.isFinite(v) && v > 0);
    const tIdx = dims.findIndex(v => Math.abs(v - thkMm) < 1e-3);
    if (tIdx >= 0) dims.splice(tIdx, 1);
    const wMm = dims[0] || fallbackW, hMm = dims[1] || fallbackH;
    return {
      tplId, title, sub: t.templateId || tplId, wMm, hMm, thkMm, rows, cols,
      spec: `${Math.round(wMm)}x${Math.round(hMm)}x${Math.round(thkMm)} (${p.grade})`,
      boltsLabel: isIntentOnly ? '0 bolts (By Fabricator)' : `${rows * cols}-${specLine}`,
      weld: isIntentOnly ? 'Connections by fabricator (H6)' : weldNote,
    };
  };
  return [
    makeCard(isMoment ? 'TPL-BP-STIFF-8M24' : 'TPL-BP-4M20-PINNED', `${isMoment ? 'D1M MOMENT BASE' : 'D1 BASE PLATE'} (${isIntentOnly ? 0 : mto.d1Qty}x)`, 350, 350, 2, 2, isMoment ? '8mm full penetration / fillet' : 'All-around 6mm fillet', p.abSpec),
    makeCard(isMoment ? 'TPL-MOMENT-ENDPLATE-6M20' : 'TPL-FIN-MAJOR-3M20', `${isMoment ? 'D2M FLANGE MOMENT' : 'D2A FLANGE FIN'} (${isIntentOnly ? 0 : mto.d2aQty}x)`, 100, 180, isMoment ? 3 : 3, isMoment ? 2 : 1, isMoment ? '8mm flush end plate' : '6mm both sides', p.wbSpec),
    makeCard(isMoment ? 'TPL-MOMENT-ENDPLATE-6M20' : 'TPL-EXTFIN-MINOR-3M20', `${isMoment ? 'D2M WEB MOMENT' : 'D2B WEB EXT FIN'} (${isIntentOnly ? 0 : mto.d2bQty}x)`, 195, 180, isMoment ? 3 : 3, isMoment ? 2 : 1, isMoment ? '8mm stiffened web' : 'Clears column flange tips', p.wbSpec),
    makeCard('TPL-COPED-FIN-3M20', `D3 COPED FIN (${isIntentOnly ? 0 : mto.d3Qty}x)`, 100, 170, 3, 1, '85x25 R15 flange cope', p.wbSpec),
  ];
}

export function renderBentSvg(state, meta, loadedDoc = null) {
  const { p, s, yLabels } = meta;
  const webX = state.decisions.H5.value === 'WEB_PARALLEL_TO_X_GRID_AB';
  const topRes = state.decisions.H1.value, fixity = state.decisions.H6.value, trayOpt = state.decisions.H2.value, datum = state.decisions.H4.value;
  const isMoment = fixity === 'MOMENT_FRAME_X_AND_Y';
  const arch = s.archetypes.find(a => a.id === state.activeArchetype) || s.archetypes[0];
  const tiers = arch.tiers?.length ? arch.tiers : [4500];
  const colTopY = topRes === 'EXTEND_COLUMNS_TO_4626' ? 96 : 108;
  const bmTopY = topRes === 'SHIFT_BEAMS_TO_4500_TOS' ? 108 : 96;
  const trayBotY = trayOpt === 'UNISTRUT_41MM_RAISE_TRAY' ? bmTopY - 20 : bmTopY - 9;

  const colDraw = (cx, yBot = 335, yTop = colTopY) => webX
    ? `<rect x="${cx - 12}" y="${yTop}" width="24" height="${yBot - yTop}" fill="#eef4fa" stroke="#0f2238" stroke-width="1.6"/>
       <line x1="${cx - 2.5}" y1="${yTop}" x2="${cx - 2.5}" y2="${yBot}" stroke="#64748b" stroke-width="0.9" stroke-dasharray="4,2"/>
       <line x1="${cx + 2.5}" y1="${yTop}" x2="${cx + 2.5}" y2="${yBot}" stroke="#64748b" stroke-width="0.9" stroke-dasharray="4,2"/>`
    : `<rect x="${cx - 12}" y="${yTop}" width="24" height="${yBot - yTop}" fill="#eef4fa" stroke="#0f2238" stroke-width="1.6"/>
       <line x1="${cx - 8}" y1="${yTop}" x2="${cx - 8}" y2="${yBot}" stroke="#0f2238" stroke-width="0.9"/>
       <line x1="${cx + 8}" y1="${yTop}" x2="${cx + 8}" y2="${yBot}" stroke="#0f2238" stroke-width="0.9"/>`;

  // Data-driven cross-section when uploaded UXML / 2.5D model is active
  if (state.sample === 'uploaded' && loadedDoc && (loadedDoc.columns?.length || loadedDoc.beams?.length || loadedDoc.pipes?.length)) {
    const anchors = loadedDoc.Anchors || {};
    const allPts = [...loadedDoc.columns, ...loadedDoc.beams, ...loadedDoc.trays, ...loadedDoc.pipes]
      .flatMap(c => (c.anchorIds || []).map(id => anchors[id]?.point).filter(Boolean));
    const ys = allPts.map(q => q.y), zs = allPts.map(q => q.z);
    const yMin = ys.length ? Math.min(...ys) : 0, yMax = Math.max(yMin + 1000, ys.length ? Math.max(...ys) : 4000);
    const zMin = zs.length ? Math.min(0, ...zs) : 0, zMax = Math.max(zMin + 1000, zs.length ? Math.max(...zs) : 4500);
    const py = y => 170 + ((y - yMin) / (yMax - yMin)) * 440;
    const pz = z => 335 - ((z - zMin) / (zMax - zMin)) * 235;
    let body = '';
    (loadedDoc.GridSystem?.yGrids || []).forEach((yg, i) => {
      const gx = py(yg.coordMm);
      body += `<line x1="${gx}" y1="54" x2="${gx}" y2="355" stroke="#94a3b8" stroke-dasharray="6,3"/><circle cx="${gx}" cy="44" r="10" fill="#fff" stroke="#0f2238"/><text x="${gx}" y="48" font-size="9.5" font-weight="700" text-anchor="middle">${escHtml(yLabels[i] || yg.label)}</text>`;
    });
    const drawnColX = new Set();
    for (const col of loadedDoc.columns) {
      const a = anchors[col.anchorIds?.[0]]?.point, b = anchors[col.anchorIds?.[1]]?.point;
      if (!a || !b) continue;
      const gx = Math.round(py(a.y));
      if (drawnColX.has(gx)) continue; drawnColX.add(gx);
      const yT = Math.min(pz(a.z), pz(b.z)) - (topRes === 'EXTEND_COLUMNS_TO_4626' ? 10 : 0);
      const yB = Math.max(pz(a.z), pz(b.z));
      body += `<g class="hotspot" data-hold="H5">${colDraw(gx, yB, yT)}<rect x="${gx - 15}" y="${yB - 4}" width="30" height="5" fill="#dcebf7" stroke="#1e3a5f"/></g>`;
    }
    for (const bm of loadedDoc.beams) {
      const a = anchors[bm.anchorIds?.[0]]?.point, b = anchors[bm.anchorIds?.[1]]?.point;
      if (!a || !b) continue;
      const x1 = py(a.y), x2 = py(b.y), z1 = pz(a.z) + (topRes === 'SHIFT_BEAMS_TO_4500_TOS' ? 8 : 0), z2 = pz(b.z);
      if (Math.abs(x2 - x1) < 6) continue;
      body += `<rect x="${Math.min(x1, x2) + 8}" y="${(z1 + z2) / 2 - 8}" width="${Math.abs(x2 - x1) - 16}" height="16" fill="#eef4fa" stroke="#0f2238" stroke-width="1.3"/>`;
    }
    for (const tr of loadedDoc.trays) {
      const a = anchors[tr.anchorIds?.[0]]?.point, b = anchors[tr.anchorIds?.[1]]?.point;
      if (!a || !b) continue;
      const tz = pz(a.z) - (trayOpt === 'UNISTRUT_41MM_RAISE_TRAY' ? 10 : 0);
      const tx = (py(a.y) + py(b.y)) / 2;
      body += `<g class="hotspot" data-hold="H2"><rect x="${tx - 24}" y="${tz - 10}" width="48" height="10" fill="none" stroke="#8c5215" stroke-width="1.6" stroke-dasharray="4,2"/></g>`;
    }
    for (const pp of loadedDoc.pipes) {
      const a = anchors[pp.anchorIds?.[0]]?.point, b = anchors[pp.anchorIds?.[1]]?.point;
      if (!a || !b) continue;
      body += `<line x1="${py(a.y)}" y1="${pz(a.z)}" x2="${py(b.y)}" y2="${pz(b.z)}" stroke="#0284c7" stroke-width="2.4"/>`;
    }
    return `<svg viewBox="0 0 780 390" xmlns="http://www.w3.org/2000/svg">
      <text x="14" y="22" fill="#0f2238" font-size="12" font-weight="700">MODEL CROSS-SECTION: ${escHtml(loadedDoc.sourceFilename)} (${escHtml(loadedDoc.detectedMajor)})</text>
      <text x="14" y="36" fill="#64748b" font-size="10">Col: ${escHtml(p.colSec)} | Beam: ${escHtml(p.beamSec)} | ${escHtml(p.code)} (${escHtml(p.grade)}) · Click highlights to configure holds</text>
      ${body}
      <g class="hotspot" data-hold="H4"><line x1="90" y1="340" x2="690" y2="340" stroke="#0f2238" stroke-width="1.4"/><text x="390" y="362" fill="${state.decisions.H4.confirmed ? '#15803d' : '#c2590a'}" font-size="9.5" font-weight="700" text-anchor="middle">H4 DATUM: ${escHtml(datum)} | Origin E:${meta.originE} N:${meta.originN}</text></g>
    </svg>`;
  }

  const midTiers = tiers.filter(z => z < s.colH - 100);
  const midBeamsSvg = midTiers.map(z => {
    const zy = 335 - ((335 - 108) * z) / Math.max(1000, s.colH);
    return `<rect x="200" y="${zy - 10}" width="380" height="20" fill="#eef4fa" stroke="#0f2238" stroke-width="1.3"/>
      <text x="390" y="${zy + 3}" fill="#1e3a5f" font-size="9.5" font-weight="600" text-anchor="middle">MID TIER (${escHtml(p.beamSec)}) @ EL +${Math.round(z)}</text>
      <text x="615" y="${zy + 4}" fill="#64748b" font-size="9.5">EL +${Math.round(z)} CL</text>`;
  }).join('');

  const topConnTag = fixity === 'PINNED_PROVISIONAL_HOLD' ? `Pinned ${webX ? 'D2B Web' : 'D2A Flange'}` : isMoment ? 'Moment Haunch' : 'Intent Only';
  return `<svg viewBox="0 0 780 390" xmlns="http://www.w3.org/2000/svg">
    <text x="14" y="22" fill="#0f2238" font-size="12" font-weight="700">TYPICAL CROSS-SECTION: ${escHtml(arch.label.toUpperCase())} — GRIDS ${escHtml(yLabels[0] || 'A')} &harr; ${escHtml(yLabels[1] || 'B')}</text>
    <text x="14" y="36" fill="#64748b" font-size="10">Col: ${escHtml(p.colSec)} | Beam: ${escHtml(p.beamSec)} | ${escHtml(p.code)} (${escHtml(p.grade)}) | Click hotspots to cycle holds</text>
    <line x1="188" y1="54" x2="188" y2="360" stroke="#94a3b8" stroke-dasharray="6,3"/>
    <line x1="592" y1="54" x2="592" y2="360" stroke="#94a3b8" stroke-dasharray="6,3"/>
    <circle cx="188" cy="44" r="10" fill="#fff" stroke="#0f2238"/><text x="188" y="48" font-size="10" font-weight="700" text-anchor="middle">${escHtml(yLabels[0] || 'A')}</text>
    <circle cx="592" cy="44" r="10" fill="#fff" stroke="#0f2238"/><text x="592" y="48" font-size="10" font-weight="700" text-anchor="middle">${escHtml(yLabels[1] || 'B')}</text>
    <g class="hotspot" data-hold="H5">${colDraw(188)}${colDraw(592)}
      <text x="172" y="255" fill="#1e3a5f" font-size="9" font-weight="700" text-anchor="end">C1 ${webX ? 'Flange' : '4-Line Web'}</text>
      <text x="608" y="255" fill="#1e3a5f" font-size="9" font-weight="700">C2 [H5 Axis]</text>
    </g>
    ${midBeamsSvg}
    <rect x="200" y="${bmTopY}" width="380" height="22" fill="#eef4fa" stroke="#0f2238" stroke-width="1.5"/>
    <text x="390" y="${bmTopY + 14}" fill="#0f2238" font-size="10" font-weight="700" text-anchor="middle">UPPER BEAM ${escHtml(p.beamSec)} (${s.width} mm WP)</text>
    <g class="hotspot" data-hold="H1">
      <rect x="170" y="90" width="44" height="24" rx="4" fill="${state.decisions.H1.confirmed ? 'rgba(21,128,61,0.12)' : 'rgba(194,89,10,0.12)'}" stroke="${state.decisions.H1.confirmed ? '#15803d' : '#c2590a'}" stroke-width="1.4"/>
      <text x="130" y="84" fill="${state.decisions.H1.confirmed ? '#15803d' : '#c2590a'}" font-size="9" font-weight="700">H1: ${topRes === 'EXTEND_COLUMNS_TO_4626' ? 'Col Flush TOS' : topRes === 'SHIFT_BEAMS_TO_4500_TOS' ? 'Beams @ TOS' : 'Overhang Hold'}</text>
    </g>
    <g class="hotspot" data-hold="H6">
      <rect x="562" y="90" width="44" height="26" rx="4" fill="transparent" stroke="${state.decisions.H6.confirmed ? '#15803d' : '#1e3a5f'}" stroke-dasharray="3,2"/>
      ${isMoment ? '<polygon points="574,108 584,96 584,116" fill="#0f2238"/>' : '<circle cx="578" cy="108" r="4" fill="#fff" stroke="#0f2238" stroke-width="1.4"/>'}
      <text x="615" y="102" fill="#0f2238" font-size="9.5" font-weight="700">H6: ${escHtml(topConnTag)}</text>
    </g>
    <g class="hotspot" data-hold="H2">
      <rect x="275" y="${trayBotY - 12}" width="92" height="12" fill="none" stroke="#8c5215" stroke-width="1.8" stroke-dasharray="5,3"/>
      <text x="321" y="${trayBotY - 17}" fill="#8c5215" font-size="9" font-weight="700" text-anchor="middle">H2: TRAY (${trayOpt === 'UNISTRUT_41MM_RAISE_TRAY' ? '+41mm Unistrut' : '14.3mm Gap'})</text>
    </g>
    <g class="hotspot" data-hold="H4">
      <line x1="120" y1="340" x2="660" y2="340" stroke="#0f2238" stroke-width="1.4"/>
      <rect x="172" y="335" width="32" height="5" fill="#dcebf7" stroke="#1e3a5f"/>
      <rect x="576" y="335" width="32" height="5" fill="#dcebf7" stroke="#1e3a5f"/>
      <text x="390" y="362" fill="${state.decisions.H4.confirmed ? '#15803d' : '#c2590a'}" font-size="9.5" font-weight="700" text-anchor="middle">H4 DATUM: ${escHtml(datum)} | Origin E:${meta.originE} N:${meta.originN}</text>
    </g>
  </svg>`;
}

export function renderPlanSvg(state, meta, loadedDoc = null) {
  const { p, s, xLabels, yLabels } = meta;
  const webX = state.decisions.H5.value === 'WEB_PARALLEL_TO_X_GRID_AB';
  const stubMap = { NONE_SKIP: 0, STUB_1_3000: 1, STUB_2_2000: 2, STUB_3_1500: 3 };
  const stubs = stubMap[state.decisions.H3.value] || 0;
  const lvl = s.levels.find(l => l.id === state.activeLevel) || s.levels[0];

  const colNode = (x, y, mark) => `
    <g class="hotspot" data-hold="H5" transform="translate(${x},${y})">
      <rect x="-11" y="-11" width="22" height="22" fill="#dcebf7" stroke="${state.decisions.H5.confirmed ? '#15803d' : '#1e3a5f'}" stroke-width="1.2"/>
      <g transform="rotate(${webX ? 0 : 90})">
        <line x1="-7" y1="-7" x2="-7" y2="7" stroke="#0f2238" stroke-width="2.5"/>
        <line x1="7" y1="-7" x2="7" y2="7" stroke="#0f2238" stroke-width="2.5"/>
        <line x1="-7" y1="0" x2="7" y2="0" stroke="#0f2238" stroke-width="1.8"/>
      </g>
      <text x="14" y="-9" fill="#0f2238" font-size="9" font-weight="700">${escHtml(mark)}</text>
    </g>`;

  const padL = 85, padR = 85, yA = 285, yB = 98, usableW = 780 - padL - padR;

  if (state.sample === 'uploaded' && loadedDoc && (loadedDoc.columns?.length || loadedDoc.beams?.length || loadedDoc.pipes?.length)) {
    const anchors = loadedDoc.Anchors || {};
    const allPts = [...loadedDoc.columns, ...loadedDoc.beams, ...loadedDoc.trays, ...loadedDoc.pipes]
      .flatMap(c => (c.anchorIds || []).map(id => anchors[id]?.point).filter(Boolean));
    const xs = allPts.map(q => q.x), ys = allPts.map(q => q.y);
    const xMin = xs.length ? Math.min(...xs) : 0, xMax = Math.max(xMin + 1000, xs.length ? Math.max(...xs) : 6000);
    const yMin = ys.length ? Math.min(...ys) : 0, yMax = Math.max(yMin + 1000, ys.length ? Math.max(...ys) : 4000);
    const sc = Math.min(usableW / (xMax - xMin), (yA - yB) / (yMax - yMin));
    const px = x => padL + (x - xMin) * sc, py = y => yA - (y - yMin) * sc;
    let gridSvg = '', bodySvg = '';
    (loadedDoc.GridSystem?.xGrids || []).forEach((xg, i) => {
      const gx = px(xg.coordMm);
      gridSvg += `<line x1="${gx}" y1="62" x2="${gx}" y2="328" stroke="#94a3b8" stroke-dasharray="6,3"/><circle cx="${gx}" cy="48" r="9.5" fill="#fff" stroke="#0f2238"/><text x="${gx}" y="51.5" font-size="9" font-weight="700" text-anchor="middle">${escHtml(xLabels[i] || xg.label)}</text>`;
    });
    (loadedDoc.GridSystem?.yGrids || []).forEach((yg, i) => {
      const gy = py(yg.coordMm);
      gridSvg += `<line x1="55" y1="${gy}" x2="730" y2="${gy}" stroke="#94a3b8" stroke-dasharray="6,3"/><circle cx="40" cy="${gy}" r="9.5" fill="#fff" stroke="#0f2238"/><text x="40" y="${gy + 3.5}" font-size="9" font-weight="700" text-anchor="middle">${escHtml(yLabels[i] || yg.label)}</text>`;
    });
    for (const bm of loadedDoc.beams) {
      const p1 = anchors[bm.anchorIds?.[0]]?.point, p2 = anchors[bm.anchorIds?.[1]]?.point;
      if (!p1 || !p2) continue;
      if (lvl && Math.abs(p1.z - lvl.z) > 150 && loadedDoc.beams.some(ob => Math.abs((anchors[ob.anchorIds?.[0]]?.point?.z || 0) - lvl.z) <= 150)) continue;
      bodySvg += `<line x1="${px(p1.x)}" y1="${py(p1.y)}" x2="${px(p2.x)}" y2="${py(p2.y)}" stroke="#0f2238" stroke-width="5.5"/><line x1="${px(p1.x)}" y1="${py(p1.y)}" x2="${px(p2.x)}" y2="${py(p2.y)}" stroke="#eef4fa" stroke-width="3.2"/>`;
      bodySvg += `<text x="${(px(p1.x) + px(p2.x)) / 2}" y="${(py(p1.y) + py(p2.y)) / 2 - 5}" fill="#1e3a5f" font-size="8" font-weight="700" text-anchor="middle">${escHtml(bm.draftingRole?.memberMark || bm.id)}</text>`;
    }
    for (const tr of loadedDoc.trays) {
      const p1 = anchors[tr.anchorIds?.[0]]?.point, p2 = anchors[tr.anchorIds?.[1]]?.point;
      if (p1 && p2) bodySvg += `<line class="hotspot" data-hold="H3" x1="${px(p1.x)}" y1="${py(p1.y)}" x2="${px(p2.x)}" y2="${py(p2.y)}" stroke="#8c5215" stroke-width="2.5" stroke-dasharray="6,3"/>`;
    }
    for (const pp of loadedDoc.pipes) {
      const p1 = anchors[pp.anchorIds?.[0]]?.point, p2 = anchors[pp.anchorIds?.[1]]?.point;
      if (p1 && p2) bodySvg += `<line x1="${px(p1.x)}" y1="${py(p1.y)}" x2="${px(p2.x)}" y2="${py(p2.y)}" stroke="#0284c7" stroke-width="2"/>`;
    }
    for (const col of loadedDoc.columns) {
      const pt = anchors[col.anchorIds?.[0]]?.point;
      if (pt) bodySvg += colNode(px(pt.x), py(pt.y), col.draftingRole?.memberMark || 'C');
    }
    return `<svg viewBox="0 0 780 370" xmlns="http://www.w3.org/2000/svg">
      <text x="14" y="22" fill="#0f2238" font-size="12" font-weight="700">MODEL PLAN: ${escHtml(loadedDoc.sourceFilename)} (${escHtml(loadedDoc.detectedMajor)}) · ${escHtml(lvl?.label || '')}</text>
      <text x="14" y="36" fill="#64748b" font-size="10">${loadedDoc.columns.length} cols, ${loadedDoc.beams.length} beams, ${loadedDoc.trays.length} trays, ${loadedDoc.pipes.length} piping</text>
      ${gridSvg}${bodySvg}
      <g class="hotspot" data-action="compass" transform="translate(736,52)">
        <circle cx="0" cy="0" r="17" fill="#fff" stroke="#0f2238" stroke-width="1.2"/>
        <g transform="rotate(${state.plantNorthDeg})"><polygon points="0,-11 -4,4 0,1 4,4" fill="#0f2238"/></g>
        <text x="0" y="26" fill="#64748b" font-size="8" text-anchor="middle">PN ${state.plantNorthDeg}&deg;</text>
      </g></svg>`;
  }

  const zone = s.zones.find(z => z.id === state.activeZone) || s.zones[0];
  const numBays = Math.max(1, zone.g2 - zone.g1), bayW = usableW / numBays;
  let gSvg = '', bSvg = '', cSvg = '';
  for (let i = 0; i <= numBays; i++) {
    const gIdx = zone.g1 - 1 + i, gx = padL + i * bayW;
    gSvg += `<line x1="${gx}" y1="62" x2="${gx}" y2="332" stroke="#94a3b8" stroke-dasharray="6,3"/><circle cx="${gx}" cy="48" r="10" fill="#fff" stroke="#0f2238"/><text x="${gx}" y="52" font-size="9.5" font-weight="700" text-anchor="middle">${escHtml(xLabels[gIdx] || gIdx + 1)}</text>`;
    if (!(state.sample === 'sample4' && lvl.id === 'LVL-1' && i === 0)) bSvg += `<rect x="${gx - 3.5}" y="${yB + 12}" width="7" height="${yA - yB - 24}" fill="#eef4fa" stroke="#0f2238" stroke-width="1.1"/>`;
    cSvg += colNode(gx, yA, `C${gIdx * 2 + 1}`) + colNode(gx, yB, `C${gIdx * 2 + 2}`);
    if (i < numBays) {
      const x1 = gx, x2 = gx + bayW, bKey = `${zone.g1 + i}-${zone.g1 + i + 1}`, role = state.bayRoles[bKey] || 'TYPICAL';
      const fillR = role === 'BRACED_ANCHOR' ? 'rgba(185,28,28,0.07)' : role === 'ROAD_CROSSING' ? 'rgba(2,132,199,0.07)' : 'transparent';
      bSvg += `<g class="hotspot" data-bay="${bKey}"><rect x="${x1 + 14}" y="${yB + 14}" width="${bayW - 28}" height="${yA - yB - 28}" fill="${fillR}" stroke="#e2e8f0" stroke-dasharray="3,2"/><text x="${(x1 + x2) / 2}" y="${yA - 14}" fill="#64748b" font-size="8.5" text-anchor="middle">${role} (Click bay)</text></g>`;
      bSvg += `<rect x="${x1 + 12}" y="${yA - 3.5}" width="${bayW - 24}" height="7" fill="#eef4fa" stroke="#0f2238" stroke-width="1.1"/>`;
      if (!(state.sample === 'sample4' && lvl.id === 'LVL-1')) {
        bSvg += `<rect x="${x1 + 12}" y="${yB - 3.5}" width="${bayW - 24}" height="7" fill="#eef4fa" stroke="#0f2238" stroke-width="1.1"/>`;
        const ym = (yA + yB) / 2;
        bSvg += `<rect x="${x1 + 4}" y="${ym - 3}" width="${bayW - 8}" height="6" fill="#eef4fa" stroke="#0f2238" stroke-width="1.0"/><text x="${x1 + 20}" y="${ym + 13}" fill="#1e3a5f" font-size="8" font-weight="700">[D3]</text>`;
      }
      if (role === 'BRACED_ANCHOR') bSvg += `<line x1="${x1 + 14}" y1="${yB + 14}" x2="${x2 - 14}" y2="${yA - 14}" stroke="#b91c1c" stroke-width="1.3" stroke-dasharray="5,3"/><line x1="${x1 + 14}" y1="${yA - 14}" x2="${x2 - 14}" y2="${yB + 14}" stroke="#b91c1c" stroke-width="1.3" stroke-dasharray="5,3"/>`;
    }
  }
  let tSvg = '';
  if (lvl.hasTrays) {
    const yCT = yA - (yA - yB) * 0.25;
    let stubLines = '';
    for (let b = 0; b < numBays; b++) for (let k = 1; k <= stubs; k++) {
      const sx = padL + b * bayW + (bayW * k) / (stubs + 1);
      stubLines += `<rect x="${sx - 2.5}" y="${(yA + yB) / 2 + 3}" width="5" height="${(yA - yB) / 2 - 6}" fill="#dcfce7" stroke="#15803d" stroke-width="1"/>`;
    }
    tSvg = `${stubLines}<g class="hotspot" data-hold="H3"><line x1="${padL}" y1="${yCT}" x2="${padL + usableW}" y2="${yCT}" stroke="#8c5215" stroke-width="2.2" stroke-dasharray="6,3"/><rect x="${padL + usableW / 2 - 145}" y="${yCT - 11}" width="290" height="20" rx="4" fill="${state.decisions.H3.confirmed ? '#f0fdf4' : '#fff7ed'}" stroke="${state.decisions.H3.confirmed ? '#15803d' : '#c2590a'}"/><text x="${padL + usableW / 2}" y="${yCT + 2}" fill="#0f2238" font-size="9" font-weight="700" text-anchor="middle">H3: TRAY (+${Math.round(lvl.z + 140)}) — ${stubs === 0 ? 'UNSUPPORTED' : stubs + ' Stub(s)/Bay'}</text></g>`;
  }
  return `<svg viewBox="0 0 780 370" xmlns="http://www.w3.org/2000/svg">
    <text x="14" y="22" fill="#0f2238" font-size="12" font-weight="700">RACK PLAN: ${escHtml(lvl.label.toUpperCase())} | ${escHtml(zone.label.toUpperCase())}</text>
    <text x="14" y="36" fill="#64748b" font-size="10">Click Column H-symbols (H5), Tray (H3), Bay Role, or North Compass.</text>
    <line x1="55" y1="${yB}" x2="730" y2="${yB}" stroke="#94a3b8" stroke-dasharray="6,3"/><circle cx="40" cy="${yB}" r="10" fill="#fff" stroke="#0f2238"/><text x="40" y="${yB + 4}" font-size="9.5" font-weight="700" text-anchor="middle">${escHtml(yLabels[1] || 'B')}</text>
    <line x1="55" y1="${yA}" x2="730" y2="${yA}" stroke="#94a3b8" stroke-dasharray="6,3"/><circle cx="40" cy="${yA}" r="10" fill="#fff" stroke="#0f2238"/><text x="40" y="${yA + 4}" font-size="9.5" font-weight="700" text-anchor="middle">${escHtml(yLabels[0] || 'A')}</text>
    ${gSvg}${bSvg}${tSvg}${cSvg}
    <g class="hotspot" data-action="compass" transform="translate(736,52)"><circle cx="0" cy="0" r="18" fill="#fff" stroke="#0f2238" stroke-width="1.2"/><g transform="rotate(${state.plantNorthDeg})"><polygon points="0,-12 -4,4 0,1 4,4" fill="#0f2238"/><text x="0" y="12" font-size="7.5" font-weight="700" text-anchor="middle">N</text></g><text x="0" y="27" fill="#64748b" font-size="8" text-anchor="middle">PN ${state.plantNorthDeg}&deg;</text></g>
    <text x="55" y="356" fill="#64748b" font-size="9.5">Active Axis: ${webX ? 'Col Web || X' : 'Col Web || Y'} | Code: ${escHtml(p.code)}</text></svg>`;
}

export function renderThreeSheetA3Html(state, meta, mto, loadedDoc = null) {
  const { projectId, modelId, calcRef, xLabels, yLabels, p, s } = meta;
  const webX = state.decisions.H5.value === 'WEB_PARALLEL_TO_X_GRID_AB';
  const extCol = state.decisions.H1.value === 'EXTEND_COLUMNS_TO_4626', dropBm = state.decisions.H1.value === 'SHIFT_BEAMS_TO_4500_TOS';
  const isMoment = state.decisions.H6.value === 'MOMENT_FRAME_X_AND_Y';
  const hCol = (x, y, lbl) => `<rect x="${x - 5}" y="${y - 5}" width="10" height="10" fill="#dcebf7" stroke="#1e3a5f" stroke-width="0.9"/><g transform="translate(${x},${y}) rotate(${webX ? 0 : 90})"><line x1="-3.8" y1="-3.8" x2="-3.8" y2="3.8" stroke="#0f2238" stroke-width="1.5"/><line x1="3.8" y1="-3.8" x2="3.8" y2="3.8" stroke="#0f2238" stroke-width="1.5"/><line x1="-3.8" y1="0" x2="3.8" y2="0" stroke="#0f2238" stroke-width="1.1"/></g><text x="${x + 7}" y="${y - 5}" font-size="6.5" font-weight="700" fill="#0f2238">${escHtml(lbl)}</text>`;
  const frame = (hdr, sub, foot, body) => `<div class="cad-sheet"><svg viewBox="0 0 1190 842" xmlns="http://www.w3.org/2000/svg"><rect x="14" y="14" width="1162" height="814" fill="#fff" stroke="#0f2238" stroke-width="1.5"/><rect x="14" y="14" width="1162" height="44" fill="#f1f5f9" stroke="#0f2238" stroke-width="1.1"/><text x="26" y="34" font-size="13.5" font-weight="700" fill="#0f2238">${escHtml(hdr)}</text><text x="26" y="49" font-size="8.6" fill="#64748b">${escHtml(sub)}</text><rect x="920" y="20" width="244" height="32" fill="#fff" stroke="#64748b" stroke-width="0.7"/><text x="930" y="33" font-size="8.5" font-weight="700" fill="#0f2238">${escHtml(modelId)} &middot; ${escHtml(p.code)}</text><text x="930" y="46" font-size="7.5" fill="#c2590a">Ref: ${escHtml(calcRef)}</text>${body}<text x="26" y="820" font-size="8" fill="#64748b">${escHtml(foot)}</text><text x="1164" y="820" font-size="8" font-weight="700" text-anchor="end" fill="#0f2238">${escHtml(loadedDoc ? `${loadedDoc.detectedMajor.toUpperCase()} LIVE GEOMETRY` : 'PARAMETRIC TEMPLATE')}</text></svg></div>`;

  const renderPlanQuadrant = (ox, oy, wBox, hBox, title, targetZ, isUpper) => {
    if (state.sample === 'uploaded' && loadedDoc && (loadedDoc.columns?.length || loadedDoc.beams?.length || loadedDoc.pipes?.length)) {
      const anchors = loadedDoc.Anchors || {};
      const pts = [...loadedDoc.columns, ...loadedDoc.beams, ...loadedDoc.trays, ...loadedDoc.pipes].flatMap(c => (c.anchorIds || []).map(id => anchors[id]?.point).filter(Boolean));
      const xs = pts.map(q => q.x), ys = pts.map(q => q.y);
      const x0 = xs.length ? Math.min(...xs) : 0, x1 = Math.max(x0 + 1000, xs.length ? Math.max(...xs) : 6000);
      const y0 = ys.length ? Math.min(...ys) : 0, y1 = Math.max(y0 + 1000, ys.length ? Math.max(...ys) : 4000);
      const sc = Math.min(wBox / (x1 - x0), hBox / (y1 - y0));
      const px = x => ox + (x - x0) * sc, py = y => oy + hBox - (y - y0) * sc;
      let g = `<text x="${ox - 24}" y="${oy - 26}" font-size="11" font-weight="700" fill="#0f2238">${escHtml(title)}</text><text x="${ox - 24}" y="${oy - 13}" font-size="7.8" fill="#64748b">EL +${Math.round(targetZ)} | ${loadedDoc.columns.length} cols, ${loadedDoc.beams.length} beams</text>`;
      (loadedDoc.GridSystem?.xGrids || []).forEach((xg, i) => { g += `<line x1="${px(xg.coordMm)}" y1="${oy - 8}" x2="${px(xg.coordMm)}" y2="${oy + hBox + 12}" stroke="#94a3b8" stroke-dasharray="4,2"/><text x="${px(xg.coordMm)}" y="${oy + hBox + 22}" font-size="8" font-weight="700" text-anchor="middle">${escHtml(xLabels[i] || xg.label)}</text>`; });
      (loadedDoc.GridSystem?.yGrids || []).forEach((yg, i) => { g += `<line x1="${ox - 10}" y1="${py(yg.coordMm)}" x2="${ox + wBox + 10}" y2="${py(yg.coordMm)}" stroke="#94a3b8" stroke-dasharray="4,2"/><text x="${ox - 18}" y="${py(yg.coordMm) + 3}" font-size="8" font-weight="700" text-anchor="end">${escHtml(yLabels[i] || yg.label)}</text>`; });
      for (const bm of loadedDoc.beams) {
        const a = anchors[bm.anchorIds?.[0]]?.point, b = anchors[bm.anchorIds?.[1]]?.point; if (!a || !b) continue;
        if (Math.abs(a.z - targetZ) > 150 && loadedDoc.beams.some(ob => Math.abs((anchors[ob.anchorIds?.[0]]?.point?.z || 0) - targetZ) <= 150)) continue;
        g += `<line x1="${px(a.x)}" y1="${py(a.y)}" x2="${px(b.x)}" y2="${py(b.y)}" stroke="#0f2238" stroke-width="5"/><line x1="${px(a.x)}" y1="${py(a.y)}" x2="${px(b.x)}" y2="${py(b.y)}" stroke="#eef4fa" stroke-width="3"/>`;
      }
      if (isUpper) for (const tr of loadedDoc.trays) {
        const a = anchors[tr.anchorIds?.[0]]?.point, b = anchors[tr.anchorIds?.[1]]?.point;
        if (a && b) g += `<line x1="${px(a.x)}" y1="${py(a.y)}" x2="${px(b.x)}" y2="${py(b.y)}" stroke="#8c5215" stroke-width="2" stroke-dasharray="5,2"/>`;
      }
      for (const pp of loadedDoc.pipes) {
        const a = anchors[pp.anchorIds?.[0]]?.point, b = anchors[pp.anchorIds?.[1]]?.point;
        if (a && b) g += `<line x1="${px(a.x)}" y1="${py(a.y)}" x2="${px(b.x)}" y2="${py(b.y)}" stroke="#0284c7" stroke-width="1.8"/>`;
      }
      for (const col of loadedDoc.columns) { const a = anchors[col.anchorIds?.[0]]?.point; if (a) g += hCol(px(a.x), py(a.y), col.draftingRole?.memberMark || ''); }
      return g;
    }
    const bays = Math.min(s.bays, 6), dx = wBox / bays;
    let g = `<text x="${ox - 24}" y="${oy - 26}" font-size="11" font-weight="700" fill="#0f2238">${escHtml(title)}</text><text x="${ox - 24}" y="${oy - 13}" font-size="7.8" fill="#64748b">EL +${Math.round(targetZ)} | ${s.bays} bay(s) @ ${s.bayLen} mm</text>`;
    g += `<line x1="${ox}" y1="${oy}" x2="${ox + wBox}" y2="${oy}" stroke="#94a3b8" stroke-dasharray="4,2"/><line x1="${ox}" y1="${oy + hBox}" x2="${ox + wBox}" y2="${oy + hBox}" stroke="#94a3b8" stroke-dasharray="4,2"/>`;
    g += `<text x="${ox - 16}" y="${oy + hBox + 3}" font-size="8" font-weight="700">${escHtml(yLabels[0] || 'A')}</text><text x="${ox - 16}" y="${oy + 3}" font-size="8" font-weight="700">${escHtml(yLabels[1] || 'B')}</text>`;
    for (let i = 0; i <= bays; i++) {
      const gx = ox + i * dx;
      g += `<line x1="${gx}" y1="${oy - 8}" x2="${gx}" y2="${oy + hBox + 12}" stroke="#94a3b8" stroke-dasharray="4,2"/><text x="${gx}" y="${oy + hBox + 22}" font-size="8" font-weight="700" text-anchor="middle">${escHtml(xLabels[i] || i + 1)}</text>`;
      if (isUpper || i > 0) g += `<rect x="${gx - 2.5}" y="${oy + 4}" width="5" height="${hBox - 8}" fill="#eef4fa" stroke="#0f2238" stroke-width="0.9"/>`;
      if (i < bays) {
        g += `<rect x="${gx + 4}" y="${oy + hBox - 3}" width="${dx - 8}" height="6" fill="#eef4fa" stroke="#0f2238" stroke-width="0.9"/>`;
        if (isUpper) g += `<rect x="${gx + 4}" y="${oy - 3}" width="${dx - 8}" height="6" fill="#eef4fa" stroke="#0f2238" stroke-width="0.9"/><rect x="${gx + 4}" y="${oy + hBox / 2 - 2.5}" width="${dx - 8}" height="5" fill="#eef4fa" stroke="#0f2238" stroke-width="0.8"/>`;
      }
      g += hCol(gx, oy + hBox, `C${i * 2 + 1}`) + hCol(gx, oy, `C${i * 2 + 2}`);
    }
    if (isUpper) g += `<line x1="${ox}" y1="${oy + hBox * 0.72}" x2="${ox + wBox}" y2="${oy + hBox * 0.72}" stroke="#8c5215" stroke-width="1.8" stroke-dasharray="5,2"/>`;
    return g;
  };

  const upperZ = s.levels[0]?.z || s.colH, midZ = s.levels[1]?.z || Math.round(s.colH * 0.55);
  const sht1 = frame(`${projectId} — GA PROJECTION`, `Sync GA Plan | ${p.colSec} / ${p.beamSec}`, `SHT-01 | A3 | Origin E:${meta.originE} N:${meta.originN}`,
    `<line x1="595" y1="68" x2="595" y2="710" stroke="#cbd5e1"/><line x1="26" y1="395" x2="1164" y2="395" stroke="#cbd5e1"/><line x1="26" y1="712" x2="1164" y2="712" stroke="#64748b"/>
    ${renderPlanQuadrant(80, 125, 440, 190, 'V1 UPPER TIER PLAN', upperZ, true)}
    ${renderPlanQuadrant(665, 125, 440, 190, 'V2 LOWER / MID TIER PLAN', midZ, false)}
    <text x="65" y="425" font-size="11" font-weight="700" fill="#0f2238">V3 &amp; V4 ELEVATIONS (H1: ${extCol ? 'Flush TOS' : dropBm ? 'Beams @ TOS' : 'Overhang Hold'} | H6: ${escHtml(state.decisions.H6.value)})</text>
    <rect x="95" y="485" width="14" height="175" fill="#eef4fa" stroke="#0f2238"/><rect x="355" y="485" width="14" height="175" fill="#eef4fa" stroke="#0f2238"/><rect x="109" y="485" width="246" height="18" fill="#eef4fa" stroke="#0f2238"/><line x1="65" y1="662" x2="400" y2="662" stroke="#94a3b8" stroke-dasharray="5,3"/>
    <text x="26" y="736" font-size="9" font-weight="700" fill="#0f2238">HOLD REGISTER (NON-BLOCKING)</text><text x="26" y="756" font-size="8.2" fill="#c2590a">${escHtml(Object.entries(state.decisions).map(([id, d]) => `${id}: ${d.confirmed ? 'CONFIRMED' : 'HOLD'}(${d.value})`).join(' · '))}</text>`);

  const cards = getDetailCards(state, meta, mto, loadedDoc);
  const detCard = (ox, oy, c) => {
    const pw = Math.min(115, Math.max(38, c.wMm * 0.28)), ph = Math.min(115, Math.max(46, c.hMm * 0.34));
    let boltsSvg = '';
    for (let r = 0; r < c.rows; r++) for (let cl = 0; cl < c.cols; cl++) {
      const bx = c.cols === 1 ? ox + 20 + pw * 0.62 : ox + 20 + ((cl + 0.5) / c.cols) * pw * 0.8 + pw * 0.1;
      const by = oy + 40 + ((r + 0.5) / c.rows) * ph;
      boltsSvg += `<circle cx="${bx}" cy="${by}" r="4" fill="#fff" stroke="#b91c1c" stroke-width="1.4"/>`;
    }
    return `<text x="${ox}" y="${oy}" font-size="11" font-weight="700" fill="#0f2238">${escHtml(c.title)}</text><text x="${ox}" y="${oy + 14}" font-size="8.2" font-weight="700" fill="#c2590a">${escHtml(c.sub)}</text><rect x="${ox + 20}" y="${oy + 40}" width="${pw}" height="${ph}" fill="#dcebf7" stroke="#1e3a5f" stroke-width="1.5"/><line x1="${ox + 20}" y1="${oy + 40}" x2="${ox + 20}" y2="${oy + 40 + ph}" stroke="#c2590a" stroke-width="2.4"/>${boltsSvg}<text x="${ox + 160}" y="${oy + 65}" font-size="9" font-weight="700" fill="#0f2238">PL ${escHtml(c.spec)}</text><text x="${ox + 160}" y="${oy + 83}" font-size="8.6" font-weight="700" fill="#1e293b">${escHtml(c.boltsLabel)}</text><text x="${ox + 160}" y="${oy + 101}" font-size="8.4" fill="#64748b">${escHtml(c.weld)}</text>`;
  };
  const sht2 = frame(`${projectId} — CONNECTION DETAILS (1:10)`, 'Generated from ConnectionTemplates & active fixity', 'SHT-02 | A3 | Template Geometry',
    `<line x1="595" y1="68" x2="595" y2="710" stroke="#cbd5e1"/><line x1="26" y1="395" x2="1164" y2="395" stroke="#cbd5e1"/>
    ${detCard(30, 82, cards[0])}${detCard(620, 82, cards[1])}${detCard(30, 412, cards[2])}${detCard(620, 412, cards[3])}`);

  const trs = mto.rows.map(r => `<tr class="${escHtml(r.cls)}"><td>${escHtml(r.cat)}</td><td>${escHtml(r.scope)}</td><td>${escHtml(r.size)}</td><td class="num">${escHtml(r.qty)}</td><td>${escHtml(r.unit)}</td><td class="num">${escHtml(r.lv)}</td><td class="num">${escHtml(r.mass)}</td><td>${escHtml(r.basis)}</td></tr>`).join('');
  const hTrs = Object.entries(state.decisions).map(([id, d]) => `<tr class="${d.confirmed ? '' : 'warn'}"><td><strong>${escHtml(id)}</strong></td><td>${escHtml(d.cat)}</td><td>${d.confirmed ? 'CONFIRMED' : 'HOLD'}</td><td>${escHtml(getOptText(state, id))}</td></tr>`).join('');
  const sht3 = `<div class="sht3-page"><div class="sht3-hdr"><div><h2>${escHtml(projectId)} — SOURCE-DERIVED MTO &amp; HOLD LEDGER</h2><div class="sub">SHT-03 | A3 | Reconciled (${escHtml(p.code)})</div></div><div class="draft">GROSS STEEL: ${mto.mGross.toFixed(3)} kg | ${Object.values(state.decisions).filter(d => !d.confirmed).length} HOLDS</div></div><table class="mto-tbl"><thead><tr><th>Category</th><th>Scope</th><th>Size / Material</th><th class="num">Qty</th><th>Unit</th><th class="num">Len / Vol</th><th class="num">Mass kg</th><th>Status / Basis</th></tr></thead><tbody>${trs}</tbody></table><table class="mto-tbl"><thead><tr><th>ID</th><th>Category</th><th>Status</th><th>Active Engineering Setting</th></tr></thead><tbody>${hTrs}</tbody></table></div>`;
  return sht1 + sht2 + sht3;
}
