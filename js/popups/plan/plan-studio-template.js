// Self-contained UI markup and HiFi dark stylesheet for UXML Plan Drawing Studio.
import { SHARED_HIFI_TOKENS } from '../shared/popup-dialog-host.js';

export const PLAN_STUDIO_CSS = `
  ${SHARED_HIFI_TOKENS}
  body { overflow:hidden; height:100vh; }
  .app-shell { display:flex; flex-direction:column; height:100vh; width:100%; background:var(--bg); overflow:hidden; }
  .topbar { display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:10px; padding:8px 14px; background:var(--panel); border-bottom:1px solid var(--border); flex-shrink:0; }
  .title-wrap h1 { margin:0; font-size:14px; font-weight:700; display:flex; align-items:center; flex-wrap:wrap; gap:8px; color:var(--text); }
  .title-wrap p { margin:2px 0 0; font-size:11px; color:var(--muted); }
  .pill-badge { display:inline-flex; align-items:center; gap:4px; padding:2px 8px; border-radius:999px; font-size:10.5px; font-weight:700; }
  .badge-warn { background:rgba(245,158,11,0.16); color:#fbbf24; border:1px solid rgba(245,158,11,0.45); }
  .badge-ok { background:rgba(34,197,94,0.16); color:#4ade80; border:1px solid rgba(34,197,94,0.4); }
  .badge-info { background:rgba(56,189,248,0.16); color:#38bdf8; border:1px solid rgba(56,189,248,0.4); }
  .top-controls { display:flex; flex-wrap:wrap; gap:6px; align-items:center; }
  .seg { display:inline-flex; border:1px solid var(--border); border-radius:6px; overflow:hidden; background:var(--panel2); }
  .seg button { border:none; background:transparent; color:var(--muted); padding:5px 9px; font-size:11px; font-weight:600; cursor:pointer; }
  .seg button.active { background:var(--accent2); color:#fff; }
  .warn-strip { display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:8px; padding:7px 14px; background:rgba(180,83,9,0.14); border-bottom:1px solid rgba(245,158,11,0.35); flex-shrink:0; }
  .warn-chips { display:flex; flex-wrap:wrap; gap:5px; align-items:center; }
  .w-chip { display:inline-flex; align-items:center; gap:5px; padding:3px 8px; border-radius:999px; font-size:11px; font-weight:600; border:1px solid rgba(245,158,11,0.5); background:var(--panel2); color:#fbbf24; cursor:pointer; }
  .w-chip.resolved { border-color:rgba(34,197,94,0.5); background:rgba(21,128,61,0.22); color:#4ade80; }
  .w-chip.source { border-color:rgba(148,163,184,0.5); background:var(--panel2); color:var(--muted); }
  .w-chip.focused { box-shadow:0 0 0 2px var(--accent); }
  .workspace { display:grid; grid-template-columns:minmax(0, 1fr) 328px; flex:1; min-height:0; overflow:hidden; }
  .canvas-pane { display:flex; flex-direction:column; border-right:1px solid var(--border); background:#0b1120; min-width:0; min-height:0; }
  .canvas-toolbar { display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:8px; padding:8px 12px; background:var(--panel); border-bottom:1px solid var(--border); flex-shrink:0; }
  .pill-bar { display:flex; flex-wrap:wrap; gap:5px; align-items:center; }
  .pill-btn { padding:4px 9px; border-radius:999px; border:1px solid var(--border); background:var(--panel2); color:var(--text); font-size:11px; font-weight:600; cursor:pointer; }
  .pill-btn.active { background:var(--accent2); border-color:var(--accent); color:#fff; }
  .stage { padding:12px; flex:1; overflow:auto; min-height:0; }
  .svg-frame { background:#fff; border:1px solid var(--border); border-radius:8px; padding:10px; box-shadow:0 8px 28px rgba(0,0,0,0.45); }
  .svg-frame svg { width:100%; height:auto; display:block; }
  .hotspot { cursor:pointer; transition:opacity .12s; }
  .hotspot:hover { opacity:0.8; }
  .inspector-bar { display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:8px; padding:7px 12px; background:var(--panel); border-top:1px solid var(--border); font-size:11.5px; color:var(--text); flex-shrink:0; }
  .side-pane { padding:10px 12px; background:var(--panel); display:flex; flex-direction:column; gap:10px; overflow-y:auto; min-height:0; }
  .side-pane > .sec-card { flex-shrink:0; }
  .sec-card { border:1px solid var(--border); border-radius:8px; padding:8px 10px; background:var(--panel2); }
  .sec-card h3 { margin:0 0 6px; font-size:11px; text-transform:uppercase; letter-spacing:0.35px; color:var(--accent); display:flex; justify-content:space-between; }
  .mini-kpi { display:grid; grid-template-columns:1fr 1fr; gap:6px; }
  .kpi-box { background:var(--bg); border:1px solid var(--border); border-radius:6px; padding:5px 7px; }
  .kpi-box .lbl { font-size:10px; color:var(--muted); }
  .kpi-box .val { font-size:12px; font-weight:700; color:var(--text); font-variant-numeric:tabular-nums; }
  .field-grid { display:grid; grid-template-columns:1fr 1fr; gap:6px; }
  .field { display:flex; flex-direction:column; gap:2px; }
  .field.full { grid-column:1 / -1; }
  .field label { font-size:10.5px; font-weight:600; color:var(--muted); display:flex; justify-content:space-between; }
  .field input { width:100%; padding:4px 6px; border:1px solid var(--border); border-radius:5px; font-size:11.5px; background:var(--bg); color:var(--text); }
  .cad-sheets-wrap { display:flex; flex-direction:column; gap:12px; }
  .cad-sheet { background:#fff; border:1px solid #94a3b8; box-shadow:0 8px 24px rgba(0,0,0,0.4); }
  .cad-sheet svg { width:100%; height:auto; display:block; }
  .sht3-page { padding:14px 18px; background:#fff; color:#0f2238; border:1px solid #94a3b8; }
  .sht3-hdr { display:flex; justify-content:space-between; align-items:flex-start; margin-bottom:8px; }
  .sht3-hdr h2 { margin:0; font-size:14px; color:#0f2238; }
  .sht3-hdr .sub { font-size:10px; color:#64748b; }
  .sht3-hdr .draft { font-size:10.5px; font-weight:700; color:#c2590a; }
  table.mto-tbl { width:100%; border-collapse:collapse; font-size:10.5px; border:1px solid #0f2238; margin-bottom:10px; color:#0f2238; }
  table.mto-tbl th { background:#0f2238; color:#fff; padding:4px 6px; text-align:left; font-weight:700; }
  table.mto-tbl td { padding:4px 6px; border-bottom:1px solid #cbd5e1; }
  table.mto-tbl th.num, table.mto-tbl td.num { text-align:right; font-variant-numeric:tabular-nums; }
  table.mto-tbl tr.sub td { background:#f1f5f9; font-weight:700; }
  table.mto-tbl tr.total td { background:#dcebf7; font-weight:700; }
  table.mto-tbl tr.warn td { background:#fff7ed; font-weight:700; color:#c2590a; }
  .footer { display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:10px; padding:8px 14px; background:var(--panel); border-top:1px solid var(--border); flex-shrink:0; }
  .drop-overlay { display:none; position:fixed; inset:0; background:rgba(2,132,199,0.22); border:3px dashed var(--accent); z-index:99; align-items:center; justify-content:center; font-size:18px; font-weight:700; color:#fff; }
  .drop-overlay.show { display:flex; }
  @page { size: A3 landscape; margin: 5mm; }
  @media print { .topbar, .warn-strip, .canvas-toolbar, .inspector-bar, .side-pane, .footer, #interactiveStage { display:none !important; } .workspace { display:block; } #pdfPreviewStage { display:flex !important; } }
`;

