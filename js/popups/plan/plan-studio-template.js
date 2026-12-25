// Self-contained UI markup and stylesheet for the UXML v1/v2.1 Plan Drawing Studio popup.

export const PLAN_STUDIO_CSS = `
  :root {
    --bg:#eef2f6; --panel:#ffffff; --ink:#0f2238; --text:#1e293b; --muted:#64748b; --rule:#cbd5e1;
    --steel-bg:#eef4fa; --plate-bg:#dcebf7; --plate-ln:#1e3a5f; --hole:#b91c1c;
    --amber:#c2590a; --amber-bg:#fff7ed; --ok:#15803d; --ok-bg:#f0fdf4; --tray:#8c5215; --sub-bg:#f1f5f9;
  }
  * { box-sizing:border-box; }
  body { margin:0; font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif; background:var(--bg); color:var(--text); font-size:12px; line-height:1.4; }
  .app-shell { max-width:1460px; margin:8px auto; border:1px solid #94a3b8; border-radius:10px; background:var(--panel); overflow:hidden; box-shadow:0 12px 36px rgba(15,34,56,0.12); }
  .topbar { display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:10px; padding:10px 14px; background:var(--ink); color:#fff; }
  .title-wrap h1 { margin:0; font-size:14.5px; font-weight:700; display:flex; align-items:center; flex-wrap:wrap; gap:8px; }
  .title-wrap p { margin:2px 0 0; font-size:11px; color:#cbd5e1; }
  .pill-badge { display:inline-flex; align-items:center; gap:4px; padding:2px 8px; border-radius:999px; font-size:10.5px; font-weight:700; }
  .badge-warn { background:#fef3c7; color:#9a3412; border:1px solid #f59e0b; }
  .badge-ok { background:#dcfce7; color:#166534; border:1px solid #22c55e; }
  .badge-info { background:#e0f2fe; color:#075985; border:1px solid #38bdf8; }
  .top-controls { display:flex; flex-wrap:wrap; gap:7px; align-items:center; }
  .seg { display:inline-flex; border:1px solid #475569; border-radius:6px; overflow:hidden; background:#1e293b; }
  .seg button { border:none; background:transparent; color:#cbd5e1; padding:5px 9px; font-size:11px; font-weight:600; cursor:pointer; }
  .seg button.active { background:#0284c7; color:#fff; }
  .seg-light { border-color:var(--rule); background:#f8fafc; }
  .seg-light button { color:var(--muted); }
  .seg-light button.active { background:var(--ink); color:#fff; }
  .warn-strip { display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:8px; padding:7px 14px; background:var(--amber-bg); border-bottom:1px solid #fed7aa; }
  .warn-chips { display:flex; flex-wrap:wrap; gap:5px; align-items:center; }
  .w-chip { display:inline-flex; align-items:center; gap:5px; padding:3px 8px; border-radius:999px; font-size:11px; font-weight:600; border:1px solid #fdba74; background:#fff; color:#9a3412; cursor:pointer; }
  .w-chip.resolved { border-color:#86efac; background:var(--ok-bg); color:var(--ok); }
  .w-chip.focused { box-shadow:0 0 0 2px #0284c7; }
  .btn { padding:5px 9px; border-radius:6px; border:1px solid var(--rule); background:#fff; color:var(--ink); font-size:11px; font-weight:600; cursor:pointer; }
  .btn:hover { background:#f1f5f9; }
  .btn-primary { background:var(--ink); border-color:var(--ink); color:#fff; }
  .btn-warn { background:#c2590a; border-color:#c2590a; color:#fff; }
  .btn-sync { background:#0284c7; border-color:#38bdf8; color:#fff; }
  .workspace { display:grid; grid-template-columns:1fr 318px; min-height:560px; }
  .canvas-pane { display:flex; flex-direction:column; border-right:1px solid var(--rule); background:#f8fafc; min-width:0; }
  .canvas-toolbar { display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:8px; padding:8px 12px; background:#fff; border-bottom:1px solid var(--rule); }
  .pill-bar { display:flex; flex-wrap:wrap; gap:5px; align-items:center; }
  .pill-btn { padding:4px 9px; border-radius:999px; border:1px solid var(--rule); background:#fff; color:var(--text); font-size:11px; font-weight:600; cursor:pointer; }
  .pill-btn.active { background:#e0f2fe; border-color:#0284c7; color:#075985; }
  .stage { padding:10px; flex:1; overflow:auto; }
  .svg-frame { background:#fff; border:1px solid var(--rule); border-radius:8px; padding:8px; box-shadow:inset 0 0 0 1px #f1f5f9; }
  .svg-frame svg { width:100%; height:auto; display:block; }
  .hotspot { cursor:pointer; transition:opacity .12s; }
  .hotspot:hover { opacity:0.8; }
  .inspector-bar { display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:8px; padding:7px 12px; background:#fff; border-top:1px solid var(--rule); font-size:11.5px; }
  .side-pane { padding:10px 12px; background:#fff; display:flex; flex-direction:column; gap:10px; overflow-y:auto; }
  .sec-card { border:1px solid var(--rule); border-radius:8px; padding:8px 10px; background:#fff; }
  .sec-card h3 { margin:0 0 6px; font-size:11px; text-transform:uppercase; letter-spacing:0.35px; color:var(--muted); display:flex; justify-content:space-between; }
  .mini-kpi { display:grid; grid-template-columns:1fr 1fr; gap:6px; }
  .kpi-box { background:var(--sub-bg); border:1px solid var(--rule); border-radius:6px; padding:5px 7px; }
  .kpi-box .lbl { font-size:10px; color:var(--muted); }
  .kpi-box .val { font-size:12px; font-weight:700; color:var(--ink); font-variant-numeric:tabular-nums; }
  .field-grid { display:grid; grid-template-columns:1fr 1fr; gap:6px; }
  .field { display:flex; flex-direction:column; gap:2px; }
  .field.full { grid-column:1 / -1; }
  .field label { font-size:10.5px; font-weight:600; color:var(--text); display:flex; justify-content:space-between; }
  .field input { width:100%; padding:4px 6px; border:1px solid var(--rule); border-radius:5px; font-size:11.5px; }
  .kb-meter { display:flex; justify-content:space-between; align-items:center; padding:5px 8px; background:#f8fafc; border:1px solid var(--rule); border-radius:6px; font-size:11px; font-weight:600; }
  .cad-sheets-wrap { display:flex; flex-direction:column; gap:12px; }
  .cad-sheet { background:#fff; border:1.5px solid var(--ink); box-shadow:0 4px 16px rgba(15,34,56,0.08); }
  .cad-sheet svg { width:100%; height:auto; display:block; }
  .sht3-page { padding:14px 18px; background:#fff; border:1.5px solid var(--ink); }
  .sht3-hdr { display:flex; justify-content:space-between; align-items:flex-start; margin-bottom:8px; }
  .sht3-hdr h2 { margin:0; font-size:14px; color:var(--ink); }
  .sht3-hdr .sub { font-size:10px; color:var(--muted); }
  .sht3-hdr .draft { font-size:10.5px; font-weight:700; color:var(--amber); }
  table.mto-tbl { width:100%; border-collapse:collapse; font-size:10.5px; border:1px solid var(--ink); margin-bottom:10px; }
  table.mto-tbl th { background:var(--ink); color:#fff; padding:4px 6px; text-align:left; font-weight:700; }
  table.mto-tbl td { padding:4px 6px; border-bottom:1px solid var(--rule); }
  table.mto-tbl th.num, table.mto-tbl td.num { text-align:right; font-variant-numeric:tabular-nums; }
  table.mto-tbl tr.sub td { background:var(--sub-bg); font-weight:700; }
  table.mto-tbl tr.total td { background:var(--plate-bg); font-weight:700; }
  table.mto-tbl tr.warn td { background:var(--amber-bg); font-weight:700; color:var(--amber); }
  .footer { display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:10px; padding:9px 14px; background:var(--sub-bg); border-top:1px solid var(--rule); }
  .drop-overlay { display:none; position:fixed; inset:0; background:rgba(2,132,199,0.22); border:3px dashed #0284c7; z-index:99; align-items:center; justify-content:center; font-size:18px; font-weight:700; color:var(--ink); }
  .drop-overlay.show { display:flex; }
  @page { size: A3 landscape; margin: 5mm; }
  @media print { .topbar, .warn-strip, .canvas-toolbar, .inspector-bar, .side-pane, .footer, #interactiveStage { display:none !important; } .workspace { display:block; } #pdfPreviewStage { display:flex !important; } }
`;

