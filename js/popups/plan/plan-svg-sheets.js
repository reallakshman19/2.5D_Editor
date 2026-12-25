// Interactive Bent Section SVG, Plan Level x Zone SVG, and Synchronized 3-Sheet A3 CAD renderers
// with declarative click hotspots (zero inline onclick globals).

export function getOptText(state, hId) {
  const d = state.decisions[hId];
  return (d.options.find(o => o.v === d.value) || d.options[0]).txt;
}

export function renderBentSvg(state, meta) {
  const { p, s, yLabels } = meta;
  const webX = state.decisions.H5.value === 'WEB_PARALLEL_TO_X_GRID_AB';
  const topRes = state.decisions.H1.value, fixity = state.decisions.H6.value, trayOpt = state.decisions.H2.value, datum = state.decisions.H4.value;
  const isMoment = fixity === 'MOMENT_FRAME_X_AND_Y';
  const arch = s.archetypes.find(a => a.id === state.activeArchetype) || s.archetypes[0];
  const tiers = arch.tiers?.length ? arch.tiers : [4500];
  const colTopY = topRes === 'EXTEND_COLUMNS_TO_4626' ? 96 : 108;
  const bmTopY = topRes === 'SHIFT_BEAMS_TO_4500_TOS' ? 108 : 96;
  const trayBotY = trayOpt === 'UNISTRUT_41MM_RAISE_TRAY' ? bmTopY - 20 : bmTopY - 9;

  const colDraw = cx => webX
    ? `<rect x="${cx - 12}" y="${colTopY}" width="24" height="${335 - colTopY}" fill="#eef4fa" stroke="#0f2238" stroke-width="1.6"/>
       <line x1="${cx - 2.5}" y1="${colTopY}" x2="${cx - 2.5}" y2="335" stroke="#64748b" stroke-width="0.9" stroke-dasharray="4,2"/>
       <line x1="${cx + 2.5}" y1="${colTopY}" x2="${cx + 2.5}" y2="335" stroke="#64748b" stroke-width="0.9" stroke-dasharray="4,2"/>`
    : `<rect x="${cx - 12}" y="${colTopY}" width="24" height="${335 - colTopY}" fill="#eef4fa" stroke="#0f2238" stroke-width="1.6"/>
       <line x1="${cx - 8}" y1="${colTopY}" x2="${cx - 8}" y2="335" stroke="#0f2238" stroke-width="0.9"/>
       <line x1="${cx + 8}" y1="${colTopY}" x2="${cx + 8}" y2="335" stroke="#0f2238" stroke-width="0.9"/>`;

  const midTiers = tiers.filter(z => z < s.colH - 100);
  const midBeamsSvg = midTiers.map(z => {
    const zy = 335 - ((335 - 108) * z) / Math.max(1000, s.colH);
    return `<rect x="200" y="${zy - 10}" width="380" height="20" fill="#eef4fa" stroke="#0f2238" stroke-width="1.3"/>
      <text x="390" y="${zy + 3}" fill="#1e3a5f" font-size="9.5" font-weight="600" text-anchor="middle">MID TIER (${p.beamSec}) @ EL +${Math.round(z)}</text>
      <text x="615" y="${zy + 4}" fill="#64748b" font-size="9.5">EL +${Math.round(z)} CL</text>`;
  }).join('');

  const topBmH = 22;
  const topConnTag = fixity === 'PINNED_PROVISIONAL_HOLD' ? `Pinned ${webX ? 'D2B Web' : 'D2A Flange'}` : isMoment ? 'Moment Haunch' : 'Intent Only';
  return `
  <svg viewBox="0 0 780 390" xmlns="http://www.w3.org/2000/svg">
    <text x="14" y="22" fill="#0f2238" font-size="12" font-weight="700">TYPICAL CROSS-SECTION: ${arch.label.toUpperCase()} — GRIDS ${yLabels[0] || 'A'} &harr; ${yLabels[1] || 'B'}</text>
    <text x="14" y="36" fill="#64748b" font-size="10">Col: ${p.colSec} | Beam: ${p.beamSec} | ${p.code} (${p.grade}) | Click hotspots to cycle holds live</text>
    <line x1="188" y1="54" x2="188" y2="360" stroke="#94a3b8" stroke-dasharray="6,3"/>
    <line x1="592" y1="54" x2="592" y2="360" stroke="#94a3b8" stroke-dasharray="6,3"/>
    <circle cx="188" cy="44" r="10" fill="#fff" stroke="#0f2238"/><text x="188" y="48" font-size="10" font-weight="700" text-anchor="middle">${yLabels[0] || 'A'}</text>
    <circle cx="592" cy="44" r="10" fill="#fff" stroke="#0f2238"/><text x="592" y="48" font-size="10" font-weight="700" text-anchor="middle">${yLabels[1] || 'B'}</text>
    <g class="hotspot" data-hold="H5">${colDraw(188)}${colDraw(592)}
      <text x="172" y="255" fill="#1e3a5f" font-size="9" font-weight="700" text-anchor="end">C1 ${webX ? 'Flange' : '4-Line Web'}</text>
      <text x="608" y="255" fill="#1e3a5f" font-size="9" font-weight="700">C2 [H5 Axis]</text>
    </g>
    ${midBeamsSvg}
    <rect x="200" y="${bmTopY}" width="380" height="${topBmH}" fill="#eef4fa" stroke="#0f2238" stroke-width="1.5"/>
    <text x="390" y="${bmTopY + 14}" fill="#0f2238" font-size="10" font-weight="700" text-anchor="middle">UPPER BEAM ${p.beamSec} (${s.width} mm WP)</text>
    <g class="hotspot" data-hold="H1">
      <rect x="170" y="90" width="44" height="24" rx="4" fill="${state.decisions.H1.confirmed ? 'rgba(21,128,61,0.12)' : 'rgba(194,89,10,0.12)'}" stroke="${state.decisions.H1.confirmed ? '#15803d' : '#c2590a'}" stroke-width="1.4"/>
      <text x="130" y="84" fill="${state.decisions.H1.confirmed ? '#15803d' : '#c2590a'}" font-size="9" font-weight="700">H1: ${topRes === 'EXTEND_COLUMNS_TO_4626' ? 'Col Flush TOS' : topRes === 'SHIFT_BEAMS_TO_4500_TOS' ? 'Beams @ +4500 TOS' : '+125.7 Overhang'}</text>
    </g>
    <g class="hotspot" data-hold="H6">
      <rect x="562" y="90" width="44" height="26" rx="4" fill="transparent" stroke="${state.decisions.H6.confirmed ? '#15803d' : '#1e3a5f'}" stroke-dasharray="3,2"/>
      ${isMoment ? '<polygon points="574,108 584,96 584,116" fill="#0f2238"/>' : '<circle cx="578" cy="108" r="4" fill="#fff" stroke="#0f2238" stroke-width="1.4"/>'}
      <text x="615" y="102" fill="#0f2238" font-size="9.5" font-weight="700">H6: ${topConnTag}</text>
    </g>
    <g class="hotspot" data-hold="H2">
      <rect x="275" y="${trayBotY - 12}" width="92" height="12" fill="none" stroke="#8c5215" stroke-width="1.8" stroke-dasharray="5,3"/>
      <text x="321" y="${trayBotY - 17}" fill="#8c5215" font-size="9" font-weight="700" text-anchor="middle">H2: TRAY (${trayOpt === 'UNISTRUT_41MM_RAISE_TRAY' ? '+41mm Unistrut' : '14.3mm Gap'})</text>
    </g>
    <g class="hotspot" data-hold="H4">
      <line x1="120" y1="340" x2="660" y2="340" stroke="#0f2238" stroke-width="1.4"/>
      <rect x="172" y="335" width="32" height="5" fill="#dcebf7" stroke="#1e3a5f"/>
      <rect x="576" y="335" width="32" height="5" fill="#dcebf7" stroke="#1e3a5f"/>
      <text x="390" y="362" fill="${state.decisions.H4.confirmed ? '#15803d' : '#c2590a'}" font-size="9.5" font-weight="700" text-anchor="middle">H4 DATUM: ${datum} | Local 0,0,0 -> Plant E:${meta.originE} N:${meta.originN}</text>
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
      <text x="14" y="-9" fill="#0f2238" font-size="9" font-weight="700">${mark}</text>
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
      gridSvg += `<line x1="${gx}" y1="62" x2="${gx}" y2="328" stroke="#94a3b8" stroke-dasharray="6,3"/><circle cx="${gx}" cy="48" r="9.5" fill="#fff" stroke="#0f2238"/><text x="${gx}" y="51.5" font-size="9" font-weight="700" text-anchor="middle">${xLabels[i] || xg.label}</text>`;
    });
    (loadedDoc.GridSystem?.yGrids || []).forEach((yg, i) => {
      const gy = py(yg.coordMm);
      gridSvg += `<line x1="55" y1="${gy}" x2="730" y2="${gy}" stroke="#94a3b8" stroke-dasharray="6,3"/><circle cx="40" cy="${gy}" r="9.5" fill="#fff" stroke="#0f2238"/><text x="40" y="${gy + 3.5}" font-size="9" font-weight="700" text-anchor="middle">${yLabels[i] || yg.label}</text>`;
    });
    for (const bm of loadedDoc.beams) {
      const p1 = anchors[bm.anchorIds?.[0]]?.point, p2 = anchors[bm.anchorIds?.[1]]?.point;
      if (!p1 || !p2) continue;
      if (lvl && Math.abs(p1.z - lvl.z) > 150 && loadedDoc.beams.some(ob => Math.abs((anchors[ob.anchorIds?.[0]]?.point?.z || 0) - lvl.z) <= 150)) continue;
      bodySvg += `<line x1="${px(p1.x)}" y1="${py(p1.y)}" x2="${px(p2.x)}" y2="${py(p2.y)}" stroke="#0f2238" stroke-width="5.5"/><line x1="${px(p1.x)}" y1="${py(p1.y)}" x2="${px(p2.x)}" y2="${py(p2.y)}" stroke="#eef4fa" stroke-width="3.2"/>`;
      bodySvg += `<text x="${(px(p1.x) + px(p2.x)) / 2}" y="${(py(p1.y) + py(p2.y)) / 2 - 5}" fill="#1e3a5f" font-size="8" font-weight="700" text-anchor="middle">${bm.draftingRole?.memberMark || bm.id}</text>`;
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
      <text x="14" y="22" fill="#0f2238" font-size="12" font-weight="700">UPLOADED UXML PLAN: ${loadedDoc.sourceFilename} (${loadedDoc.detectedMajor}) · ${lvl?.label || ''}</text>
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
    gSvg += `<line x1="${gx}" y1="62" x2="${gx}" y2="332" stroke="#94a3b8" stroke-dasharray="6,3"/><circle cx="${gx}" cy="48" r="10" fill="#fff" stroke="#0f2238"/><text x="${gx}" y="52" font-size="9.5" font-weight="700" text-anchor="middle">${xLabels[gIdx] || gIdx + 1}</text>`;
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
    tSvg = `${stubLines}<g class="hotspot" data-hold="H3"><line x1="${padL}" y1="${yCT}" x2="${padL + usableW}" y2="${yCT}" stroke="#8c5215" stroke-width="2.2" stroke-dasharray="6,3"/><rect x="${padL + usableW / 2 - 145}" y="${yCT - 11}" width="290" height="20" rx="4" fill="${state.decisions.H3.confirmed ? '#f0fdf4' : '#fff7ed'}" stroke="${state.decisions.H3.confirmed ? '#15803d' : '#c2590a'}"/><text x="${padL + usableW / 2}" y="${yCT + 2}" fill="#0f2238" font-size="9" font-weight="700" text-anchor="middle">H3: CT1 REF (+${lvl.z + 140}) — ${stubs === 0 ? '6.0m UNSUPPORTED' : stubs + ' Stub(s)/Bay'}</text></g>`;
  }
  return `<svg viewBox="0 0 780 370" xmlns="http://www.w3.org/2000/svg">
    <text x="14" y="22" fill="#0f2238" font-size="12" font-weight="700">RACK PLAN: ${lvl.label.toUpperCase()} | ${zone.label.toUpperCase()}</text>
    <text x="14" y="36" fill="#64748b" font-size="10">Click Column H-symbols (H5), CT1 Tray (H3), Bay Role, or North Compass.</text>
    <line x1="55" y1="${yB}" x2="730" y2="${yB}" stroke="#94a3b8" stroke-dasharray="6,3"/><circle cx="40" cy="${yB}" r="10" fill="#fff" stroke="#0f2238"/><text x="40" y="${yB + 4}" font-size="9.5" font-weight="700" text-anchor="middle">${yLabels[1] || 'B'}</text>
    <line x1="55" y1="${yA}" x2="730" y2="${yA}" stroke="#94a3b8" stroke-dasharray="6,3"/><circle cx="40" cy="${yA}" r="10" fill="#fff" stroke="#0f2238"/><text x="40" y="${yA + 4}" font-size="9.5" font-weight="700" text-anchor="middle">${yLabels[0] || 'A'}</text>
    ${gSvg}${bSvg}${tSvg}${cSvg}
    <g class="hotspot" data-action="compass" transform="translate(736,52)"><circle cx="0" cy="0" r="18" fill="#fff" stroke="#0f2238" stroke-width="1.2"/><g transform="rotate(${state.plantNorthDeg})"><polygon points="0,-12 -4,4 0,1 4,4" fill="#0f2238"/><text x="0" y="12" font-size="7.5" font-weight="700" text-anchor="middle">N</text></g><text x="0" y="27" fill="#64748b" font-size="8" text-anchor="middle">PN ${state.plantNorthDeg}&deg;</text></g>
    <text x="55" y="356" fill="#64748b" font-size="9.5">Active Axis: ${webX ? 'Col Web || X' : 'Col Web || Y'} | Code: ${p.code}</text></svg>`;
}

export function renderThreeSheetA3Html(state, meta, mto) {
  const { projectId, modelId, calcRef, xLabels, yLabels, p, s } = meta;
  const webX = state.decisions.H5.value === 'WEB_PARALLEL_TO_X_GRID_AB';
  const extCol = state.decisions.H1.value === 'EXTEND_COLUMNS_TO_4626', dropBm = state.decisions.H1.value === 'SHIFT_BEAMS_TO_4500_TOS';
  const isMoment = state.decisions.H6.value === 'MOMENT_FRAME_X_AND_Y';
  const hCol = (x, y, lbl) => `<rect x="${x - 6}" y="${y - 6}" width="12" height="12" fill="#dcebf7" stroke="#1e3a5f" stroke-width="0.9"/><g transform="translate(${x},${y}) rotate(${webX ? 0 : 90})"><line x1="-4.5" y1="-4.5" x2="-4.5" y2="4.5" stroke="#0f2238" stroke-width="1.8"/><line x1="4.5" y1="-4.5" x2="4.5" y2="4.5" stroke="#0f2238" stroke-width="1.8"/><line x1="-4.5" y1="0" x2="4.5" y2="0" stroke="#0f2238" stroke-width="1.3"/></g><text x="${x + 8}" y="${y - 6}" font-size="6.8" font-weight="700" fill="#0f2238">${lbl}</text>`;
  const frame = (hdr, sub, foot, body) => `<div class="cad-sheet"><svg viewBox="0 0 1190 842" xmlns="http://www.w3.org/2000/svg"><rect x="14" y="14" width="1162" height="814" fill="#fff" stroke="#0f2238" stroke-width="1.5"/><rect x="14" y="14" width="1162" height="44" fill="#f1f5f9" stroke="#0f2238" stroke-width="1.1"/><text x="26" y="34" font-size="13.5" font-weight="700" fill="#0f2238">${hdr}</text><text x="26" y="49" font-size="8.6" fill="#64748b">${sub}</text><rect x="920" y="20" width="244" height="32" fill="#fff" stroke="#64748b" stroke-width="0.7"/><text x="930" y="33" font-size="8.5" font-weight="700" fill="#0f2238">${modelId} &middot; ${p.code}</text><text x="930" y="46" font-size="7.5" fill="#c2590a">Calc: ${calcRef}</text>${body}<text x="26" y="820" font-size="8" fill="#64748b">${foot}</text><text x="1164" y="820" font-size="8" font-weight="700" text-anchor="end" fill="#0f2238">SYNC CAD PROOF</text></svg></div>`;
  const planQ = (ox, oy, qTitle, isUp) => `
    <text x="${ox - 30}" y="${oy - 32}" font-size="11" font-weight="700" fill="#0f2238">${qTitle}</text>
    <text x="${ox - 30}" y="${oy - 19}" font-size="7.8" fill="#64748b">EL +${isUp ? s.colH : Math.round(s.colH * 0.55)} Workpoint | ${s.bays} bay(s) @ ${s.bayLen}</text>
    <line x1="${ox}" y1="${oy + 120}" x2="${ox + 260}" y2="${oy + 120}" stroke="#94a3b8" stroke-dasharray="5,3"/><line x1="${ox}" y1="${oy}" x2="${ox + 260}" y2="${oy}" stroke="#94a3b8" stroke-dasharray="5,3"/>
    <line x1="${ox}" y1="${oy - 12}" x2="${ox}" y2="${oy + 140}" stroke="#94a3b8" stroke-dasharray="5,3"/><line x1="${ox + 260}" y1="${oy - 12}" x2="${ox + 260}" y2="${oy + 140}" stroke="#94a3b8" stroke-dasharray="5,3"/>
    <text x="${ox}" y="${oy + 154}" font-size="8.5" font-weight="700" text-anchor="middle">${xLabels[0] || '1'}</text><text x="${ox + 260}" y="${oy + 154}" font-size="8.5" font-weight="700" text-anchor="middle">${xLabels[xLabels.length - 1] || '2'}</text>
    <text x="${ox - 20}" y="${oy + 123}" font-size="8.5" font-weight="700">${yLabels[0] || 'A'}</text><text x="${ox - 20}" y="${oy + 3}" font-size="8.5" font-weight="700">${yLabels[1] || 'B'}</text>
    <rect x="${ox + 7}" y="${oy + 116}" width="246" height="8" fill="#eef4fa" stroke="#0f2238"/><rect x="${ox + 256}" y="${oy + 7}" width="8" height="106" fill="#eef4fa" stroke="#0f2238"/>
    ${isUp ? `<rect x="${ox + 7}" y="${oy - 4}" width="246" height="8" fill="#eef4fa" stroke="#0f2238"/><rect x="${ox - 4}" y="${oy + 7}" width="8" height="106" fill="#eef4fa" stroke="#0f2238"/><rect x="${ox + 4}" y="${oy + 56}" width="252" height="7" fill="#eef4fa" stroke="#0f2238"/><line x1="${ox}" y1="${oy + 90}" x2="${ox + 260}" y2="${oy + 90}" stroke="#8c5215" stroke-width="2" stroke-dasharray="6,3"/>` : ''}
    ${hCol(ox, oy + 120, 'C1')}${hCol(ox + 260, oy + 120, 'C3')}${hCol(ox, oy, 'C2')}${hCol(ox + 260, oy, 'C4')}`;
  const sht1 = frame(`${projectId} — GA PROJECTION`, `1:50 Sync Plan | ${p.colSec} / ${p.beamSec}`, `SHT-01 | A3 | Plant Origin E:${meta.originE} N:${meta.originN}`, `<line x1="595" y1="68" x2="595" y2="710" stroke="#cbd5e1"/><line x1="26" y1="395" x2="1164" y2="395" stroke="#cbd5e1"/><line x1="26" y1="712" x2="1164" y2="712" stroke="#64748b"/>${planQ(95, 118, 'V1 UPPER TIER PLAN', true)}${planQ(675, 118, 'V2 MID TIER PLAN', false)}
    <text x="65" y="425" font-size="11" font-weight="700" fill="#0f2238">V3 &amp; V4 ELEVATIONS (H1: ${extCol ? 'Flush TOS' : dropBm ? 'Beams @ +4500' : '+125.7 Overhang'} | H6: ${isMoment ? 'Moment' : 'Pinned'})</text>
    <rect x="95" y="485" width="14" height="175" fill="#eef4fa" stroke="#0f2238"/><rect x="355" y="485" width="14" height="175" fill="#eef4fa" stroke="#0f2238"/><rect x="109" y="485" width="246" height="18" fill="#eef4fa" stroke="#0f2238"/><line x1="65" y1="662" x2="400" y2="662" stroke="#94a3b8" stroke-dasharray="5,3"/>
    <text x="26" y="736" font-size="9" font-weight="700" fill="#0f2238">HOLD REGISTER (ZERO HARD BLOCKERS)</text><text x="26" y="756" font-size="8.2" fill="#c2590a">${Object.entries(state.decisions).map(([id, d]) => `${id}: ${d.confirmed ? 'OK' : 'WARN'}(${d.value})`).join(' · ')}</text>`);
  const detCard = (ox, oy, title, sub, wPl, hPl, bolts, weld) => `<text x="${ox}" y="${oy}" font-size="11" font-weight="700" fill="#0f2238">${title}</text><text x="${ox}" y="${oy + 14}" font-size="8.2" font-weight="700" fill="#c2590a">${sub}</text><rect x="${ox + 20}" y="${oy + 40}" width="${wPl}" height="${hPl}" fill="#dcebf7" stroke="#1e3a5f" stroke-width="1.5"/><line x1="${ox + 20}" y1="${oy + 40}" x2="${ox + 20}" y2="${oy + 40 + hPl}" stroke="#c2590a" stroke-width="2.4"/><circle cx="${ox + 20 + wPl * 0.6}" cy="${oy + 40 + hPl * 0.25}" r="4.5" fill="#fff" stroke="#b91c1c" stroke-width="1.5"/><circle cx="${ox + 20 + wPl * 0.6}" cy="${oy + 40 + hPl * 0.55}" r="4.5" fill="#fff" stroke="#b91c1c" stroke-width="1.5"/><text x="${ox + 150}" y="${oy + 70}" font-size="9" font-weight="700" fill="#0f2238">${bolts}</text><text x="${ox + 150}" y="${oy + 88}" font-size="8.5" fill="#1e293b">${weld}</text>`;
  const sht2 = frame(`${projectId} — CONNECTION DETAILS (1:10)`, 'Provisional templates | Confirm face & capacity before issue', 'SHT-02 | A3 | True 1:10', `<line x1="595" y1="68" x2="595" y2="710" stroke="#cbd5e1"/><line x1="26" y1="395" x2="1164" y2="395" stroke="#cbd5e1"/>${detCard(30, 82, `D1 BASE PLATE (${mto.d1Qty}x)`, 'TPL-BP-4M20', 95, 95, `4-${p.abSpec}`, 'All-around 6mm fillet')}${detCard(620, 82, `D2A FLANGE FIN (${mto.d2aQty}x)`, 'TPL-FIN-MAJOR', 45, 76, `3-${p.wbSpec}`, '6mm both sides')}${detCard(30, 412, `D2B WEB EXT (${mto.d2bQty}x)`, 'TPL-EXTFIN-MINOR', 82, 76, `3-${p.wbSpec}`, 'Clears UC flange')}${detCard(620, 412, `D3 COPED FIN (${mto.d3Qty}x)`, 'TPL-COPED-FIN', 45, 72, `3-${p.wbSpec}`, '85x25 R15 cope')}`);
  const trs = mto.rows.map(r => `<tr class="${r.cls}"><td>${r.cat}</td><td>${r.scope}</td><td>${r.size}</td><td class="num">${r.qty}</td><td>${r.unit}</td><td class="num">${r.lv}</td><td class="num">${r.mass}</td><td>${r.basis}</td></tr>`).join('');
  const hTrs = Object.entries(state.decisions).map(([id, d]) => `<tr class="${d.confirmed ? '' : 'warn'}"><td><strong>${id}</strong></td><td>${d.cat}</td><td>${d.confirmed ? 'CONFIRMED' : 'WARN_FALLBACK'}</td><td>${getOptText(state, id)}</td></tr>`).join('');
  const sht3 = `<div class="sht3-page"><div class="sht3-hdr"><div><h2>${projectId} — SOURCE-DERIVED 16-ROW MTO &amp; HOLD LEDGER</h2><div class="sub">SHT-03 | A3 | Programmatically reconciled</div></div><div class="draft">GROSS STEEL: ${mto.mGross.toFixed(3)} kg | ${Object.values(state.decisions).filter(d => !d.confirmed).length} WARNINGS</div></div><table class="mto-tbl"><thead><tr><th>Category</th><th>Scope</th><th>Size / Material</th><th class="num">Qty</th><th>Unit</th><th class="num">Len / Vol</th><th class="num">Mass kg</th><th>Status / Basis</th></tr></thead><tbody>${trs}</tbody></table><table class="mto-tbl"><thead><tr><th>ID</th><th>Category</th><th>Status</th><th>Active Engineering Setting / Fallback</th></tr></thead><tbody>${hTrs}</tbody></table></div>`;
  return sht1 + sht2 + sht3;
}