export function buildPlanStudioBodyHtml() {
  return `
<div class="drop-overlay" id="planDropOverlay">Drop UXML v1 or UXML v2.1 (.uxml / .uxmlgz / .uxmlz / .xml) file</div>
<div class="app-shell">
  <div class="topbar">
    <div class="title-wrap">
      <h1>
        UXML Plan Drawing Studio
        <span class="pill-badge badge-info" id="schemaVersionBadge">Preset Mode</span>
        <span class="pill-badge badge-ok" id="ruleGateBadge">0 Hard Blockers</span>
        <span class="pill-badge badge-warn" id="warnCountBadge">6 Holds</span>
      </h1>
      <p>Drawings and quantities from UXML files or the model in the editor. What a file does not state is shown as a hold.</p>
    </div>
    <div class="top-controls">
      <input type="file" id="uxmlFileInput" accept=".uxml,.uxmlgz,.uxmlz,.gz,.xml" hidden />
      <button type="button" class="btn primary" id="syncEditorSelBtn">Sync Selection</button>
      <button type="button" class="btn" id="syncEditorAllBtn">Load Smart 2D Model</button>
      <button type="button" class="btn" id="loadUxmlBtn">Load .UXML / .GZ / .Z</button>
      <div class="seg" id="sampleSwitch">
        <button type="button" data-sample="uploaded" id="sampleUploadedBtn" style="display:none">Loaded UXML</button>
        <button type="button" data-sample="sample4" class="active">Sample 4</button>
        <button type="button" data-sample="pr101">PR-101 (12-Bay)</button>
      </div>
      <div class="seg" id="presetSwitch">
        <button type="button" data-preset="BS_EN" class="active">BS/EN S355</button>
        <button type="button" data-preset="AISC">AISC A992</button>
      </div>
      <button type="button" class="btn danger" id="btnCloseStudio">Close</button>
    </div>
  </div>
  <div class="studio-toast" id="planErrorToast"><span id="planErrorMsg"></span><button type="button" class="btn sm" id="planDismissErr">Dismiss</button></div>
  <div class="warn-strip">
    <div class="warn-chips" id="warnChips"></div>
    <div style="display:flex;gap:6px;">
      <button type="button" class="btn warn" id="acceptFallbacksBtn">Preview A3 Sheets</button>
      <button type="button" class="btn" id="resetBtn">Reset</button>
    </div>
  </div>
  <div class="workspace">
    <div class="canvas-pane">
      <div class="canvas-toolbar">
        <div class="seg" id="modeTabs">
          <button type="button" data-mode="bent" class="active">1. Cross Section</button>
          <button type="button" data-mode="plan">2. Plan Level &times; Zone</button>
          <button type="button" data-mode="pdf">3. A3 Sheets + MTO</button>
        </div>
        <div class="pill-bar" id="contextPills"></div>
      </div>
      <div class="stage">
        <div id="interactiveStage">
          <div class="svg-frame" id="svgContainer"></div>
          <div class="pill-bar" id="quickClickActions" style="margin-top:8px;"></div>
        </div>
        <div id="pdfPreviewStage" class="cad-sheets-wrap" style="display:none;"></div>
      </div>
      <div class="inspector-bar">
        <div id="inspectorMsg">Click amber hotspots on the drawing or hold chips above to update connections and MTO live.</div>
        <button type="button" class="btn" id="revertFallbackBtn">Revert Focused</button>
      </div>
    </div>
    <div class="side-pane">
      <div class="sec-card">
        <h3><span>Quantities</span><span id="mtoModeTag">Members + Plates</span></h3>
        <div class="mini-kpi">
          <div class="kpi-box"><div class="lbl">Rolled Steel</div><div class="val" id="kpiRolled">0 kg</div></div>
          <div class="kpi-box"><div class="lbl">Connection Plates</div><div class="val" id="kpiPlates">0 kg</div></div>
          <div class="kpi-box"><div class="lbl">Gross Steel</div><div class="val" id="kpiGross">0 kg</div></div>
          <div class="kpi-box"><div class="lbl">Bolts / Weld</div><div class="val" id="kpiFasteners">0 pcs</div></div>
        </div>
      </div>
      <div class="sec-card">
        <h3><span>Project &amp; Document Ref</span><span id="kbUsedBadge">0 / 10</span></h3>
        <div class="field-grid">
          <div class="field"><label>Project ID</label><input type="text" id="kb_projectId" placeholder="PLANT-SAMPLE-4" /></div>
          <div class="field"><label>Model Tag</label><input type="text" id="kb_modelId" placeholder="RACK-BAY-01" /></div>
          <div class="field full"><label>Calc Doc Ref</label><input type="text" id="kb_calcRef" placeholder="PENDING CALC REF" /></div>
        </div>
      </div>
      <div class="sec-card">
        <h3><span>Plant Tie-In &amp; Grids</span></h3>
        <div class="field-grid">
          <div class="field"><label>Origin E (mm)</label><input type="number" id="kb_originE" placeholder="0" /></div>
          <div class="field"><label>Origin N (mm)</label><input type="number" id="kb_originN" placeholder="0" /></div>
          <div class="field full"><label>Base EL (mm)</label><input type="number" id="kb_originEL" placeholder="0" /></div>
          <div class="field"><label>Start X-Grid</label><input type="text" id="kb_gridX" maxlength="3" placeholder="1" /></div>
          <div class="field"><label>Start Y-Grid</label><input type="text" id="kb_gridY" maxlength="3" placeholder="A" /></div>
        </div>
      </div>
      <div class="sec-card">
        <h3><span>General Joint Forces</span></h3>
        <div class="field-grid">
          <div class="field"><label>Shear (kN)</label><input type="number" id="kb_shearKn" placeholder="Gen. Note" /></div>
          <div class="field"><label>Moment (kN-m)</label><input type="number" id="kb_momentKnm" placeholder="If Moment" /></div>
        </div>
      </div>
    </div>
  </div>
  <div class="footer">
    <div id="planFooterStatus" style="font-size:11px;color:var(--muted)">Ready — load a UXML file or sync the model from the editor.</div>
    <div style="display:flex;gap:6px;flex-wrap:wrap;">
      <button type="button" class="btn" id="exportCsvBtn">MTO (.csv)</button>
      <button type="button" class="btn" id="exportUxmlBtn">UXML (.uxml)</button>
      <button type="button" class="btn" id="exportUxmlGzBtn">UXML.GZ (.uxmlgz)</button>
      <button type="button" class="btn" id="exportUxmlZBtn">UXMLZ (.uxmlz)</button>
      <button type="button" class="btn" id="exportSvgBtn">Active Sheet (.svg)</button>
      <button type="button" class="btn primary" id="exportPdfBtn">Download A3 Sheets (.pdf)</button>
      <button type="button" class="btn" id="printPdfBtn">Print A3</button>
    </div>
  </div>
</div>`;
}
