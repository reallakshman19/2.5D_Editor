// Plan Studio's on-screen drawings: the clickable cross-section and plan, and the preview of the A3 set.
import { escHtml } from '../shared/popup-dialog-host.js';
import { FROM_SOURCE, explicitChoice } from './plan-source-edits.js';
import { boundDetails, planHoldRegister } from './plan-source-mto.js';
import { SHEET_H, SHEET_W, detailCards, detailSheets, drawCompass, drawnDocument, gaSheets } from './plan-sheets.js';
import { makeSvgPen } from './plan-sheet-pen.js';
import { drawScene, elevationScene, levelBands, planScene } from './plan-source-views.js';

const counted = values => { const n = new Map(); for (const v of values) n.set(v, (n.get(v) || 0) + 1); return [...n].map(([v, k]) => `${v} (${k})`).join(', '); };
/** What a loaded file itself says about each of the six choices. */
const stated = {
  H1: doc => `beam lines are the ${counted(doc.beams.map(b => String(b.localFrame?.insertionPoint || 'CENTROID').toLowerCase().replace(/-/g, ' '))) || 'model has no beams'}`,
  H2: doc => (doc.trays.length ? `${doc.Connections.filter(c => doc.trays.some(t => t.id === c.supportedComponentId)).length} tray clip(s)` : 'no cable tray'),
  H3: doc => (doc.trays.length ? 'no stubs added' : 'no cable tray'),
  H4: doc => (doc.Header.datumContract?.zZeroMeaning ? `Z=0 is ${doc.Header.datumContract.zZeroMeaning}` : 'the meaning of Z=0 is not stated'),
  H5: doc => counted(doc.columns.map(c => { const w = c.localFrame?.webPlaneAxis; return !w ? 'direction not stated' : Math.abs(w[0]) > 0.99 ? 'web along X' : Math.abs(w[1]) > 0.99 ? 'web along Y' : 'web at an angle'; })) || 'no columns',
  H6: doc => counted(boundDetails(doc).filter(b => b.use !== 'tray').map(b => b.id || 'no detail named')) || 'no connections stated',
};
export function getOptText(state, hId, doc = null) {
  const d = state.decisions[hId], source = state.sample === 'uploaded' && doc;
  if (source && explicitChoice(state, hId) === FROM_SOURCE) return `As in the loaded file: ${stated[hId](doc)}`;
  return (d.options.find(o => o.v === d.value) || d.options[0]).txt;
}

export const getDetailCards = (state, meta, mto, loadedDoc = null) => detailCards(state, meta, mto, loadedDoc);

const VIEW = { w: 272, h: 136 }, clip = (t, n) => (String(t).length > n ? `${String(t).slice(0, n - 1)}…` : String(t));
function renderLoadedSection(state, meta, loadedDoc) {
  const doc = drawnDocument(state, meta, loadedDoc), pen = makeSvgPen(VIEW.w, VIEW.h), grid = /^X:(\d+)$/.exec(state.activeArchetype), line = grid && (doc.GridSystem.xGrids || [])[Number(grid[1])];
  pen.text(5, 129, clip(`MODEL CROSS-SECTION${line ? ` ON GRID ${line.label}` : ' (all members)'}: ${loadedDoc.sourceFilename} (${loadedDoc.detectedMajor})`, 110), 9.5, '#0f2238', 'left', true);
  pen.text(5, 124.6, clip(`Columns: ${meta.p.colSec} | Beams: ${meta.p.beamSec} | ${meta.p.grade} | Click a column (H5) or a tray (H2) to change it`, 150), 7.5, '#64748b');
  const at = drawScene(pen, elevationScene(doc, 'y', line ? Number(line.coordMm) : null), { x: 24, y: 24, w: 224, h: 92 }, { spots: { column: 'H5', tray: 'H2' }, pt: 7 });
  pen.spot({ hold: 'H4' }, () => {
    pen.line(at.x0 - 8, at.y0 - 11, at.x1 + 8, at.y0 - 11, '#0f2238', 0.8);
    pen.text(VIEW.w / 2, 5, clip(`H4 DATUM: ${getOptText(state, 'H4', loadedDoc)} | Origin E:${meta.originE} N:${meta.originN} EL:${meta.originEL}`, 130), 7.5, state.decisions.H4.confirmed ? '#15803d' : '#64748b', 'center', true);
  });
  return pen.output();
}
function renderLoadedPlan(state, meta, loadedDoc) {
  const doc = drawnDocument(state, meta, loadedDoc), pen = makeSvgPen(VIEW.w, VIEW.h), bands = levelBands(meta.s.levels), band = bands.find(l => l.id === state.activeLevel) || bands[0], sc = planScene(doc, band), n = kind => sc.items.filter(i => i.kind === kind).length;
  pen.text(5, 129, clip(`MODEL PLAN: ${loadedDoc.sourceFilename} (${loadedDoc.detectedMajor}) | ${band.label}`, 110), 9.5, '#0f2238', 'left', true);
  pen.text(5, 124.6, `${n('column')} columns, ${n('beam')} beams, ${n('tray')} trays, ${n('pipe')} piping items at this level`, 7.5, '#64748b');
  drawScene(pen, sc, { x: 24, y: 18, w: 216, h: 98 }, { spots: { column: 'H5', tray: 'H3' }, pt: 7 });
  pen.spot({ action: 'compass' }, () => drawCompass(pen, 260, 121, meta.plantNorthDeg));
  return pen.output();
}

