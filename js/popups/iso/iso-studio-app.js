// Interactive controller for 3D ISO Studio v7 popup window (zero global document dependency).
import { DEFAULT_COMP_COLORS, applyDwfXmlMetadataToScene, captureEditorSelectionToIsoScene, parseDxfTextToScene } from './iso-scene-ingest.js';
import { extractDwfArchive, parseW3dToScene } from './iso-dwf-reader.js';
import { DEFAULT_PAGE_STYLE, ISO_ELEV_DEG, scoreCamera, snapNearestZeroClash, wrapAngle180 } from './iso-hlr-math.js';
import { deriveContinuations, findBestSplitJunction } from './iso-annotations.js';
import { buildActiveSheetMtoCsv, buildActiveSheetSvg, buildMultiSheetPdfBytes, buildPlanJsonObject, getPaperDims, getSheetStyle, makeCanvasTarget, renderSheetToTarget } from './iso-layout-export.js';
import { escHtml } from '../shared/popup-dialog-host.js';

const rgbToHex = rgb => '#' + rgb.map(v => Math.max(0, Math.min(255, v)).toString(16).padStart(2, '0')).join('');

export function createInitialIsoState() {
  return {
    viewMode: 'single', tool: 'rot1axis', hlrMode: 'hlr', paperSize: 'A3', paperOrient: 'landscape',
    tbTitle: '3D ANNOTATED PIPING ISOMETRIC', tbDwgNo: 'ISO-MODEL-3D', tbRev: '0', tbSpec: 'NOT STATED', tbDate: 'ISSUE STATIC',
    plotMode: 'color', lwPipe: 0.32, lwValve: 0.38, lwSupp: 0.24, lwGhost: 0.14,
    optNorthArrow: true, optScaleBar: true, optLegend: true, optZones: true,
    globalDefaults: JSON.parse(JSON.stringify(DEFAULT_PAGE_STYLE)),
    sheets: [], activeIdx: 0, lineVisible: {}, compVisible: {}, compColors: {},
  };
}

