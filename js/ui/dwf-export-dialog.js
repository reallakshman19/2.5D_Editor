// Lazy modal controller for 3D DWF export with schema mapping, axis rotation & reconciliation.
import { ownWorkspaceDialog } from './workspace-overlay-lifecycle.js';
import { exportDwf3dFromEditorState } from '../../formats/dwf/export-dwf.js';

let closeActiveDwfDialog = null;

function el(tag, attrs = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'text') n.textContent = String(v);
    else if (k === 'className') n.className = v;
    else if (k === 'disabled' || k === 'checked' || k === 'hidden') n[k] = Boolean(v);
    else n.setAttribute(k, String(v));
  }
  for (const k of kids) if (k !== undefined && k !== null) n.append(k);
  return n;
}

function fieldRow(labelText, control, extraClass = '') {
  return el(
    'label',
    { className: `engineering-form-field${extraClass ? ' ' + extraClass : ''}` },
    el('span', { text: labelText }),
    control
  );
}

function makeSelect(id, options, initialValue) {
  const s = el('select', { id });
  for (const [value, text, disabled] of options) {
    s.append(el('option', { value, text, ...(disabled ? { disabled: true } : {}) }));
  }
  if (initialValue !== undefined) s.value = initialValue;
  return s;
}

function triggerDownload(bytesOrText, filename, mime) {
  const blob = bytesOrText instanceof Blob ? bytesOrText : new Blob([bytesOrText], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function renderAuditInto(box, resultOrError, downloadJsonBtn) {
  box.replaceChildren();
  if (resultOrError instanceof Error) {
    downloadJsonBtn.hidden = true;
    box.append(el('div', { className: 'dwf-audit-err', text: `Audit error: ${resultOrError.message}` }));
    return;
  }
  const { schemaName, orientationApplied, reconciliation, warnings = [] } = resultOrError;
  const s = reconciliation?.summary || {};
  const header = `Schema: ${schemaName || 'default'} | Axis: ${orientationApplied?.preset || 'identity'} | Exported: ${s.exportedSourceCount ?? 0}/${s.sourceComponentCount ?? 0} (${s.exportedNodeCount ?? 0} solids)`;
  box.append(el('div', { className: 'dwf-audit-line', text: header }));

  const counts = `Fallbacks: ${s.totalFallbackCount ?? 0} (${s.componentsWithFallbacksCount ?? 0} item(s)) | Unexported: ${s.unexportedCount ?? 0}`;
  box.append(el('div', { className: 'dwf-audit-line', text: counts }));

  for (const w of warnings) {
    box.append(el('div', { className: 'dwf-audit-warn', text: `Note: ${w}` }));
  }

  const fallbacks = reconciliation?.fallbackUsages || [];
  if (fallbacks.length) {
    const ul = el('ul', { className: 'dwf-audit-list' });
    for (const f of fallbacks.slice(0, 6)) {
      ul.append(el('li', { text: `[Fallback] ${f.sourceName}: ${f.parameterName}=${f.resolvedValue} (${f.reason})` }));
    }
    if (fallbacks.length > 6) ul.append(el('li', { text: `… +${fallbacks.length - 6} more fallback usage(s)` }));
    box.append(ul);
  }

  const unexported = reconciliation?.unexportedItems || [];
  if (unexported.length) {
    const ul = el('ul', { className: 'dwf-audit-list dwf-audit-warn' });
    for (const u of unexported.slice(0, 6)) {
      ul.append(el('li', { text: `[Unexported] ${u.sourceName || u.sourceId}: ${u.detail || u.reasonCode}` }));
    }
    if (unexported.length > 6) ul.append(el('li', { text: `… +${unexported.length - 6} more unexported item(s)` }));
    box.append(ul);
  }

  downloadJsonBtn.hidden = false;
}

export function openDwfExport({
  getModel,
  getSelectionIds,
  getCadDoc,
  getSourceName,
  getCegGraph,
  getSceneComponents,
  bridge,
  status,
} = {}) {
  try {
    closeActiveDwfDialog?.();
    document.getElementById('hifi-menu-export')?.hidePopover?.();

    const selIds = (getSelectionIds?.() || []).filter(Boolean);
  const dialog = el('dialog', {
    className: 'engineering-dialog engineering-dialog--compact',
    'aria-labelledby': 'dwf-export-title',
  });
  const form = el('form', { method: 'dialog' });
  const heading = el('h3', { id: 'dwf-export-title', text: 'Export 3D DWF (.dwf)' });

  const scopeSel = makeSelect(
    'dwf-export-scope',
    [
      ['all', 'Entire active model / drawing'],
      ['selection', selIds.length ? `Selected items (${selIds.length})` : 'Selected items (none active)', selIds.length === 0],
    ],
    'all'
  );

  const supportSel = makeSelect(
    'dwf-support-mode',
    [
      ['symbolic', 'Symbolic protocol (REST / GUIDE / SPRING arrows)'],
      ['physical', 'Physical blocks / shoes'],
      ['hybrid', 'Hybrid (symbolic + physical)'],
    ],
    'symbolic'
  );

  const orientSel = makeSelect(
    'dwf-orientation-preset',
    [
      ['identity', 'Keep model Z-up (Identity)'],
      ['zUpToYUp', 'Rotate Z-up -> Y-up (-90 deg X)'],
      ['yUpToZUp', 'Rotate Y-up -> Z-up (+90 deg X)'],
      ['canvasEngineeringToNavis', 'Canvas Engineering -> Navisworks'],
      ['custom', 'Custom Euler angles (deg)'],
    ],
    'identity'
  );

  const rxIn = el('input', { id: 'dwf-rot-x', type: 'number', step: 'any', value: '0', style: 'width:72px' });
  const ryIn = el('input', { id: 'dwf-rot-y', type: 'number', step: 'any', value: '0', style: 'width:72px' });
  const rzIn = el('input', { id: 'dwf-rot-z', type: 'number', step: 'any', value: '0', style: 'width:72px' });
  const pivotSel = makeSelect(
    'dwf-rot-pivot',
    [
      ['origin', 'World origin (0,0,0)'],
      ['bounds_center', 'Model bounds center'],
    ],
    'origin'
  );
  const customRotBox = el(
    'div',
    { hidden: true, style: 'padding:6px 8px;margin:4px 0;border:1px solid var(--steel);border-radius:4px;' },
    el(
      'div',
      { style: 'display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin-bottom:6px;' },
      el('span', { text: 'Rx:' }), rxIn,
      el('span', { text: 'Ry:' }), ryIn,
      el('span', { text: 'Rz:' }), rzIn
    ),
    fieldRow('Rotation pivot', pivotSel)
  );
  orientSel.addEventListener('change', () => {
    customRotBox.hidden = orientSel.value !== 'custom';
  });

  const pipeLblSel = makeSelect(
    'dwf-piping-label',
    [
      ['bore_and_pipeline', 'NominalBore + Pipeline (e.g. 200-WT01-A)'],
      ['pipeline_fallback_info', 'Pipeline (or Info fallback)'],
      ['pipeline_and_info', 'Pipeline + Component Info'],
      ['mark_or_name', 'Member Mark / Name'],
      ['custom', 'Custom template…'],
    ],
    'bore_and_pipeline'
  );
  const pipeTplIn = el('input', {
    id: 'dwf-piping-template',
    type: 'text',
    value: '{NominalBore}-{Name}',
    placeholder: '{NominalBore}-{Pipeline}',
  });
  const pipeTplRow = fieldRow('Piping template', pipeTplIn);
  pipeTplRow.hidden = true;
  pipeLblSel.addEventListener('change', () => {
    pipeTplRow.hidden = pipeLblSel.value !== 'custom';
  });

  const suppLblSel = makeSelect(
    'dwf-support-label',
    [
      ['name_and_type', 'Name + Type (e.g. S-03 (SUPPORT / REST))'],
      ['name_and_kind', 'Name + Kind'],
      ['name_only', 'Name only'],
      ['pipeline_name_type', 'Pipeline / Name (Type)'],
      ['custom', 'Custom template…'],
    ],
    'name_and_type'
  );
  const suppTplIn = el('input', {
    id: 'dwf-support-template',
    type: 'text',
    value: '{UxmlName} ({Type} / {SupportKind})',
    placeholder: '{UxmlName} ({Type})',
  });
  const suppTplRow = fieldRow('Support template', suppTplIn);
  suppTplRow.hidden = true;
  suppLblSel.addEventListener('change', () => {
    suppTplRow.hidden = suppLblSel.value !== 'custom';
  });

  const detailSel = makeSelect(
    'dwf-detail-tier',
    [
      ['engineering_3d', 'Engineering 3D solids'],
      ['compact_5p', 'Compact 5-primitive bodies'],
      ['schematic_2d', 'Schematic 2D envelopes'],
    ],
    'engineering_3d'
  );
  const sheetChk = el('input', { id: 'dwf-include-2d', type: 'checkbox' });
  const thumbChk = el('input', { id: 'dwf-include-thumb', type: 'checkbox', checked: true });

  let customSchemaText = null;
  const schemaStatus = el('span', { style: 'font-size:11px;color:var(--text-secondary);', text: 'Built-in default schema' });
  const schemaFile = el('input', { id: 'dwf-custom-schema', type: 'file', accept: '.json,application/json' });
  const clearSchemaBtn = el('button', { id: 'dwf-clear-schema', type: 'button', text: 'Reset', hidden: true });
  schemaFile.addEventListener('change', async () => {
    const f = schemaFile.files?.[0];
    if (!f) return;
    try {
      const txt = await f.text();
      JSON.parse(txt);
      customSchemaText = txt;
      schemaStatus.textContent = `Override: ${f.name}`;
      clearSchemaBtn.hidden = false;
    } catch (e) {
      schemaStatus.textContent = `Invalid JSON: ${e.message}`;
      customSchemaText = null;
      schemaFile.value = '';
    }
  });
  clearSchemaBtn.addEventListener('click', () => {
    customSchemaText = null;
    schemaFile.value = '';
    schemaStatus.textContent = 'Built-in default schema';
    clearSchemaBtn.hidden = true;
  });

  const advDetails = el(
    'details',
    { className: 'engineering-disclosure' },
    el('summary', { text: 'Advanced schema, detail & sheet options' }),
    fieldRow('Component detail', detailSel),
    fieldRow('Include 2D ePlot sheet (W2D)', sheetChk),
    fieldRow('Include 3D preview thumbnail', thumbChk),
    fieldRow('Custom schema JSON', el('div', { style: 'display:flex;gap:4px;align-items:center;' }, schemaFile, clearSchemaBtn)),
    el('div', { style: 'padding-top:4px;' }, schemaStatus)
  );

  let lastResult = null;
  const auditBox = el('div', {
    id: 'dwf-reconcile-box',
    className: 'engineering-report-summary',
    style: 'font-size:11px;margin:8px 0;max-height:140px;overflow:auto;',
  }, el('div', { text: 'Click Preview Audit or Download .dwf to inspect UXML -> 3D reconciliation.' }));
  const downloadAuditBtn = el('button', { id: 'dwf-btn-save-audit', type: 'button', text: 'Save Audit JSON', hidden: true });
  downloadAuditBtn.addEventListener('click', () => {
    if (!lastResult?.reconciliation) return;
    const name = (lastResult.filename || 'model.dwf').replace(/\.dwf$/i, '.reconciliation.json');
    triggerDownload(JSON.stringify(lastResult.reconciliation, null, 2), name, 'application/json');
  });

  const collectOptions = () => ({
    scope: scopeSel.value,
    supportRenderMode: supportSel.value,
    detailTier: detailSel.value,
    include2dSheet: sheetChk.checked,
    includeThumbnail: thumbChk.checked,
    ...(customSchemaText ? { customSchema: customSchemaText } : {}),
    orientation: {
      preset: orientSel.value,
      rotationDeg: orientSel.value === 'custom'
        ? [Number(rxIn.value) || 0, Number(ryIn.value) || 0, Number(rzIn.value) || 0]
        : [0, 0, 0],
      pivot: pivotSel.value,
    },
    treeHoverLabels: {
      piping: pipeLblSel.value,
      steel: pipeLblSel.value,
      cableTray: pipeLblSel.value,
      support: suppLblSel.value,
      ...(pipeLblSel.value === 'custom' ? { pipingTemplate: pipeTplIn.value, steelTemplate: pipeTplIn.value, cableTrayTemplate: pipeTplIn.value } : {}),
      ...(suppLblSel.value === 'custom' ? { supportTemplate: suppTplIn.value } : {}),
    },
  });

  const runCompile = () => {
    const res = exportDwf3dFromEditorState(
      {
        model: getModel?.() || null,
        selectionIds: getSelectionIds?.() || [],
        cadDoc: getCadDoc?.() || null,
        sourceName: getSourceName?.() || 'model',
        cegGraph: getCegGraph?.() || null,
        sceneComponents: getSceneComponents?.() || [],
        bridge,
      },
      collectOptions()
    );
    lastResult = res;
    renderAuditInto(auditBox, res, downloadAuditBtn);
    return res;
  };

  const previewBtn = el('button', { id: 'dwf-btn-preview', type: 'button', text: 'Preview Audit' });
  const exportBtn = el('button', { id: 'dwf-btn-download', type: 'submit', text: 'Download .dwf' });
  const closeBtn = el('button', { id: 'dwf-btn-close', type: 'button', text: 'Close' });

  previewBtn.addEventListener('click', () => {
    try {
      const res = runCompile();
      const s = res.reconciliation?.summary || {};
      status?.(`DWF audit ready: ${s.exportedSourceCount ?? 0}/${s.sourceComponentCount ?? 0} exported, ${s.totalFallbackCount ?? 0} fallback(s)`, 'ok');
    } catch (e) {
      lastResult = null;
      renderAuditInto(auditBox, e, downloadAuditBtn);
      status?.(e.message, 'error');
    }
  });

  form.addEventListener('submit', (ev) => {
    ev.preventDefault();
    try {
      const res = runCompile();
      triggerDownload(res.bytes, res.filename, res.mime);
      const s = res.reconciliation?.summary || {};
      const warnTag = res.warnings?.length || s.totalFallbackCount ? ' (check audit summary for fallbacks)' : '';
      status?.(`Exported ${res.filename} (${Math.round(res.bytes.byteLength / 1024)} KB, ${s.exportedSourceCount ?? 0}/${s.sourceComponentCount ?? 0} items${warnTag})`, res.warnings?.length ? 'active' : 'ok');
      closeDialog();
    } catch (e) {
      lastResult = null;
      renderAuditInto(auditBox, e, downloadAuditBtn);
      status?.(`Export DWF failed: ${e.message}`, 'error');
    }
  });

  const actions = el('div', { className: 'engineering-dialog-actions' }, previewBtn, downloadAuditBtn, exportBtn, closeBtn);

  form.append(
    heading,
    fieldRow('Export scope', scopeSel),
    fieldRow('Supports geometry', supportSel),
    fieldRow('Pre-export axis', orientSel),
    customRotBox,
    fieldRow('Piping / Steel label', pipeLblSel),
    pipeTplRow,
    fieldRow('Support hover label', suppLblSel),
    suppTplRow,
    advDetails,
    auditBox,
    actions
  );
  dialog.append(form);

  let release = () => {};
  const closeDialog = () => {
    if (closeActiveDwfDialog === closeDialog) closeActiveDwfDialog = null;
    release();
    if (dialog.open) dialog.close();
    dialog.remove();
  };
  closeActiveDwfDialog = closeDialog;
  closeBtn.addEventListener('click', closeDialog);
  dialog.addEventListener('cancel', (ev) => { ev.preventDefault(); closeDialog(); });
  dialog.addEventListener('close', () => {
    if (closeActiveDwfDialog === closeDialog) closeActiveDwfDialog = null;
    release();
    dialog.remove();
  }, { once: true });

  document.body.append(dialog);
  release = ownWorkspaceDialog(dialog, closeDialog);
  dialog.showModal();

  // Populate initial audit snapshot non-fatally if model is already loaded.
  try { runCompile(); } catch { /* wait for user Preview or fix */ }

  return closeDialog;
  } catch (e) {
    status?.('DWF export could not be started: ' + e.message, 'error');
    return () => {};
  }
}
