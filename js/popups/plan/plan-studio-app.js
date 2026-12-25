// Controller of the Plan Drawing Studio window: loading, the six choices, the screens and the exports.
// A loaded model and the built-in samples each keep their own choices and references, so nothing set on one reaches the other.
import { SAMPLES, computeDynamicPlanMTO, getPlanMeta, makeInitialPlanState } from './plan-mto-engine.js';
import { getOptText, renderBentSvg, renderPlanSvg, renderThreeSheetA3Html } from './plan-svg-sheets.js';
import { buildPlanMtoCsv, buildPlanPdfBytes } from './plan-export-writers.js';
import { isUnedited } from './plan-source-export.js';
import { planHoldRegister } from './plan-source-mto.js';
import { parseUxmlToPlanDocument, serializePlanDocToFullUxmlV21 } from './uxml-universal-parser.js';
import { escHtml } from '../shared/popup-dialog-host.js';
import { buildStandardUxmlZ, gzipUxml, readUxmlContainer } from '../shared/uxml-transport.js';

export function mountPlanStudioApp(doc, { initialUxmlText = null, initialFileName = 'model.uxml', editorBridge = null } = {}) {
  const win = doc.defaultView || globalThis;
  const $ = id => doc.getElementById(id);
  const states = { samples: makeInitialPlanState(), uploaded: null };
  let state = states.samples;
  let loadedDoc = null;
  const loaded = () => state.sample === 'uploaded' && !!loadedDoc;

  const showErr = msg => {
    const t = $('planErrorToast'), m = $('planErrorMsg');
    if (t && m) { m.textContent = String(msg); t.classList.add('show'); }
  };
  const clearErr = () => $('planErrorToast')?.classList.remove('show');
  if ($('planDismissErr')) $('planDismissErr').onclick = clearErr;

  const downloadBlob = (bytesOrText, name, mime) => {
    const blob = new Blob([bytesOrText], { type: mime }), url = URL.createObjectURL(blob), a = doc.createElement('a');
    a.href = url; a.download = name; doc.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  };

  /** Makes a sample or the loaded model current, with the choices and typed references that belong to it. */
  function useSample(sample) {
    const { mode } = state;
    state = sample === 'uploaded' ? states.uploaded : states.samples;
    state.mode = mode; state.sample = sample;
    const s = getPlanMeta(state, loadedDoc).s;
    state.activeArchetype = s.archetypes[0].id; state.activeLevel = s.levels[0].id; state.activeZone = s.zones[0].id; state.bayRoles = { ...(s.bayRoles || {}) };
    Object.keys(state.kb).forEach(k => { $('kb_' + k).value = state.kb[k]; });
    doc.querySelectorAll('#sampleSwitch button').forEach(x => x.classList.toggle('active', x.dataset.sample === sample));
    $('presetSwitch').style.display = sample === 'uploaded' ? 'none' : '';
  }

  function cycleHold(hId) {
    const d = state.decisions[hId]; if (!d) return;
    const idx = d.options.findIndex(o => o.v === d.value);
    d.value = d.options[(idx + 1) % d.options.length].v;
    d.confirmed = true;
    state.focusedHold = hId;
    renderAll();
  }

  function loadUxmlText(xmlText, fileName = 'uploaded.uxml', containerFormat = null, note = '') {
    clearErr();
    try {
      loadedDoc = parseUxmlToPlanDocument(xmlText, fileName);
      states.uploaded = makeInitialPlanState({ forSource: true });
      useSample('uploaded');
      const upBtn = $('sampleUploadedBtn');
      if (upBtn) { upBtn.style.display = 'inline-block'; upBtn.textContent = `${loadedDoc.detectedMajor.toUpperCase()} · ${fileName.slice(0, 18)}`; }
      const sv = $('schemaVersionBadge');
      sv.textContent = loadedDoc.detectedMajor === 'v1'
        ? 'UXML v1 -> v2.1 Upgraded'
        : loadedDoc.detectedMajor === 'v2.1'
          ? 'UXML v2.1 Native'
          : `Compat (${loadedDoc.schemaVersion}) -> v2.1`;
      const hasWarnings = (loadedDoc.warnings?.length || 0) > 0 || !loadedDoc.validation?.ok;
      sv.className = `pill-badge ${loadedDoc.validation?.ok && loadedDoc.detectedMajor !== 'compat' ? 'badge-ok' : 'badge-warn'}`;
      const rg = $('ruleGateBadge');
      const warnCount = (loadedDoc.validation?.errors?.length || 0) + (loadedDoc.warnings?.length || 0);
      rg.textContent = loadedDoc.validation?.ok
        ? (loadedDoc.warnings?.length ? `Rules 1–5 PASS | ${loadedDoc.warnings.length} Warn(s)` : 'Rules 1–5 PASS | 0 Blockers')
        : `${warnCount} Advisory Warn(s) | 0 Blockers`;
      rg.className = `pill-badge ${hasWarnings ? 'badge-warn' : 'badge-ok'}`;
      const tag = containerFormat && containerFormat !== 'PLAIN' ? ` [${containerFormat}]` : '';
      const notes = [note, ...(loadedDoc.warnings || []), ...(loadedDoc.validation?.errors || [])].filter(Boolean);
      $('planFooterStatus').textContent = notes.length
        ? `Loaded ${fileName}${tag} (${loadedDoc.schemaVersion}) — ${notes.join(' | ')}`
        : `Loaded ${fileName}${tag} (${loadedDoc.schemaVersion})`;
      renderAll();
    } catch (err) {
      showErr(`Failed to parse UXML (${fileName}): ${err?.message || err}`);
    }
  }

  async function loadUxmlFile(file) {
    clearErr();
    const name = file?.name || 'uploaded.uxml';
    try {
      const { text, format } = await readUxmlContainer(file);
      loadUxmlText(text, name, format);
    } catch (err) {
      showErr(`Failed to read UXML container (${name}): ${err?.message || err}`);
    }
  }

  function renderAll() {
    const meta = getPlanMeta(state, loadedDoc), s = meta.s;
    const mto = computeDynamicPlanMTO(state, loadedDoc);
    $('kpiRolled').textContent = `${mto.rolledMass.toFixed(3)} kg`;
    $('kpiPlates').textContent = `${mto.mPl.toFixed(3)} kg`;
    $('kpiGross').textContent = `${mto.mGross.toFixed(3)} kg`;
    $('kpiFasteners').textContent = `${mto.totalBolts} pcs · ${mto.linearWeldM.toFixed(3)} m`;

    const holdsOpen = planHoldRegister(state, loadedDoc, mto).filter(h => h.open).length;
    const wb = $('warnCountBadge');
    wb.textContent = holdsOpen === 0 ? '0 Holds' : `${holdsOpen} ${holdsOpen === 1 ? 'Hold' : 'Holds'} ${loaded() ? 'Open' : '(Provisional)'}`;
    wb.className = `pill-badge ${holdsOpen === 0 ? 'badge-ok' : 'badge-warn'}`;

    $('warnChips').innerHTML = Object.entries(state.decisions).map(([id, d]) =>
      `<button type="button" class="w-chip ${d.confirmed ? 'resolved' : loaded() ? 'source' : ''} ${state.focusedHold === id ? 'focused' : ''}" data-hid="${escHtml(id)}" title="${escHtml(getOptText(state, id, loadedDoc))}"><span>${d.confirmed ? '✓' : loaded() ? '=' : '!'}</span><span>${escHtml(id)}: ${escHtml(d.label)}</span></button>`
    ).join('');

    const ctx = $('contextPills');
    if (state.mode === 'bent') {
      ctx.innerHTML = s.archetypes.map(a => `<button type="button" class="pill-btn ${state.activeArchetype === a.id ? 'active' : ''}" data-arch="${escHtml(a.id)}">${escHtml(a.label)}</button>`).join('');
    } else if (state.mode === 'plan') {
      ctx.innerHTML = s.levels.map(l => `<button type="button" class="pill-btn ${state.activeLevel === l.id ? 'active' : ''}" data-lvl="${escHtml(l.id)}">${escHtml(l.label)}</button>`).join('') +
        '<span style="color:var(--border);">|</span>' +
        s.zones.map(z => `<button type="button" class="pill-btn ${state.activeZone === z.id ? 'active' : ''}" data-zone="${escHtml(z.id)}">${escHtml(z.label)}</button>`).join('');
    } else {
      ctx.innerHTML = `<span class="pill-badge badge-info">A3 Landscape · Same Drawing as the PDF</span>`;
    }

    const intStage = $('interactiveStage'), pdfStage = $('pdfPreviewStage');
    pdfStage.innerHTML = renderThreeSheetA3Html(state, meta, mto, loadedDoc);
    if (state.mode === 'pdf') { intStage.style.display = 'none'; pdfStage.style.display = 'flex'; }
    else {
      intStage.style.display = 'block'; pdfStage.style.display = 'none';
      $('svgContainer').innerHTML = state.mode === 'bent' ? renderBentSvg(state, meta, loadedDoc) : renderPlanSvg(state, meta, loadedDoc);
    }

    $('quickClickActions').innerHTML = `
      <button type="button" class="btn" data-cycle="H5">Column Direction (H5)</button>
      <button type="button" class="btn" data-cycle="H1">Cycle Col Top (H1)</button>
      <button type="button" class="btn" data-cycle="H2">Cycle Tray Interface (H2)</button>
      <button type="button" class="btn" data-cycle="H3">Cycle Tray Stubs (H3)</button>
      <button type="button" class="btn" data-cycle="H6">Cycle Fixity (H6)</button>`;

    const fd = state.decisions[state.focusedHold];
    $('inspectorMsg').innerHTML = `<strong>${escHtml(state.focusedHold)} (${fd.confirmed ? 'Set by you' : loaded() ? 'From the file' : 'Provisional Default'}):</strong> ${escHtml(getOptText(state, state.focusedHold, loadedDoc))}`;
    $('kbUsedBadge').textContent = `${Object.values(state.kb).filter(v => String(v).trim() !== '').length} / 10 Filled`;
  }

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
      state.plantNorthDeg = (getPlanMeta(state, loadedDoc).plantNorthDeg + 90) % 360;
      state.focusedHold = 'H4';
      renderAll();
    }
  };
  $('quickClickActions').onclick = e => { const b = e.target.closest('button[data-cycle]'); if (b) cycleHold(b.dataset.cycle); };
  $('sampleSwitch').onclick = e => {
    const b = e.target.closest('button[data-sample]'); if (!b) return;
    if (b.dataset.sample !== 'uploaded' && !SAMPLES[b.dataset.sample]) return;
    useSample(b.dataset.sample);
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
  $('revertFallbackBtn').onclick = () => { const d = state.decisions[state.focusedHold]; d.value = d.fallback; d.confirmed = false; renderAll(); };
  $('acceptFallbacksBtn').onclick = () => { state.mode = 'pdf'; doc.querySelectorAll('#modeTabs button').forEach(x => x.classList.toggle('active', x.dataset.mode === 'pdf')); renderAll(); };
  $('resetBtn').onclick = () => {
    const { sample, preset } = state, fresh = makeInitialPlanState({ forSource: sample === 'uploaded' });
    fresh.preset = preset; states[sample === 'uploaded' ? 'uploaded' : 'samples'] = fresh;
    useSample(sample);
    renderAll();
  };
  Object.keys(state.kb).forEach(k => { $('kb_' + k).oninput = e => { state.kb[k] = e.target.value; renderAll(); }; });

  $('loadUxmlBtn').onclick = () => $('uxmlFileInput').click();
  $('uxmlFileInput').onchange = async e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) await loadUxmlFile(f); };
  const sync = read => async () => {
    if (!read) return;
    clearErr();
    try { const { xml, name, note } = await read(); loadUxmlText(xml, name, null, note); }
    catch (err) { showErr(`Could not read the model from the editor: ${err?.message || err}`); }
  };
  $('syncEditorSelBtn').onclick = sync(editorBridge?.syncSelection);
  $('syncEditorAllBtn').onclick = sync(editorBridge?.syncAll);
  if (!editorBridge) { $('syncEditorSelBtn').style.display = 'none'; $('syncEditorAllBtn').style.display = 'none'; }

  const dropEl = $('planDropOverlay');
  const onDragOver = e => { e.preventDefault(); dropEl.classList.add('show'); };
  const onDragLeave = e => { if (e.target === dropEl) dropEl.classList.remove('show'); };
  const onDrop = async e => {
    e.preventDefault(); dropEl.classList.remove('show');
    const f = Array.from(e.dataTransfer?.files || []).find(x => /\.(uxml|xml|uxmlgz|uxml\.gz|uxmlz|gz)$/i.test(x.name));
    if (f) await loadUxmlFile(f);
    else if (e.dataTransfer?.files?.length) showErr('Unsupported file type: expected .uxml, .uxmlgz, .uxmlz, or .xml');
  };
  win.addEventListener('dragover', onDragOver);
  win.addEventListener('dragleave', onDragLeave);
  win.addEventListener('drop', onDrop);

  const current = () => { const meta = getPlanMeta(state, loadedDoc); return { meta, mto: computeDynamicPlanMTO(state, loadedDoc), doc: loaded() ? loadedDoc : null }; };
  const fileSafe = name => String(name).trim().replace(/[\\/:*?"<>|\s]+/g, '_').toLowerCase() || 'model';
  /** A file that is changed in place keeps its own name; a model written out as version 2.1 is named after the model. */
  const uxmlName = () => {
    const { meta, doc: d } = current();
    if (!d?.source.inPlace) return `${fileSafe(meta.modelId)}_v2.1`;
    return `${d.sourceFilename.replace(/\.(uxmlgz|uxmlz|uxml\.gz|uxml|xml|gz)$/i, '')}${isUnedited(state, d) ? '' : '_edited'}`;
  };
  const exportUxml = () => { const { meta, mto, doc: d } = current(); return serializePlanDocToFullUxmlV21(state, d, meta, mto); };
  const exportUxmlGz = async () => gzipUxml(exportUxml());
  const exportUxmlZ = async () => {
    const { meta, mto, doc: d } = current(), sheet = svg => `<?xml version="1.0" encoding="UTF-8"?>\n${svg}`;
    return buildStandardUxmlZ(exportUxml(), {
      sourceName: `${uxmlName()}.uxml`,
      scope: 'PLAN_STUDIO_UXMLZ_EXPORT',
      metadata: { schemaVersion: d?.source.inPlace ? d.schemaVersion : 'uxml-topology-v2.1', modelId: meta.modelId, projectId: meta.projectId },
      extraEntries: [
        { path: 'drawings/bent.svg', role: 'drawing', mediaType: 'image/svg+xml', label: 'Cross-section', bytes: sheet(renderBentSvg(state, meta, d)) },
        { path: 'drawings/plan.svg', role: 'drawing', mediaType: 'image/svg+xml', label: 'Plan', bytes: sheet(renderPlanSvg(state, meta, d)) },
        { path: 'mto/mto.csv', role: 'mto', mediaType: 'text/csv', label: 'Quantities', bytes: buildPlanMtoCsv(mto) },
      ],
    });
  };
  const exportPdf = () => { const { meta, mto, doc: d } = current(); return buildPlanPdfBytes(state, meta, mto, d); };
  const exportButton = (id, make) => {
    const button = $(id); if (!button) return;
    button.onclick = async () => {
      clearErr();
      try {
        const { bytes, name, mime, uxml } = await make();
        downloadBlob(bytes, name, mime);
        $('planFooterStatus').textContent = `Exported ${name}${uxml && loaded() && isUnedited(state, loadedDoc) ? ' (no changes: the model is exactly the loaded file)' : ''}`;
      } catch (err) { showErr(`Export failed: ${err?.message || err}`); }
    };
  };
  exportButton('exportCsvBtn', () => ({ bytes: buildPlanMtoCsv(current().mto), name: `${fileSafe(current().meta.modelId)}_mto.csv`, mime: 'text/csv;charset=utf-8' }));
  exportButton('exportUxmlBtn', () => ({ bytes: exportUxml(), name: `${uxmlName()}.uxml`, mime: 'application/xml', uxml: true }));
  exportButton('exportUxmlGzBtn', async () => ({ bytes: await exportUxmlGz(), name: `${uxmlName()}.uxmlgz`, mime: 'application/gzip', uxml: true }));
  exportButton('exportUxmlZBtn', async () => ({ bytes: (await exportUxmlZ()).bytes, name: `${uxmlName()}.uxmlz`, mime: 'application/zip', uxml: true }));
  exportButton('exportSvgBtn', () => {
    const { meta, doc: d } = current(), plan = state.mode === 'plan';
    return { bytes: `<?xml version="1.0" encoding="UTF-8"?>\n${(plan ? renderPlanSvg : renderBentSvg)(state, meta, d)}`, name: `${fileSafe(meta.modelId)}_${plan ? 'plan' : 'section'}.svg`, mime: 'image/svg+xml' };
  });
  exportButton('exportPdfBtn', () => ({ bytes: exportPdf(), name: `${fileSafe(current().meta.modelId)}_drawings.pdf`, mime: 'application/pdf' }));
  $('printPdfBtn').onclick = () => { renderAll(); win.print?.(); };

  const dispose = () => {
    win.removeEventListener('dragover', onDragOver);
    win.removeEventListener('dragleave', onDragLeave);
    win.removeEventListener('drop', onDrop);
  };

  if (initialUxmlText) loadUxmlText(initialUxmlText, initialFileName);
  else renderAll();

  return {
    loadUxmlText, loadUxmlFile, dispose,
    getState: () => state,
    getDoc: () => loadedDoc,
    exportPdf,
    exportUxml,
    exportUxmlGz,
    exportUxmlZ,
    exportCsv: () => buildPlanMtoCsv(computeDynamicPlanMTO(state, loadedDoc)),
  };
}