export function mountIsoStudioApp(doc, { initialScene = null, initialPlan = null, editorBridge = null } = {}) {
  const win = doc.defaultView || globalThis;
  const $ = id => doc.getElementById(id);
  const hlrCache = new Map(), heatmapCache = new Map();
  const state = createInitialIsoState();
  let scene = null, lastLayout = null, lastPxPerMm = 2.0, isRotDragging = false, pendingDwfXml = null;
  let drag = false, dragMode = '', sx = 0, sy = 0, oPx = 0, oPy = 0, oAng = 0, activeLblDrag = null, cropDrag = null;

  const setSheetOverride = (k, v) => { const s = state.sheets[state.activeIdx]; if (!s) return; if (!s.overrides) s.overrides = {}; s.overrides[k] = v; };
  const downloadBlob = (bytesOrText, name, mime) => {
    const blob = new Blob([bytesOrText], { type: mime }), url = URL.createObjectURL(blob), a = doc.createElement('a');
    a.href = url; a.download = name; doc.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  };

  const showErr = (msg, note = false) => {
    const t = $('isoErrorToast'), m = $('isoErrorMsg');
    if (t && m) { m.textContent = String(msg); t.classList.add('show'); t.classList.toggle('note', note); }
  };
  const clearErr = () => $('isoErrorToast')?.classList.remove('show');
  if ($('isoDismissErr')) $('isoDismissErr').onclick = clearErr;

  function buildLayerControls() {
    const box = $('layerControls'); if (!box || !scene) return;
    box.innerHTML = '<div style="font-size:10px;font-weight:700;color:var(--muted)">LINES</div>' +
      scene.lines.map(l => `<label class="chk"><input type="checkbox" data-line="${escHtml(l)}" ${state.lineVisible[l] ? 'checked' : ''}/> ${escHtml(l)}</label>`).join('') +
      '<div class="subhead">COMPONENTS</div>' +
      scene.comps.map(c => `<div class="layer-row"><input type="checkbox" data-comp="${escHtml(c)}" ${state.compVisible[c] ? 'checked' : ''}/><span>${escHtml(c)}</span><input type="color" data-col="${escHtml(c)}" value="${escHtml(state.compColors[c])}"/></div>`).join('');
    box.querySelectorAll('input[data-line]').forEach(el => { el.onchange = () => { state.lineVisible[el.dataset.line] = el.checked; renderActiveView(); }; });
    box.querySelectorAll('input[data-comp]').forEach(el => { el.onchange = () => { state.compVisible[el.dataset.comp] = el.checked; renderActiveView(); }; });
    box.querySelectorAll('input[data-col]').forEach(el => { el.oninput = () => { state.compColors[el.dataset.col] = el.value; renderActiveView(); }; });
  }

  function populateSplitJunctions(sheet) {
    const sel = $('splitJunctionSelect'); if (!sel || !scene) return;
    const idSet = sheet?.includeIds ? new Set(sheet.includeIds) : null;
    const opts = [];
    for (const inst of scene.instances) {
      if (idSet && !idSet.has(inst.id)) continue;
      if (['TEE', 'REDUCER', 'VALVE', 'ELBOW'].includes(inst.comp)) opts.push(`<option value="${inst.id}">${escHtml(inst.line)} — ${escHtml(inst.comp)} (${escHtml(inst.meta.ComponentId || inst.id)})</option>`);
    }
    sel.innerHTML = opts.join('') || '<option value="">No junction</option>';
  }

  function drawClashHeatmap(sheet) {
    const cv = $('heatmapCanvas'); if (!cv || !scene) return;
    const ctx = cv.getContext('2d'), st = getSheetStyle(state, sheet);
    const key = `${st.rotAxis}|${Number(st.elevDeg).toFixed(1)}|${sheet?.id}|${(sheet?.includeIds || []).length}`;
    let bars = heatmapCache.get(key);
    if (!bars) {
      bars = []; for (let a = -180; a < 180; a += 6) bars.push(scoreCamera(scene, a, st.elevDeg, st.rotAxis, sheet?.includeIds));
      heatmapCache.set(key, bars);
    }
    const w = cv.width, h = cv.height, bw = w / bars.length;
    ctx.clearRect(0, 0, w, h);
    bars.forEach((b, i) => {
      ctx.fillStyle = b.hardCount === 0 ? '#16a34a' : (b.hardCount <= 2 ? '#f59e0b' : '#dc2626');
      ctx.fillRect(i * bw, 0, Math.ceil(bw), h);
    });
    const xCur = ((st.rotAngleDeg + 180) / 360) * w;
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(xCur, 0); ctx.lineTo(xCur, h); ctx.stroke();
  }

  function syncSidebarFromSheet() {
    const s = state.sheets[state.activeIdx]; if (!s) return;
    const st = getSheetStyle(state, s), ovCount = Object.keys(s.overrides || {}).length;
    $('activeScopeBanner').textContent = `Editing: Sheet ${state.activeIdx + 1} — ${s.title}`;
    $('overrideCountBadge').textContent = ovCount ? `${ovCount} override(s)` : 'Defaults';
    $('camRotAxis').value = st.rotAxis;
    $('camRotAngle').value = st.rotAngleDeg; $('rotAngleVal').textContent = `${Math.round(st.rotAngleDeg)}°`;
    $('optLockIsoElev').checked = !!st.lockIsoElev; $('elevWrap').style.display = st.lockIsoElev ? 'none' : 'block';
    $('camElev').value = st.elevDeg; $('elevVal').textContent = `${Number(st.elevDeg).toFixed(1)}°`;
    $('supportScale').value = st.supportScale; $('suppScaleVal').textContent = `${Number(st.supportScale).toFixed(1)}×`;
    const isSolid = st.pipeRepMode === 'solid_line';
    $('btnRepSolid').classList.toggle('primary', isSolid); $('btnRepProfile').classList.toggle('primary', !isSolid);
    $('solidLineOpts').style.display = isSolid ? 'block' : 'none';
    $('solidLineWidthMm').value = st.solidLineWidthMm ?? 0.85; $('solidLwVal').textContent = `${Number(st.solidLineWidthMm ?? 0.85).toFixed(2)} mm`;
    $('fittingSymScale').value = st.fittingSymScale ?? 1; $('fitSymScaleVal').textContent = `${Number(st.fittingSymScale ?? 1).toFixed(2)}×`;
    $('optShowWeldDots').checked = st.showWeldDots !== false;
    $('ghostExtentPct').value = st.ghostExtentPct ?? 25; $('ghostPctVal').textContent = `${Math.round(st.ghostExtentPct ?? 25)}%`;
    $('optGhostShowSupp').checked = !!st.ghostShowSupports; $('optGhostDashed').checked = !!st.ghostDashed;
    $('optDimMode').value = st.dimMode; $('optDimTerminator').value = st.dimTerminator;
    $('dimFontSizeMm').value = st.dimFontSizeMm; $('dimFontVal').textContent = `${Number(st.dimFontSizeMm).toFixed(2)} mm`;
    $('lineTemplate').value = st.lineTemplate; $('suppTemplate').value = st.suppTemplate;
    $('optShowLineLbl').checked = !!st.showLineLabels; $('optShowSuppLbl').checked = !!st.showSuppLabels;
    $('optShowFitLbl').checked = !!st.showFitLabels; $('optShowContLbl').checked = !!st.showContLabels;
    $('suppFontSizeMm').value = st.suppFontSizeMm; $('suppFontVal').textContent = `${Number(st.suppFontSizeMm).toFixed(2)} mm`;
    $('annoScale').value = st.annoScale; $('annoScaleVal').textContent = `${Number(st.annoScale).toFixed(2)}×`;
    $('mtoPos').value = st.mtoPos; $('scaleMode').value = String(st.scaleMode);
    $('optMtoGrpSupp').checked = !!st.mtoGroupSupports; $('optMtoSplitFE').checked = !!st.mtoSplitFabErect;
    $('paperSize').value = state.paperSize; $('plotMode').value = state.plotMode;
    $('tbDwgNo').value = state.tbDwgNo; $('tbTitle').value = state.tbTitle;
    populateSplitJunctions(s);
    drawClashHeatmap(s);
  }

  function renderSheetTabs() {
    const bar = $('sheetTabs'); if (!bar) return;
    bar.innerHTML = '';
    state.sheets.forEach((s, idx) => {
      const st = getSheetStyle(state, s), sc = scene ? scoreCamera(scene, st.rotAngleDeg, st.elevDeg, st.rotAxis, s.includeIds) : { hardCount: 0 };
      const el = doc.createElement('div'); el.className = `sheet-tab ${idx === state.activeIdx ? 'active' : ''}`;
      el.innerHTML = `<div class="st-top"><span>SHT ${idx + 1}</span><span>${Math.round(st.rotAngleDeg)}° | ${sc.hardCount === 0 ? '0 clash' : sc.hardCount + ' clash'}</span></div><div class="st-sub">${escHtml(s.title)}</div><div class="st-meta">${s.includeIds ? s.includeIds.length + ' parts' : 'All'}</div>`;
      el.onclick = () => { state.activeIdx = idx; syncSidebarFromSheet(); renderSheetTabs(); renderActiveView(); };
      bar.appendChild(el);
    });
  }

  function renderSingleCanvas() {
    if (!scene || !state.sheets.length) return;
    const wrap = $('canvasWrap'), cv = $('preview'), paper = getPaperDims(state), s = state.sheets[state.activeIdx];
    const maxW = Math.max(240, wrap.clientWidth - 24), maxH = Math.max(180, wrap.clientHeight - 24);
    const cssScale = Math.min(maxW / paper.w, maxH / paper.h), dpr = win.devicePixelRatio || 1;
    cv.style.width = `${Math.round(paper.w * cssScale)}px`; cv.style.height = `${Math.round(paper.h * cssScale)}px`;
    cv.width = Math.round(paper.w * cssScale * dpr); cv.height = Math.round(paper.h * cssScale * dpr);
    lastPxPerMm = cssScale;
    const ctx = cv.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    lastLayout = renderSheetToTarget(scene, hlrCache, state, s, state.activeIdx, state.sheets.length, makeCanvasTarget(ctx, paper, cssScale), false, isRotDragging);
    const cl = lastLayout.clash3d.hardCount + lastLayout.anno.clashCount;
    const pill = $('clashHeaderPill'); pill.textContent = `3D:${lastLayout.clash3d.hardCount} | Hard:${cl} (${lastLayout.anno.stageUsed})`;
    pill.className = `clash-pill ${cl === 0 ? 'ok' : 'warn'}`;
    $('sheetStatsBar').textContent = `Sheet ${state.activeIdx + 1}/${state.sheets.length} | Scale 1:${Math.round(lastLayout.effScale)} | Placed ${lastLayout.anno.placedCallouts.length} tags, ${lastLayout.anno.placedDims.length} dims`;
    if (cropDrag) {
      ctx.save(); ctx.strokeStyle = '#0284c7'; ctx.lineWidth = 2; ctx.setLineDash([5, 3]);
      ctx.strokeRect(cropDrag.x1, cropDrag.y1, cropDrag.x2 - cropDrag.x1, cropDrag.y2 - cropDrag.y1); ctx.restore();
    }
  }

  function renderGridPreview() {
    if (!scene) return;
    const wrap = $('gridWrap'), paper = getPaperDims(state); wrap.innerHTML = '';
    state.sheets.forEach((s, idx) => {
      const card = doc.createElement('div'); card.className = `grid-card ${idx === state.activeIdx ? 'active' : ''}`;
      card.innerHTML = `<div class="grid-card-head"><span>SHT ${idx + 1}: ${escHtml(s.title)}</span><span style="color:var(--muted)">${Math.round(getSheetStyle(state, s).rotAngleDeg)}°</span></div><div class="grid-card-body"></div>`;
      const cv = doc.createElement('canvas'), px = 0.85; cv.width = Math.round(paper.w * px); cv.height = Math.round(paper.h * px);
      renderSheetToTarget(scene, hlrCache, state, s, idx, state.sheets.length, makeCanvasTarget(cv.getContext('2d'), paper, px), true);
      card.querySelector('.grid-card-body').appendChild(cv);
      card.onclick = () => { state.activeIdx = idx; state.viewMode = 'single'; syncViewMode(); syncSidebarFromSheet(); renderSheetTabs(); renderActiveView(); };
      wrap.appendChild(card);
    });
  }

  function syncViewMode() {
    const single = state.viewMode === 'single';
    $('canvasWrap').style.display = single ? 'flex' : 'none'; $('gridWrap').classList.toggle('show', !single);
    $('viewSingleBtn').classList.toggle('primary', single); $('viewGridBtn').classList.toggle('primary', !single);
  }
  function renderActiveView() { if (state.viewMode === 'single') renderSingleCanvas(); else renderGridPreview(); }

  function applyPreset(kind) {
    if (!scene) return;
    ['presetSplit5', 'presetPerLine4', 'presetSingle'].forEach(id => $(id)?.classList.remove('primary'));
    const up = scene.upAxisAuto || 'Y', base = snapNearestZeroClash(scene, -135, ISO_ELEV_DEG, up, null);
    state.globalDefaults.rotAxis = up; state.globalDefaults.rotAngleDeg = base.ang; state.globalDefaults.elevDeg = +ISO_ELEV_DEG.toFixed(3);
    const sheets = [];
    if (kind === 'single') {
      $('presetSingle')?.classList.add('primary');
      sheets.push({ id: 'sht_1', title: 'FULL ASSEMBLY', subtitle: 'ALL SELECTED / MODEL PARTS', focusLine: 'ALL', includeIds: null, overrides: { ghostOthers: false }, panX: 0, panY: 0, zoomMul: 1, labelOffsets: {}, continuations: [] });
    } else {
      $(kind === 'split5' ? 'presetSplit5' : 'presetPerLine4')?.classList.add('primary');
      sheets.push({ id: 'sht_1', title: 'KEY PLAN (ALL LINES)', subtitle: 'FULL ASSEMBLY 3D ISOMETRIC', focusLine: 'ALL', includeIds: null, overrides: { ghostOthers: false, ghostExtentPct: 0, dimMode: 'overall', mtoWidthMm: 146 }, panX: 0, panY: 0, zoomMul: 1, labelOffsets: {}, continuations: [] });
      for (const ln of scene.lines) {
        const ids = scene.instances.filter(x => x.line === ln).map(x => x.id);
        const sp = kind === 'split5' && ids.length > 18 ? findBestSplitJunction(scene, ids) : null;
        if (sp) {
          const c1 = snapNearestZeroClash(scene, base.ang, ISO_ELEV_DEG, up, sp.p1), c2 = snapNearestZeroClash(scene, base.ang, ISO_ELEV_DEG, up, sp.p2);
          sheets.push({ id: `sht_${sheets.length + 1}`, title: `${ln} (PART 1/2)`, subtitle: `LINE ${ln} PART 1`, focusLine: ln, includeIds: sp.p1, overrides: { rotAngleDeg: c1.ang }, panX: 0, panY: 0, zoomMul: 1, labelOffsets: {}, continuations: [] });
          sheets.push({ id: `sht_${sheets.length + 1}`, title: `${ln} (PART 2/2)`, subtitle: `LINE ${ln} PART 2`, focusLine: ln, includeIds: sp.p2, overrides: { rotAngleDeg: c2.ang }, panX: 0, panY: 0, zoomMul: 1, labelOffsets: {}, continuations: [] });
        } else {
          const cl = snapNearestZeroClash(scene, base.ang, ISO_ELEV_DEG, up, ids);
          sheets.push({ id: `sht_${sheets.length + 1}`, title: `LINE ${ln}`, subtitle: `LINE ${ln} — 3D ISOMETRIC DETAIL`, focusLine: ln, includeIds: ids, overrides: { rotAngleDeg: cl.ang }, panX: 0, panY: 0, zoomMul: 1, labelOffsets: {}, continuations: [] });
        }
      }
      deriveContinuations(scene, sheets);
    }
    state.sheets = sheets; state.activeIdx = 0; syncSidebarFromSheet(); renderSheetTabs(); renderActiveView();
  }

  function applyLoadedPlan(plan) {
    if (plan.paper) { state.paperSize = plan.paper.size || 'A3'; state.paperOrient = plan.paper.orient || 'landscape'; }
    if (plan.titleBlock) { state.tbTitle = plan.titleBlock.title || state.tbTitle; state.tbDwgNo = plan.titleBlock.dwgNo || state.tbDwgNo; state.tbRev = plan.titleBlock.rev || '0'; state.tbSpec = plan.titleBlock.spec || state.tbSpec; }
    state.globalDefaults = Object.assign(JSON.parse(JSON.stringify(DEFAULT_PAGE_STYLE)), plan.globalDefaults || {});
    state.sheets = (plan.sheets || []).map((s, i) => Object.assign({ id: `sht_${i + 1}`, title: `SHEET ${i + 1}`, subtitle: '3D ISOMETRIC', focusLine: 'ALL', includeIds: null, overrides: {}, panX: 0, panY: 0, zoomMul: 1, labelOffsets: {}, continuations: [] }, s));
    if (scene) deriveContinuations(scene, state.sheets);
    state.activeIdx = 0; syncSidebarFromSheet(); renderSheetTabs(); renderActiveView();
  }

  function loadScene(nextScene, plan = null) {
    scene = nextScene; hlrCache.clear(); heatmapCache.clear();
    state.lineVisible = {}; scene.lines.forEach(l => { state.lineVisible[l] = true; });
    state.compVisible = {}; state.compColors = {};
    scene.comps.forEach(c => { const f = scene.instances.find(x => x.comp === c); state.compVisible[c] = true; state.compColors[c] = rgbToHex(f ? f.color : (DEFAULT_COMP_COLORS[c] || [46, 125, 199])); });
    state.tbDwgNo = `ISO-${scene.title.slice(0, 14).toUpperCase()}-3D`;
    $('modelBadge').textContent = scene.title;
    $('statsPill').textContent = `${scene.instances.length} Parts | ${scene.lines.length} Lines`;
    buildLayerControls();
    if (plan?.sheets?.length) applyLoadedPlan(plan);
    else applyPreset(scene.lines.length > 1 || scene.instances.length > 18 ? 'split5' : 'single');
  }

  // Accordion & Tool Bindings
  doc.querySelectorAll('.sec-head').forEach(el => { el.onclick = () => { const b = el.nextElementSibling; b.classList.toggle('collapsed'); el.lastElementChild.textContent = b.classList.contains('collapsed') ? '▸' : '▾'; }; });
  const setTool = t => {
    state.tool = t;
    [['rot1axis', 'toolRot1Btn'], ['pan', 'toolPanBtn'], ['dragLbl', 'toolDragLblBtn'], ['crop', 'toolCropBtn']].forEach(([k, id]) => $(id)?.classList.toggle('primary', t === k));
    $('preview').classList.toggle('rot1axis', t === 'rot1axis');
  };
  $('toolRot1Btn').onclick = () => setTool('rot1axis'); $('toolPanBtn').onclick = () => setTool('pan');
  $('toolDragLblBtn').onclick = () => setTool('dragLbl'); $('toolCropBtn').onclick = () => setTool('crop');
  $('viewSingleBtn').onclick = () => { state.viewMode = 'single'; syncViewMode(); renderActiveView(); };
  $('viewGridBtn').onclick = () => { state.viewMode = 'grid'; syncViewMode(); renderActiveView(); };
  $('btnResetView').onclick = () => { const s = state.sheets[state.activeIdx]; if (!s) return; s.panX = 0; s.panY = 0; s.zoomMul = 1; s.crop = null; renderSingleCanvas(); };

  const bindRange = (id, key, valId, fmt) => {
    $(id).oninput = e => { const v = parseFloat(e.target.value); setSheetOverride(key, v); if (valId) $(valId).textContent = fmt(v); if (key === 'rotAngleDeg' || key === 'elevDeg') drawClashHeatmap(state.sheets[state.activeIdx]); renderActiveView(); };
  };
  bindRange('camRotAngle', 'rotAngleDeg', 'rotAngleVal', v => `${Math.round(v)}°`);
  bindRange('camElev', 'elevDeg', 'elevVal', v => `${v.toFixed(1)}°`);
  bindRange('supportScale', 'supportScale', 'suppScaleVal', v => `${v.toFixed(1)}×`);
  bindRange('solidLineWidthMm', 'solidLineWidthMm', 'solidLwVal', v => `${v.toFixed(2)} mm`);
  bindRange('fittingSymScale', 'fittingSymScale', 'fitSymScaleVal', v => `${v.toFixed(2)}×`);
  bindRange('ghostExtentPct', 'ghostExtentPct', 'ghostPctVal', v => `${Math.round(v)}%`);
  bindRange('dimFontSizeMm', 'dimFontSizeMm', 'dimFontVal', v => `${v.toFixed(2)} mm`);
  bindRange('suppFontSizeMm', 'suppFontSizeMm', 'suppFontVal', v => `${v.toFixed(2)} mm`);
  bindRange('annoScale', 'annoScale', 'annoScaleVal', v => `${v.toFixed(2)}×`);

  const setAngle = a => { const s = state.sheets[state.activeIdx]; if (!s) return; const w = wrapAngle180(a); setSheetOverride('rotAngleDeg', w); $('camRotAngle').value = w; $('rotAngleVal').textContent = `${Math.round(w)}°`; drawClashHeatmap(s); renderSheetTabs(); renderActiveView(); };
  $('qSW').onclick = () => setAngle(-135); $('qNW').onclick = () => setAngle(-45); $('qNE').onclick = () => setAngle(45); $('qSE').onclick = () => setAngle(135);
  $('btnNudgeLeft').onclick = () => setAngle(getSheetStyle(state, state.sheets[state.activeIdx]).rotAngleDeg - 15);
  $('btnNudgeRight').onclick = () => setAngle(getSheetStyle(state, state.sheets[state.activeIdx]).rotAngleDeg + 15);
  $('btnSnapZeroClash').onclick = () => { const s = state.sheets[state.activeIdx], st = getSheetStyle(state, s); if (!scene) return; setAngle(snapNearestZeroClash(scene, st.rotAngleDeg, st.elevDeg, st.rotAxis, s.includeIds).ang); };
  $('btnAutoOptPage').onclick = $('btnSnapZeroClash').onclick;
  $('btnApplyCamAll').onclick = () => { const st = getSheetStyle(state, state.sheets[state.activeIdx]); state.sheets.forEach(s => { if (!s.overrides) s.overrides = {}; s.overrides.rotAngleDeg = st.rotAngleDeg; s.overrides.rotAxis = st.rotAxis; }); renderSheetTabs(); renderActiveView(); };
  $('camRotAxis').onchange = e => { setSheetOverride('rotAxis', e.target.value); heatmapCache.clear(); syncSidebarFromSheet(); renderActiveView(); };
  $('hlrMode').onchange = e => { state.hlrMode = e.target.value; renderActiveView(); };
  $('optLockIsoElev').onchange = e => { setSheetOverride('lockIsoElev', e.target.checked); if (e.target.checked) setSheetOverride('elevDeg', +ISO_ELEV_DEG.toFixed(3)); syncSidebarFromSheet(); renderActiveView(); };
  $('btnPresetEnlarged').onclick = () => { setSheetOverride('supportScale', 1.5); setSheetOverride('suppFontSizeMm', 3.4); setSheetOverride('dimFontSizeMm', 3.5); syncSidebarFromSheet(); renderActiveView(); };
  $('btnPreset1xStd').onclick = () => { setSheetOverride('supportScale', 1.0); setSheetOverride('suppFontSizeMm', 2.6); setSheetOverride('dimFontSizeMm', 2.8); syncSidebarFromSheet(); renderActiveView(); };
  $('btnRepSolid').onclick = () => { setSheetOverride('pipeRepMode', 'solid_line'); syncSidebarFromSheet(); renderActiveView(); };
  $('btnRepProfile').onclick = () => { setSheetOverride('pipeRepMode', 'profile'); syncSidebarFromSheet(); renderActiveView(); };
  $('optShowWeldDots').onchange = e => { setSheetOverride('showWeldDots', e.target.checked); renderActiveView(); };
  $('optGhostShowSupp').onchange = e => { setSheetOverride('ghostShowSupports', e.target.checked); renderActiveView(); };
  $('optGhostDashed').onchange = e => { setSheetOverride('ghostDashed', e.target.checked); renderActiveView(); };
  $('optDimMode').onchange = e => { setSheetOverride('dimMode', e.target.value); renderActiveView(); };
  $('optDimTerminator').onchange = e => { setSheetOverride('dimTerminator', e.target.value); renderActiveView(); };
  $('lineTemplate').oninput = e => { setSheetOverride('lineTemplate', e.target.value); renderActiveView(); };
  $('suppTemplate').oninput = e => { setSheetOverride('suppTemplate', e.target.value); renderActiveView(); };
  $('optShowLineLbl').onchange = e => { setSheetOverride('showLineLabels', e.target.checked); renderActiveView(); };
  $('optShowSuppLbl').onchange = e => { setSheetOverride('showSuppLabels', e.target.checked); renderActiveView(); };
  $('optShowFitLbl').onchange = e => { setSheetOverride('showFitLabels', e.target.checked); renderActiveView(); };
  $('optShowContLbl').onchange = e => { setSheetOverride('showContLabels', e.target.checked); renderActiveView(); };
  $('mtoPos').onchange = e => { setSheetOverride('mtoPos', e.target.value); renderActiveView(); };
  $('scaleMode').onchange = e => { setSheetOverride('scaleMode', e.target.value); renderActiveView(); };
  $('optMtoGrpSupp').onchange = e => { setSheetOverride('mtoGroupSupports', e.target.checked); renderActiveView(); };
  $('optMtoSplitFE').onchange = e => { setSheetOverride('mtoSplitFabErect', e.target.checked); renderActiveView(); };
  $('paperSize').onchange = e => { state.paperSize = e.target.value; renderActiveView(); };
  $('plotMode').onchange = e => { state.plotMode = e.target.value; renderActiveView(); };
  $('tbDwgNo').oninput = e => { state.tbDwgNo = e.target.value; renderActiveView(); };
  $('tbTitle').oninput = e => { state.tbTitle = e.target.value; renderActiveView(); };
  $('presetSplit5').onclick = () => applyPreset('split5'); $('presetPerLine4').onclick = () => applyPreset('perline4'); $('presetSingle').onclick = () => applyPreset('single');
  $('btnApplyStyleAll').onclick = () => { const st = getSheetStyle(state, state.sheets[state.activeIdx]); Object.assign(state.globalDefaults, st); state.sheets.forEach(s => { const k = {}; if (s.overrides?.rotAngleDeg !== undefined) k.rotAngleDeg = s.overrides.rotAngleDeg; if (s.overrides?.rotAxis !== undefined) k.rotAxis = s.overrides.rotAxis; s.overrides = k; }); syncSidebarFromSheet(); renderActiveView(); };
  $('btnResetPageStyle').onclick = () => { const s = state.sheets[state.activeIdx]; if (s) s.overrides = {}; syncSidebarFromSheet(); renderActiveView(); };
  $('btnSplitHere').onclick = () => {
    const jid = parseInt($('splitJunctionSelect').value, 10), s = state.sheets[state.activeIdx];
    if (!Number.isInteger(jid) || !scene || !s) return;
    const ids = s.includeIds || scene.instances.map(x => x.id);
    const rem = new Set(ids); rem.delete(jid);
    const comps = [], vis = new Set();
    for (const st of Array.from(rem).sort((a, b) => a - b)) {
      if (vis.has(st)) continue;
      const q = [st], cc = []; vis.add(st);
      while (q.length) { const u = q.shift(); cc.push(u); for (const v of scene.adj[u]) if (rem.has(v) && !vis.has(v)) { vis.add(v); q.push(v); } }
      comps.push(cc);
    }
    if (comps.length < 2) return;
    const cloneSheetBase = src => ({
      ...src,
      overrides: structuredClone(src.overrides || {}),
      labelOffsets: structuredClone(src.labelOffsets || {}),
      continuations: [],
      crop: src.crop ? structuredClone(src.crop) : null,
    });
    const p1 = [...comps[0], jid].sort((a, b) => a - b), p2 = comps.slice(1).flat().sort((a, b) => a - b);
    state.sheets.splice(state.activeIdx, 1,
      { ...cloneSheetBase(s), id: `sht_${Date.now()}_a`, title: `${s.title} (1/2)`, includeIds: p1, panX: 0, panY: 0 },
      { ...cloneSheetBase(s), id: `sht_${Date.now()}_b`, title: `${s.title} (2/2)`, includeIds: p2, panX: 0, panY: 0 });
    deriveContinuations(scene, state.sheets); syncSidebarFromSheet(); renderSheetTabs(); renderActiveView();
  };
  $('btnMergeSheets').onclick = () => {
    if (state.sheets.length < 2) return;
    const idx = Math.min(state.activeIdx, state.sheets.length - 2), a = state.sheets[idx], b = state.sheets[idx + 1];
    const mIds = (a.includeIds && b.includeIds) ? Array.from(new Set([...a.includeIds, ...b.includeIds])).sort((x, y) => x - y) : null;
    state.sheets.splice(idx, 2, {
      ...a, title: `${a.focusLine} (MERGED)`, includeIds: mIds,
      overrides: structuredClone(a.overrides || {}), labelOffsets: structuredClone(a.labelOffsets || {}),
      continuations: [], crop: a.crop ? structuredClone(a.crop) : null,
    });
    state.activeIdx = idx; deriveContinuations(scene, state.sheets); syncSidebarFromSheet(); renderSheetTabs(); renderActiveView();
  };
  $('btnAddSheet').onclick = () => { state.sheets.push({ id: `sht_${Date.now()}`, title: `SHEET ${state.sheets.length + 1}`, subtitle: 'CUSTOM VIEW', focusLine: 'ALL', includeIds: null, overrides: {}, panX: 0, panY: 0, zoomMul: 1, labelOffsets: {}, continuations: [] }); state.activeIdx = state.sheets.length - 1; syncSidebarFromSheet(); renderSheetTabs(); renderActiveView(); };
  $('btnDupSheet').onclick = () => { const cp = JSON.parse(JSON.stringify(state.sheets[state.activeIdx])); cp.id = `sht_${Date.now()}`; cp.title += ' (COPY)'; state.sheets.splice(state.activeIdx + 1, 0, cp); state.activeIdx++; syncSidebarFromSheet(); renderSheetTabs(); renderActiveView(); };
  $('btnDelSheet').onclick = () => { if (state.sheets.length <= 1) return; state.sheets.splice(state.activeIdx, 1); state.activeIdx = Math.max(0, state.activeIdx - 1); syncSidebarFromSheet(); renderSheetTabs(); renderActiveView(); };

  // Canvas Pointer Interactions
  const cv = $('preview');
  $('heatmapCanvas').onclick = e => { const r = e.target.getBoundingClientRect(); setAngle(((e.clientX - r.left) / r.width) * 360 - 180); };
  cv.onmousedown = e => {
    const s = state.sheets[state.activeIdx]; if (!s || !lastLayout) return;
    drag = true; sx = e.clientX; sy = e.clientY; oPx = s.panX || 0; oPy = s.panY || 0; oAng = getSheetStyle(state, s).rotAngleDeg;
    dragMode = state.tool;
    if (dragMode === 'dragLbl') {
      const r = cv.getBoundingClientRect(), paper = getPaperDims(state), px = (e.clientX - r.left) / lastPxPerMm, py = paper.h - (e.clientY - r.top) / lastPxPerMm;
      const hit = lastLayout.anno.placedCallouts.find(pc => px >= pc.box[0] && px <= pc.box[2] && py >= pc.box[1] && py <= pc.box[3]);
      activeLblDrag = hit ? { keyId: hit.spec.keyId, cur: s.labelOffsets?.[hit.spec.keyId] || { dx: 0, dy: 0 } } : null;
      if (!activeLblDrag) drag = false;
    } else if (dragMode === 'crop') {
      const r = cv.getBoundingClientRect(); cropDrag = { x1: e.clientX - r.left, y1: e.clientY - r.top, x2: e.clientX - r.left, y2: e.clientY - r.top };
    } else if (dragMode === 'rot1axis') { isRotDragging = true; }
  };
  const onMouseMove = e => {
    if (!drag) return;
    const s = state.sheets[state.activeIdx];
    if (dragMode === 'dragLbl' && activeLblDrag) {
      if (!s.labelOffsets) s.labelOffsets = {};
      s.labelOffsets[activeLblDrag.keyId] = { dx: activeLblDrag.cur.dx + (e.clientX - sx) / lastPxPerMm, dy: activeLblDrag.cur.dy - (e.clientY - sy) / lastPxPerMm };
      renderSingleCanvas();
    } else if (dragMode === 'rot1axis') {
      setAngle(oAng - (e.clientX - sx) * 0.45);
    } else if (dragMode === 'crop' && cropDrag) {
      const r = cv.getBoundingClientRect(); cropDrag.x2 = e.clientX - r.left; cropDrag.y2 = e.clientY - r.top; renderSingleCanvas();
    } else if (dragMode === 'pan') {
      s.panX = oPx + (e.clientX - sx) / lastPxPerMm; s.panY = oPy - (e.clientY - sy) / lastPxPerMm; renderSingleCanvas();
    }
  };
  const onMouseUp = () => {
    if (!drag) return;
    drag = false; activeLblDrag = null;
    if (isRotDragging) { isRotDragging = false; renderSheetTabs(); renderSingleCanvas(); }
    if (dragMode === 'crop' && cropDrag && lastLayout) {
      if (Math.abs(cropDrag.x2 - cropDrag.x1) > 12 && Math.abs(cropDrag.y2 - cropDrag.y1) > 12) {
        const paper = getPaperDims(state), px1 = Math.min(cropDrag.x1, cropDrag.x2) / lastPxPerMm, px2 = Math.max(cropDrag.x1, cropDrag.x2) / lastPxPerMm;
        const py1 = paper.h - Math.max(cropDrag.y1, cropDrag.y2) / lastPxPerMm, py2 = paper.h - Math.min(cropDrag.y1, cropDrag.y2) / lastPxPerMm;
        const w1 = lastLayout.xform.p2w(px1, py1), w2 = lastLayout.xform.p2w(px2, py2);
        const par = state.sheets[state.activeIdx];
        state.sheets.push({ id: `sht_${Date.now()}`, title: `DETAIL (SHT ${state.activeIdx + 1})`, subtitle: 'ZOOMED DETAIL', focusLine: par.focusLine, includeIds: structuredClone(par.includeIds), overrides: structuredClone(par.overrides || {}), crop: { minX: Math.min(w1[0], w2[0]), maxX: Math.max(w1[0], w2[0]), minY: Math.min(w1[1], w2[1]), maxY: Math.max(w1[1], w2[1]) }, panX: 0, panY: 0, zoomMul: 1, labelOffsets: {}, continuations: [] });
        state.activeIdx = state.sheets.length - 1; setTool('rot1axis'); syncSidebarFromSheet(); renderSheetTabs();
      }
      cropDrag = null; renderActiveView();
    }
  };
  win.addEventListener('mousemove', onMouseMove);
  win.addEventListener('mouseup', onMouseUp);
  cv.addEventListener('wheel', e => { e.preventDefault(); const s = state.sheets[state.activeIdx]; if (!s) return; s.zoomMul = Math.max(0.2, Math.min(12, (s.zoomMul || 1) * (e.deltaY < 0 ? 1.15 : 1 / 1.15))); renderSingleCanvas(); }, { passive: false });

  // File Loaders, Editor Live Sync & Exporters
  const loadDwfOrXmlFile = async f => {
    clearErr();
    try {
      const { xmlText, w3dBytes } = await extractDwfArchive(f);
      if (w3dBytes && (!scene || !scene.instances.length)) {
        pendingDwfXml = null;
        loadScene(parseW3dToScene(w3dBytes, xmlText, f.name));
        $('statsPill').textContent = `${scene.instances.length} Parts (W3D+XML) | ${scene.lines.length} Lines`;
        return;
      }
      if (xmlText && scene && scene.instances.length) {
        const matched = applyDwfXmlMetadataToScene(scene, xmlText);
        if (matched > 0) {
          hlrCache.clear(); heatmapCache.clear();
          scene.lines.forEach(l => { if (!(l in state.lineVisible)) state.lineVisible[l] = true; });
          buildLayerControls(); syncSidebarFromSheet(); renderSheetTabs(); renderActiveView();
          $('statsPill').textContent = `${scene.instances.length} Parts | Enriched ${matched} from DWF/XML`;
          return;
        }
        if (w3dBytes) {
          pendingDwfXml = null;
          loadScene(parseW3dToScene(w3dBytes, xmlText, f.name));
          $('statsPill').textContent = `${scene.instances.length} Parts (W3D+XML) | ${scene.lines.length} Lines`;
          return;
        }
      }
      if (xmlText) {
        pendingDwfXml = xmlText;
        $('statsPill').textContent = `Queued ${f.name} metadata — load .DXF or sync the model to apply`;
        return;
      }
      showErr(`${f.name}: no 3D W3D or eModel XML found (2D ePlot DWF?)`);
    } catch (err) {
      showErr(`DWF/XML load error: ${err?.message || err}`);
    }
  };
  const loadDxfFile = async f => {
    clearErr();
    try {
      const next = parseDxfTextToScene(await f.text(), f.name);
      if (pendingDwfXml) { applyDwfXmlMetadataToScene(next, pendingDwfXml); pendingDwfXml = null; }
      loadScene(next);
      if (next.warnings.length) showErr(`${f.name}: ${next.warnings.join(' ')}`, true);
    } catch (err) {
      showErr(`DXF load error: ${err?.message || err}`);
    }
  };
  const loadPlanFile = async f => {
    clearErr();
    try {
      applyLoadedPlan(JSON.parse(await f.text()));
    } catch (err) {
      showErr(`Plan JSON error: ${err?.message || err}`);
    }
  };
  $('btnLoadDxf').onclick = () => $('dxfFileInput').click();
  $('btnLoadDwf').onclick = () => $('dwfFileInput').click();
  $('btnLoadPlan').onclick = () => $('planFileInput').click();
  $('dxfFileInput').onchange = async e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) await loadDxfFile(f); };
  $('dwfFileInput').onchange = async e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) await loadDwfOrXmlFile(f); };
  $('planFileInput').onchange = async e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) await loadPlanFile(f); };
  const syncFrom = async read => { clearErr(); try { if (read) loadScene(await read()); } catch (err) { showErr(`Sync error: ${err?.message || err}`); } };
  $('btnSyncSel').onclick = () => syncFrom(editorBridge?.syncSelection);
  $('btnSyncAll').onclick = () => syncFrom(editorBridge?.syncAll);
  if (!editorBridge) { $('btnSyncSel').style.display = 'none'; $('btnSyncAll').style.display = 'none'; }

  const dropEl = $('dropOverlay');
  const onDragOver = e => { e.preventDefault(); dropEl.classList.add('show'); };
  const onDragLeave = e => { if (e.target === dropEl) dropEl.classList.remove('show'); };
  const onDrop = async e => {
    e.preventDefault(); dropEl.classList.remove('show');
    for (const f of e.dataTransfer?.files || []) {
      const n = f.name.toLowerCase();
      if (n.endsWith('.dxf')) await loadDxfFile(f);
      else if (n.endsWith('.dwf') || n.endsWith('.xml')) await loadDwfOrXmlFile(f);
      else if (n.endsWith('.json')) await loadPlanFile(f);
      else showErr(`Unsupported file type: ${f.name}`);
    }
  };
  const onResize = () => renderActiveView();
  win.addEventListener('dragover', onDragOver);
  win.addEventListener('dragleave', onDragLeave);
  win.addEventListener('drop', onDrop);
  $('btnSavePlan').onclick = () => { if (scene) downloadBlob(JSON.stringify(buildPlanJsonObject(scene, state), null, 2), `${scene.title}_sheet_plan_v7.json`, 'application/json'); };
  $('btnExportCsv').onclick = () => { if (scene) downloadBlob(buildActiveSheetMtoCsv(scene, state), `${scene.title}_MTO_SHT${String(state.activeIdx + 1).padStart(2, '0')}.csv`, 'text/csv;charset=utf-8'); };
  $('btnExportSvg').onclick = () => { if (scene) downloadBlob(buildActiveSheetSvg(scene, hlrCache, state), `${state.tbDwgNo.replace(/[^A-Za-z0-9_-]/g, '')}_SHT${String(state.activeIdx + 1).padStart(2, '0')}.svg`, 'image/svg+xml'); };
  $('btnExportPdf').onclick = () => { if (scene) downloadBlob(buildMultiSheetPdfBytes(scene, hlrCache, state), `${state.tbDwgNo.replace(/[^A-Za-z0-9_-]/g, '')}_Annotated_${state.sheets.length}Shts-v7.pdf`, 'application/pdf'); };
  win.addEventListener('resize', onResize);

  const dispose = () => {
    win.removeEventListener('mousemove', onMouseMove);
    win.removeEventListener('mouseup', onMouseUp);
    win.removeEventListener('dragover', onDragOver);
    win.removeEventListener('dragleave', onDragLeave);
    win.removeEventListener('drop', onDrop);
    win.removeEventListener('resize', onResize);
  };

  if (initialScene) loadScene(initialScene, initialPlan);
  return { loadScene, applyLoadedPlan, getState: () => state, dispose, exportPdf: () => buildMultiSheetPdfBytes(scene, hlrCache, state), exportSvg: () => buildActiveSheetSvg(scene, hlrCache, state), exportCsv: () => buildActiveSheetMtoCsv(scene, state) };
}