export function renderBentSvg(state, meta, loadedDoc = null) {
  if (state.sample === 'uploaded' && loadedDoc) return renderLoadedSection(state, meta, loadedDoc);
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
  if (state.sample === 'uploaded' && loadedDoc) return renderLoadedPlan(state, meta, loadedDoc);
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
    <g class="hotspot" data-action="compass" transform="translate(736,52)"><circle cx="0" cy="0" r="18" fill="#fff" stroke="#0f2238" stroke-width="1.2"/><g transform="rotate(${meta.plantNorthDeg})"><polygon points="0,-12 -4,4 0,1 4,4" fill="#0f2238"/><text x="0" y="12" font-size="7.5" font-weight="700" text-anchor="middle">N</text></g><text x="0" y="27" fill="#64748b" font-size="8" text-anchor="middle">PN ${meta.plantNorthDeg}&deg;</text></g>
    <text x="55" y="356" fill="#64748b" font-size="9.5">Active Axis: ${webX ? 'Col Web || X' : 'Col Web || Y'} | Code: ${escHtml(p.code)}</text></svg>`;
}

/** The A3 set as web pages: the same drawings as the PDF, with the quantity list as a table that can be read and copied. */
export function renderThreeSheetA3Html(state, meta, mto, loadedDoc = null) {
  const drawn = [...gaSheets(state, meta, mto, loadedDoc), ...detailSheets(state, meta, mto, loadedDoc)].map(sheet => { const pen = makeSvgPen(SHEET_W, SHEET_H); sheet.draw(pen); return `<div class="cad-sheet">${pen.output()}</div>`; });
  const holds = planHoldRegister(state, loadedDoc, mto), num = new Set(['qty', 'lv', 'mass']);
  const table = (head, body) => `<table class="mto-tbl"><thead><tr>${head.map(([t, n]) => `<th${n ? ' class="num"' : ''}>${t}</th>`).join('')}</tr></thead><tbody>${body}</tbody></table>`;
  const rows = mto.rows.map(r => `<tr class="${escHtml(r.cls)}">${['cat', 'scope', 'size', 'qty', 'unit', 'lv', 'mass', 'basis'].map(k => `<td${num.has(k) ? ' class="num"' : ''}>${escHtml(r[k])}</td>`).join('')}</tr>`).join('');
  const ledger = holds.map(h => `<tr class="${h.open ? 'warn' : ''}"><td><strong>${escHtml(h.id)}</strong></td><td>${escHtml(h.category)}</td><td>${escHtml(h.status)}</td><td>${escHtml(h.text)}</td></tr>`).join('');
  return `${drawn.join('')}<div class="sht3-page"><div class="sht3-hdr"><div><h2>${escHtml(meta.projectId)} — QUANTITIES &amp; HOLD LEDGER</h2><div class="sub">SHT-03 | A3 | ${escHtml(meta.modelId)} | ${escHtml(meta.p.code)} | Ref: ${escHtml(meta.calcRef)}</div></div><div class="draft">GROSS STEEL: ${mto.mGross.toFixed(3)} kg | ${holds.filter(h => h.open).length} OPEN HOLDS</div></div>${table([['Category'], ['Scope'], ['Size / Material'], ['Qty', 1], ['Unit'], ['Len / Vol', 1], ['Mass kg', 1], ['Status / Basis']], rows)}${table([['ID'], ['Category'], ['Status'], ['Description']], ledger)}</div>`;
}
