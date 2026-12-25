// Interactive controller for UXML Plan Drawing Studio (uxml-topology-v1 & v2.1 + 2.5D Editor sync).
import { SAMPLES, computeDynamicPlanMTO, getPlanMeta, makeInitialPlanState } from './plan-mto-engine.js';
import { getOptText, renderBentSvg, renderPlanSvg, renderThreeSheetA3Html } from './plan-svg-sheets.js';
import { buildPlanMtoCsv, buildPlanPdfBytes } from './plan-export-writers.js';
import { parseUxmlToPlanDocument, serializePlanDocToFullUxmlV21 } from './uxml-universal-parser.js';

export function mountPlanStudioApp(doc, { initialUxmlText = null, initialFileName = 'model.uxml', editorBridge = null } = {}) {
  const win = doc.defaultView || globalThis;
  const $ = id => doc.getElementById(id);
  let state = makeInitialPlanState();
  let loadedDoc = null;

  const downloadBlob = (bytesOrText, name, mime) => {
    const blob = new Blob([bytesOrText], { type: mime }), url = URL.createObjectURL(blob), a = doc.createElement('a');
    a.href = url; a.download = name; doc.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  };

  function cycleHold(hId) {
    const d = state.decisions[hId]; if (!d) return;
    const idx = d.options.findIndex(o => o.v === d.value);
    d.value = d.options[(idx + 1) % d.options.length].v;
    d.confirmed = true;
    state.focusedHold = hId;
    renderAll();
  }

  function loadUxmlText(xmlText, fileName = 'uploaded.uxml') {
    loadedDoc = parseUxmlToPlanDocument(xmlText, fileName);
    state.sample = 'uploaded';
    state.activeLevel = getPlanMeta(state, loadedDoc).s.levels[0]?.id || 'LVL-1';
    state.activeZone = 'Z1';
    state.activeArchetype = 'BENT-UXML';
    const upBtn = $('sampleUploadedBtn');
    if (upBtn) { upBtn.style.display = 'inline-block'; upBtn.textContent = `${loadedDoc.detectedMajor.toUpperCase()} · ${fileName.slice(0, 18)}`; }
    doc.querySelectorAll('#sampleSwitch button').forEach(x => x.classList.toggle('active', x.dataset.sample === 'uploaded'));
    const sv = $('schemaVersionBadge');
    sv.textContent = loadedDoc.detectedMajor === 'v1' ? `UXML v1 -> v2.1 Upgraded` : `UXML v2.1 Native`;
    sv.className = `pill-badge ${loadedDoc.validation?.ok ? 'badge-ok' : 'badge-warn'}`;
    const rg = $('ruleGateBadge');
    rg.textContent = loadedDoc.validation?.ok ? 'Rules 1–5 PASS | 0 Blockers' : `${loadedDoc.validation.errors.length} Rule Warn(s) | 0 Blockers`;
    rg.className = `pill-badge ${loadedDoc.validation?.ok ? 'badge-ok' : 'badge-warn'}`;
    const statusMsg = [...(loadedDoc.warnings || []), ...(loadedDoc.validation?.errors || [])].join(' | ') || `Loaded ${fileName} (${loadedDoc.schemaVersion})`;
    $('planFooterStatus').textContent = statusMsg;
    renderAll();
  }

  function renderAll() {
    const meta = getPlanMeta(state, loadedDoc), s = meta.s;
    const mto = computeDynamicPlanMTO(state, loadedDoc);
    $('kpiRolled').textContent = `${mto.rolledMass.toFixed(3)} kg`;
    $('kpiPlates').textContent = `${mto.mPl.toFixed(3)} kg`;
    $('kpiGross').textContent = `${mto.mGross.toFixed(3)} kg`;
    $('kpiFasteners').textContent = `${mto.totalBolts} pcs · ${mto.linearWeldM.toFixed(3)} m`;

    const warns = Object.values(state.decisions).filter(d => !d.confirmed).length;
    const wb = $('warnCountBadge');
    wb.textContent = warns === 0 ? '0 Warnings' : `${warns} Warnings (Fallback)`;
    wb.className = `pill-badge ${warns === 0 ? 'badge-ok' : 'badge-warn'}`;

    $('warnChips').innerHTML = Object.entries(state.decisions).map(([id, d]) =>
      `<button type="button" class="w-chip ${d.confirmed ? 'resolved' : ''} ${state.focusedHold === id ? 'focused' : ''}" data-hid="${id}"><span>${d.confirmed ? '✓' : '⚠'}</span><span>${id}: ${d.label}</span></button>`
    ).join('');

    const ctx = $('contextPills');
    if (state.mode === 'bent') {
      ctx.innerHTML = s.archetypes.map(a => `<button type="button" class="pill-btn ${state.activeArchetype === a.id ? 'active' : ''}" data-arch="${a.id}">${a.label}</button>`).join('');
    } else if (state.mode === 'plan') {
      ctx.innerHTML = s.levels.map(l => `<button type="button" class="pill-btn ${state.activeLevel === l.id ? 'active' : ''}" data-lvl="${l.id}">${l.label}</button>`).join('') +
        '<span style="color:#cbd5e1;">|</span>' +
        s.zones.map(z => `<button type="button" class="pill-btn ${state.activeZone === z.id ? 'active' : ''}" data-zone="${z.id}">${z.label}</button>`).join('');
    } else {
      ctx.innerHTML = `<span class="pill-badge badge-info">3-Sheet A3 Landscape · Vector PDF Ready</span>`;
    }

    const intStage = $('interactiveStage'), pdfStage = $('pdfPreviewStage');
    pdfStage.innerHTML = renderThreeSheetA3Html(state, meta, mto);
    if (state.mode === 'pdf') { intStage.style.display = 'none'; pdfStage.style.display = 'flex'; }
    else {
      intStage.style.display = 'block'; pdfStage.style.display = 'none';
      $('svgContainer').innerHTML = state.mode === 'bent' ? renderBentSvg(state, meta, loadedDoc) : renderPlanSvg(state, meta, loadedDoc);
    }

    $('quickClickActions').innerHTML = `
      <button type="button" class="btn" data-cycle="H5">Rotate Cols 90° (H5)</button>
      <button type="button" class="btn" data-cycle="H1">Cycle Col Top (H1)</button>
      <button type="button" class="btn" data-cycle="H3">Cycle CT1 Stubs (H3)</button>
      <button type="button" class="btn" data-cycle="H6">Cycle Fixity (H6)</button>`;
    $('blastRadiusBar').innerHTML = [['JOINT', 'This Joint'], ['TIER', 'This Tier'], ['ALL_TYPICAL', state.sample === 'pr101' ? 'All Typical Bents' : 'All Corners']]
      .map(([k, lbl]) => `<button type="button" class="pill-btn ${state.blastRadius === k ? 'active' : ''}" data-blast="${k}">${lbl}</button>`).join('');

    const fd = state.decisions[state.focusedHold];
    $('inspectorMsg').innerHTML = `<strong>${state.focusedHold} (${fd.confirmed ? 'Confirmed' : 'WARN_FALLBACK Active'}):</strong> ${getOptText(state, state.focusedHold)}`;
    $('kbUsedBadge').textContent = `${Object.values(state.kb).filter(v => String(v).trim() !== '').length} / 10 Typed`;
  }

  // Declarative Hotspot Click Delegation inside SVG
  $('svgContainer').onclick = e => {
    const hs = e.target.closest('[data-hold], [data-bay], [data-action]');
    if (!hs) return;
    if (hs.dataset.hold) { cycleHold(hs.dataset.hold); return; }
    if (hs.dataset.bay) {
      const ord = ['TYPICAL', 'BRACED_ANCHOR', 'ROAD_CROSSING'];
      const cur = state.bayRoles[hs.dataset.bay] || 'TYPICAL';
      state.bayRoles[hs.dataset.bay] = ord[(ord.indexOf(cur) + 1) % ord.length];
      renderAll(); return;
    }
    if (hs.dataset.action === 'compass') {
      state.plantNorthDeg = (state.plantNorthDeg + 90) % 360;
      state.decisions.H4.confirmed = true;
      state.focusedHold = 'H4';
      renderAll();
    }
  };
  $('quickClickActions').onclick = e => { const b = e.target.closest('button[data-cycle]'); if (b) cycleHold(b.dataset.cycle); };
  $('sampleSwitch').onclick = e => {
    const b = e.target.closest('button[data-sample]'); if (!b) return;
    state.sample = b.dataset.sample;
    const s = state.sample === 'uploaded' && loadedDoc ? getPlanMeta(state, loadedDoc).s : SAMPLES[state.sample];
    state.activeArchetype = s.archetypes[0].id; state.activeLevel = s.levels[0].id; state.activeZone = s.zones[0].id; state.bayRoles = { ...(s.bayRoles || {}) };
    doc.querySelectorAll('#sampleSwitch button').forEach(x => x.classList.toggle('active', x === b));
    renderAll();
  };
  $('presetSwitch').onclick = e => {
    const b = e.target.closest('button[data-preset]'); if (!b) return;
    state.preset = b.dataset.preset;
    doc.querySelectorAll('#presetSwitch button').forEach(x => x.classList.toggle('active', x === b));
    renderAll();
  };
  $('modeTabs').onclick = e => {
    const b = e.target.closest('button[data-mode]'); if (!b) return;
    state.mode = b.dataset.mode;
    doc.querySelectorAll('#modeTabs button').forEach(x => x.classList.toggle('active', x === b));
    renderAll();
  };
  $('warnChips').onclick = e => {
    const b = e.target.closest('button[data-hid]'); if (!b) return;
    if (b.dataset.hid === 'H3') { state.mode = 'plan'; doc.querySelectorAll('#modeTabs button').forEach(x => x.classList.toggle('active', x.dataset.mode === 'plan')); }
    else if (state.mode === 'pdf') { state.mode = 'bent'; doc.querySelectorAll('#modeTabs button').forEach(x => x.classList.toggle('active', x.dataset.mode === 'bent')); }
    cycleHold(b.dataset.hid);
  };
  $('contextPills').onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.arch) state.activeArchetype = b.dataset.arch;
    if (b.dataset.lvl) state.activeLevel = b.dataset.lvl;
    if (b.dataset.zone) state.activeZone = b.dataset.zone;
    renderAll();
  };
  $('blastRadiusBar').onclick = e => { const b = e.target.closest('button[data-blast]'); if (b) { state.blastRadius = b.dataset.blast; renderAll(); } };
  $('revertFallbackBtn').onclick = () => { const d = state.decisions[state.focusedHold]; d.value = d.fallback; d.confirmed = false; renderAll(); };
  $('acceptFallbacksBtn').onclick = () => { state.mode = 'pdf'; doc.querySelectorAll('#modeTabs button').forEach(x => x.classList.toggle('active', x.dataset.mode === 'pdf')); renderAll(); };
  $('resetBtn').onclick = () => {
    const keepSample = state.sample; state = makeInitialPlanState(); state.sample = keepSample;
    const s = state.sample === 'uploaded' && loadedDoc ? getPlanMeta(state, loadedDoc).s : SAMPLES[state.sample];
    state.activeArchetype = s.archetypes[0].id; state.activeLevel = s.levels[0].id; state.activeZone = s.zones[0].id;
    Object.keys(state.kb).forEach(k => { $('kb_' + k).value = ''; });
    renderAll();
  };
  Object.keys(state.kb).forEach(k => { $('kb_' + k).oninput = e => { state.kb[k] = e.target.value; renderAll(); }; });

  // UXML v1/v2.1 Upload + 2.5D Sync + Exports
  $('loadUxmlBtn').onclick = () => $('uxmlFileInput').click();
  $('uxmlFileInput').onchange = async e => { const f = e.target.files?.[0]; if (f) loadUxmlText(await f.text(), f.name); };
  $('syncEditorSelBtn').onclick = async () => { if (editorBridge?.syncSelection) { const { xml, name } = await editorBridge.syncSelection(); loadUxmlText(xml, name); } };
  $('syncEditorAllBtn').onclick = async () => { if (editorBridge?.syncAll) { const { xml, name } = await editorBridge.syncAll(); loadUxmlText(xml, name); } };
  if (!editorBridge) { $('syncEditorSelBtn').style.display = 'none'; $('syncEditorAllBtn').style.display = 'none'; }

  const dropEl = $('planDropOverlay');
  win.addEventListener('dragover', e => { e.preventDefault(); dropEl.classList.add('show'); });
  win.addEventListener('dragleave', e => { if (e.target === dropEl) dropEl.classList.remove('show'); });
  win.addEventListener('drop', async e => {
    e.preventDefault(); dropEl.classList.remove('show');
    const f = Array.from(e.dataTransfer?.files || []).find(x => /\.(uxml|xml)$/i.test(x.name));
    if (f) loadUxmlText(await f.text(), f.name);
  });

  $('exportCsvBtn').onclick = () => {
    const meta = getPlanMeta(state, loadedDoc), mto = computeDynamicPlanMTO(state, loadedDoc);
    downloadBlob(buildPlanMtoCsv(mto), `${meta.modelId.toLowerCase()}_mto_16row.csv`, 'text/csv;charset=utf-8');
  };
  $('exportUxmlBtn').onclick = () => {
    const meta = getPlanMeta(state, loadedDoc), mto = computeDynamicPlanMTO(state, loadedDoc);
    downloadBlob(serializePlanDocToFullUxmlV21(state, loadedDoc, meta, mto), `${meta.modelId.toLowerCase()}_v2.1.uxml`, 'application/xml');
  };
  $('exportSvgBtn').onclick = () => {
    const meta = getPlanMeta(state, loadedDoc);
    const svg = state.mode === 'plan' ? renderPlanSvg(state, meta, loadedDoc) : renderBentSvg(state, meta, loadedDoc);
    downloadBlob(`<?xml version="1.0" encoding="UTF-8"?>\n${svg}`, `${meta.modelId.toLowerCase()}_${state.mode}.svg`, 'image/svg+xml');
  };
  $('exportPdfBtn').onclick = () => {
    const meta = getPlanMeta(state, loadedDoc), mto = computeDynamicPlanMTO(state, loadedDoc);
    downloadBlob(buildPlanPdfBytes(state, meta, mto, loadedDoc), `${meta.modelId.toLowerCase()}_cad_package_v2.1.pdf`, 'application/pdf');
  };
  $('printPdfBtn').onclick = () => { $('pdfPreviewStage').innerHTML = renderThreeSheetA3Html(state, getPlanMeta(state, loadedDoc), computeDynamicPlanMTO(state, loadedDoc)); win.print?.(); };

  if (initialUxmlText) loadUxmlText(initialUxmlText, initialFileName);
  else renderAll();

  return {
    loadUxmlText,
    getState: () => state,
    getDoc: () => loadedDoc,
    exportPdf: () => buildPlanPdfBytes(state, getPlanMeta(state, loadedDoc), computeDynamicPlanMTO(state, loadedDoc), loadedDoc),
    exportUxml: () => { const m = getPlanMeta(state, loadedDoc); return serializePlanDocToFullUxmlV21(state, loadedDoc, m, computeDynamicPlanMTO(state, loadedDoc)); },
    exportCsv: () => buildPlanMtoCsv(computeDynamicPlanMTO(state, loadedDoc)),
  };
}