export function buildPlanStudioBodyHtml() {
  return `
<div class="drop-overlay" id="planDropOverlay">Drop UXML v1 or UXML v2.1 (.uxml / .xml) file</div>
<div class="app-shell">
  <div class="topbar">
    <div class="title-wrap">
      <h1>
        UXML Plan Drawing Studio (v1 &amp; v2.1)
        <span class="pill-badge badge-info" id="schemaVersionBadge">Preset Mode</span>
        <span class="pill-badge badge-ok" id="ruleGateBadge">0 Hard Blockers</span>
        <span class="pill-badge badge-warn" id="warnCountBadge">6 Warnings</span>
      </h1>
      <p>Supports uxml-topology-v1, uxml-topology-v2.1, and 2.5D Editor geometry selection — synchronized 3-Sheet A3 CAD &amp; 16-row MTO.</p>
    </div>
    <div class="top-controls">
      <input type="file" id="uxmlFileInput" accept=".uxml,.xml" hidden />
      <button type="button" class="btn btn-sync" id="syncEditorSelBtn">Sync 2.5D Selection</button>
      <button type="button" class="btn btn-sync" id="syncEditorAllBtn">Load Full 2.5D Model</button>
      <button type="button" class="btn" id="loadUxmlBtn">Load .UXML</button>
      <div class="seg" id="sampleSwitch">
        <button type="button" data-sample="uploaded" id="sampleUploadedBtn" style="display:none">Loaded UXML</button>
        <button type="button" data-sample="sample4" class="active">Sample 4</button>
        <button type="button" data-sample="pr101">PR-101 (12-Bay)</button>
      </div>
      <div class="seg" id="presetSwitch">
        <button type="button" data-preset="BS_EN" class="active">BS/EN S355</button>
        <button type="button" data-preset="AISC">AISC A992</button>
      </div>
    </div>
  </div>
  <div class="warn-strip">
    <div class="warn-chips" id="warnChips"></div>
    <div style="display:flex;gap:6px;">
      <button type="button" class="btn btn-warn" id="acceptFallbacksBtn">Accept Fallbacks &rarr; 3-Sheet A3</button>
      <button type="button" class="btn" id="resetBtn">Reset</button>
    </div>
  </div>
  <div class="workspace">
    <div class="canvas-pane">
      <div class="canvas-toolbar">
        <div class="seg seg-light" id="modeTabs">
          <button type="button" data-mode="bent" class="active">1. Typical Bent Section</button>
          <button type="button" data-mode="plan">2. Rack Plan Level &times; Zone</button>
          <button type="button" data-mode="pdf">3. Live 3-Sheet A3 CAD + MTO</button>
        </div>
        <div class="pill-bar" id="contextPills"></div>
      </div>
      <div class="stage">
        <div id="interactiveStage">
          <div class="svg-frame" id="svgContainer"></div>
          <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:8px;justify-content:space-between;align-items:center;">
            <div class="pill-bar" id="quickClickActions"></div>
            <div class="pill-bar" id="blastRadiusBar"></div>
          </div>
        </div>
        <div id="pdfPreviewStage" class="cad-sheets-wrap" style="display:none;"></div>
      </div>
      <div class="inspector-bar">
        <div id="inspectorMsg"><strong>Click amber hotspots on the SVG</strong> to cycle engineering holds; unresolved fields emit non-blocking Warnings.</div>
        <button type="button" class="btn" id="revertFallbackBtn">Revert Focused</button>
      </div>
    </div>
    <div class="side-pane">
      <div class="sec-card">
        <h3><span>Live Reconciled MTO</span><span id="mtoModeTag">Source Cuts + Plates</span></h3>
        <div class="mini-kpi">
          <div class="kpi-box"><div class="lbl">Rolled Steel (Cut)</div><div class="val" id="kpiRolled">0 kg</div></div>
          <div class="kpi-box"><div class="lbl">Plate Gross (7850)</div><div class="val" id="kpiPlates">0 kg</div></div>
          <div class="kpi-box"><div class="lbl">Gross Steel Subtotal</div><div class="val" id="kpiGross">0 kg</div></div>
          <div class="kpi-box"><div class="lbl">Bolts / Linear Weld</div><div class="val" id="kpiFasteners">0 pcs</div></div>
        </div>
      </div>
      <div class="kb-meter"><span>Keyboard Cap (All Skippable)</span><span class="pill-badge badge-info" id="kbUsedBadge">0 / 10</span></div>
      <div class="sec-card">
        <h3><span>1. Project &amp; Doc Ref</span><span>#1–3</span></h3>
        <div class="field-grid">
          <div class="field"><label>Project ID <span>#1</span></label><input type="text" id="kb_projectId" placeholder="PLANT-SAMPLE-4" /></div>
          <div class="field"><label>Model Tag <span>#2</span></label><input type="text" id="kb_modelId" placeholder="RACK-BAY-01" /></div>
          <div class="field full"><label>Calc Doc Ref <span>#3</span></label><input type="text" id="kb_calcRef" placeholder="WARN: CALC-REF-PENDING" /></div>
        </div>
      </div>
      <div class="sec-card">
        <h3><span>2. Plant Tie-In &amp; Grids</span><span>#4–8</span></h3>
        <div class="field-grid">
          <div class="field"><label>Origin E (mm) <span>#4</span></label><input type="number" id="kb_originE" placeholder="0" /></div>
          <div class="field"><label>Origin N (mm) <span>#5</span></label><input type="number" id="kb_originN" placeholder="0" /></div>
          <div class="field full"><label>Base EL (mm) <span>#6</span></label><input type="number" id="kb_originEL" placeholder="0" /></div>
          <div class="field"><label>Start X-Grid <span>#7</span></label><input type="text" id="kb_gridX" maxlength="3" placeholder="1" /></div>
          <div class="field"><label>Start Y-Grid <span>#8</span></label><input type="text" id="kb_gridY" maxlength="3" placeholder="A" /></div>
        </div>
      </div>
      <div class="sec-card">
        <h3><span>3. Joint Force Override</span><span>#9–10</span></h3>
        <div class="field-grid">
          <div class="field"><label>Shear (kN) <span>#9</span></label><input type="number" id="kb_shearKn" placeholder="Gen. Note" /></div>
          <div class="field"><label>Moment (kN-m) <span>#10</span></label><input type="number" id="kb_momentKnm" placeholder="If Moment" /></div>
        </div>
      </div>
    </div>
  </div>
  <div class="footer">
    <div id="planFooterStatus" style="font-size:11px;color:var(--muted)">Ready — supports UXML v1, UXML v2.1, and 2.5D Editor sync.</div>
    <div style="display:flex;gap:6px;flex-wrap:wrap;">
      <button type="button" class="btn" id="exportCsvBtn">16-Row MTO (.csv)</button>
      <button type="button" class="btn" id="exportUxmlBtn">Full UXML v2.1 (.uxml)</button>
      <button type="button" class="btn" id="exportSvgBtn">Active Sheet (.svg)</button>
      <button type="button" class="btn btn-primary" id="exportPdfBtn">Download 3-Sheet A3 (.pdf)</button>
      <button type="button" class="btn" id="printPdfBtn">Print A3</button>
    </div>
  </div>
</div>`;
}
