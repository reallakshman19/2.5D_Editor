// Self-contained UI markup and stylesheet for the 3D ISO Studio popup using shared HiFi theme tokens.
import { SHARED_HIFI_TOKENS } from '../shared/popup-dialog-host.js';

export const ISO_STUDIO_CSS = `
  ${SHARED_HIFI_TOKENS}
  body { overflow:hidden; height:100vh; }
  .app { display:grid; grid-template-columns:368px minmax(0, 1fr); grid-template-rows:auto minmax(0, 1fr) minmax(72px, auto); height:100vh; min-height:0; }
  header {
    grid-column:1 / -1; background:var(--panel); border-bottom:1px solid var(--border);
    display:flex; align-items:center; justify-content:space-between; padding:6px 12px; gap:8px; flex-wrap:wrap; min-height:48px;
  }
  .brand { display:flex; align-items:center; gap:8px; font-weight:700; font-size:14px; white-space:nowrap; }
  .badge { background:rgba(56,189,248,0.16); color:var(--accent); border:1px solid rgba(56,189,248,0.35); padding:2px 8px; border-radius:999px; font-size:11px; }
  .clash-pill { padding:2px 8px; border-radius:999px; font-size:11px; font-weight:700; }
  .clash-pill.ok { background:rgba(34,197,94,0.16); color:#4ade80; border:1px solid rgba(34,197,94,0.4); }
  .clash-pill.warn { background:rgba(245,158,11,0.18); color:#fbbf24; border:1px solid rgba(245,158,11,0.4); }
  .top-actions { display:flex; align-items:center; gap:6px; flex-wrap:wrap; }
  .head-wrap { grid-column:1 / -1; display:flex; flex-direction:column; }
  aside { background:var(--panel); border-right:1px solid var(--border); overflow-y:auto; min-height:0; padding:10px 10px 18px; display:flex; flex-direction:column; gap:8px; }
  aside > .scope-banner, aside > .section { flex-shrink:0; }
  .scope-banner { background:linear-gradient(135deg, rgba(2,132,199,0.20), rgba(15,23,42,0.9)); border:1px solid rgba(56,189,248,0.42); border-radius:8px; padding:8px 10px; display:flex; flex-direction:column; gap:6px; }
  .scope-top { display:flex; justify-content:space-between; align-items:center; font-weight:700; font-size:11px; color:var(--accent); }
  .section { background:var(--panel2); border:1px solid var(--border); border-radius:8px; overflow:hidden; }
  .sec-head { padding:7px 10px; background:rgba(15,23,42,0.55); border-bottom:1px solid var(--border); font-weight:700; font-size:11px; letter-spacing:0.35px; text-transform:uppercase; color:var(--accent); display:flex; justify-content:space-between; align-items:center; cursor:pointer; user-select:none; }
  .sec-body { padding:8px 10px; display:flex; flex-direction:column; gap:7px; }
  .sec-body.collapsed { display:none; }
  .row { display:flex; gap:6px; align-items:center; flex-wrap:wrap; }
  .field { display:flex; flex-direction:column; gap:3px; flex:1; min-width:85px; }
  label { font-size:11px; color:var(--muted); display:flex; justify-content:space-between; align-items:center; gap:6px; }
  input[type="text"], input[type="number"], select { width:100%; background:#0f172a; color:var(--text); border:1px solid var(--border); border-radius:5px; padding:4px 7px; font-size:11px; }
  input[type="range"] { width:100%; accent-color:var(--accent); }
  .chk-grid { display:grid; grid-template-columns:1fr 1fr; gap:4px 8px; }
  .chk-grid label, label.chk { justify-content:flex-start; color:var(--text); cursor:pointer; font-size:11px; }
  .tok-bar { display:flex; flex-wrap:wrap; gap:4px; }
  .tok { background:#0f172a; border:1px solid #475569; color:var(--accent); border-radius:4px; padding:2px 5px; font-size:10px; font-family:monospace; cursor:pointer; }
  .tok:hover { background:#1e3a5f; }
  .layer-row { display:grid; grid-template-columns:22px 1fr 30px; align-items:center; gap:6px; padding:2px 0; }
  .layer-row input[type="color"] { width:28px; height:20px; border:none; background:none; cursor:pointer; }
  .subhead { font-size:10px; font-weight:700; color:var(--muted); text-transform:uppercase; letter-spacing:0.35px; border-top:1px solid var(--border); padding-top:6px; margin-top:2px; }
  canvas#heatmapCanvas { width:100%; height:24px; border-radius:4px; border:1px solid var(--border); cursor:pointer; display:block; }
  main { display:flex; flex-direction:column; background:#0b1120; overflow:hidden; position:relative; min-height:0; min-width:0; }
  .toolbar { min-height:40px; height:auto; background:rgba(17,24,39,0.92); border-bottom:1px solid var(--border); display:flex; align-items:center; justify-content:space-between; padding:5px 12px; gap:8px; flex-wrap:wrap; flex-shrink:0; }
  .tool-group { display:flex; align-items:center; gap:5px; }
  .canvas-wrap { flex:1; display:flex; align-items:center; justify-content:center; padding:12px; overflow:hidden; background-image:radial-gradient(#1e293b 1px, transparent 1px); background-size:18px 18px; }
  canvas#preview { background:#fff; box-shadow:0 12px 42px rgba(0,0,0,0.65); border-radius:3px; cursor:grab; }
  canvas#preview.rot1axis { cursor:ew-resize; }
  .grid-wrap { display:none; flex:1; overflow-y:auto; padding:14px; grid-template-columns:repeat(auto-fill, minmax(380px, 1fr)); gap:14px; align-content:start; }
  .grid-wrap.show { display:grid; }
  .grid-card { background:var(--panel2); border:1px solid var(--border); border-radius:8px; overflow:hidden; display:flex; flex-direction:column; }
  .grid-card.active { border-color:var(--accent); box-shadow:0 0 0 2px rgba(56,189,248,0.35); }
  .grid-card-head { padding:7px 10px; background:rgba(15,23,42,0.75); border-bottom:1px solid var(--border); display:flex; justify-content:space-between; font-size:12px; font-weight:700; }
  .grid-card-body { padding:8px; display:flex; justify-content:center; background:#0b1120; cursor:pointer; }
  footer.sheet-bar { grid-column:1 / -1; background:var(--panel2); border-top:1px solid var(--border); display:flex; align-items:center; padding:8px 12px; gap:10px; overflow-x:auto; }
  .sheet-tabs { display:flex; align-items:center; gap:7px; flex:1; overflow-x:auto; }
  .sheet-tab { min-width:155px; max-width:225px; background:#1e293b; border:1px solid var(--border); border-radius:7px; padding:6px 9px; cursor:pointer; flex-shrink:0; }
  .sheet-tab.active { background:rgba(2,132,199,0.22); border-color:var(--accent); }
  .st-top { display:flex; justify-content:space-between; font-weight:700; font-size:11px; color:var(--accent); }
  .st-sub { font-size:11px; color:var(--text); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; margin-top:2px; }
  .st-meta { font-size:10px; color:var(--muted); margin-top:1px; }
  .drop-overlay { display:none; position:fixed; inset:0; background:rgba(2,132,199,0.28); border:3px dashed var(--accent); z-index:99; align-items:center; justify-content:center; font-size:18px; font-weight:700; color:#fff; }
  .drop-overlay.show { display:flex; }
`;

export function buildIsoStudioBodyHtml() {
  return `
<div class="drop-overlay" id="dropOverlay">Drop 3D .DXF, .DWF/.XML metadata, or sheet_plan_v7.json</div>
<div class="app">
  <div class="head-wrap">
  <header>
    <div class="brand">
      <span>3D ISO Studio</span>
      <span class="badge" id="modelBadge">No model</span>
      <span class="clash-pill ok" id="clashHeaderPill">3D:0 | Hard:0</span>
      <span id="statsPill" style="font-size:11px;color:var(--muted)">Ready</span>
    </div>
    <div class="top-actions">
      <input type="file" id="dxfFileInput" accept=".dxf" hidden />
      <input type="file" id="dwfFileInput" accept=".dwf,.xml" hidden />
      <input type="file" id="planFileInput" accept=".json" hidden />
      <button class="btn sm primary" id="btnSyncSel" title="Pull current selected geometry from the editor">Sync Selection</button>
      <button class="btn sm" id="btnSyncAll" title="Pull full model from the editor">Load Smart 2D Model</button>
      <button class="btn sm" id="btnLoadDxf">Load .DXF</button>
      <button class="btn sm" id="btnLoadDwf">Load .DWF/.XML</button>
      <button class="btn sm" id="btnSavePlan">Save Plan</button>
      <button class="btn sm" id="btnLoadPlan">Load Plan</button>
      <button class="btn sm" id="btnExportCsv">MTO CSV</button>
      <button class="btn sm" id="btnExportSvg">SVG</button>
      <button class="btn success" id="btnExportPdf">Export PDF</button>
      <button class="btn sm danger" id="btnCloseStudio">Close</button>
    </div>
  </header>
  <div class="studio-toast" id="isoErrorToast"><span id="isoErrorMsg"></span><button type="button" class="btn sm" id="isoDismissErr">Dismiss</button></div>
  </div>
  <aside>
    <div class="scope-banner">
      <div class="scope-top"><span id="activeScopeBanner">Editing: Sheet 1</span><span class="badge" id="overrideCountBadge">Defaults</span></div>
      <div class="row">
        <button class="btn sm primary" id="btnApplyStyleAll">Apply Style &rarr; All</button>
        <button class="btn sm" id="btnResetPageStyle">Reset Page</button>
      </div>
    </div>
    <div class="section">
      <div class="sec-head" data-sec="1"><span>1. Page 1-Axis Rotation &amp; Clash Heatmap</span><span>&#9662;</span></div>
      <div class="sec-body">
        <div class="row">
          <div class="field"><label>Rotation Axis</label><select id="camRotAxis"><option value="Y" selected>Y-Up Vertical</option><option value="Z">Z-Axis</option><option value="X">X-Axis</option></select></div>
          <div class="field"><label>HLR Quality</label><select id="hlrMode"><option value="hlr" selected>Exact HLR</option><option value="wire">Fast Wireframe</option></select></div>
        </div>
        <label>Angle <span id="rotAngleVal">-135°</span></label>
        <input type="range" id="camRotAngle" min="-180" max="180" step="1" value="-135" />
        <canvas id="heatmapCanvas" width="320" height="24"></canvas>
        <div class="row">
          <button class="btn sm primary" id="qSW">-135° SW</button><button class="btn sm" id="qNW">-45° NW</button>
          <button class="btn sm" id="qNE">+45° NE</button><button class="btn sm" id="qSE">+135° SE</button>
        </div>
        <div class="row">
          <button class="btn sm" id="btnNudgeLeft">&larr; 15°</button><button class="btn sm" id="btnNudgeRight">15° &rarr;</button>
          <button class="btn sm success" id="btnSnapZeroClash">Auto-Snap 0</button><button class="btn sm" id="btnApplyCamAll">Angle &rarr; All</button>
        </div>
        <div class="row"><label class="chk"><input type="checkbox" id="optLockIsoElev" checked /> Lock Iso (35.3°)</label></div>
        <div id="elevWrap" style="display:none"><label>Elevation <span id="elevVal">35.3°</span></label><input type="range" id="camElev" min="-75" max="75" step="0.5" value="35.264" /></div>
        <label>3D Support Size <span id="suppScaleVal">1.0×</span></label>
        <input type="range" id="supportScale" min="0.5" max="4.0" step="0.1" value="1.0" />
        <div class="row">
          <button class="btn sm primary" id="btnPreset1xStd">1× CAD Std</button><button class="btn sm" id="btnPresetEnlarged">1.5× Enlarged</button>
          <button class="btn sm success" id="btnAutoOptPage">Auto 0-Clash</button>
        </div>
      </div>
    </div>
    <div class="section">
      <div class="sec-head" data-sec="2"><span>2. Pipe &amp; Fitting Representation</span><span>&#9662;</span></div>
      <div class="sec-body">
        <div class="row"><button class="btn sm" id="btnRepSolid">(a) Solid Line</button><button class="btn sm primary" id="btnRepProfile">(b) Profile (3D)</button></div>
        <div id="solidLineOpts" style="display:none">
          <label>Solid Width <span id="solidLwVal">0.85 mm</span></label><input type="range" id="solidLineWidthMm" min="0.30" max="2.20" step="0.05" value="0.85" />
          <label>Symbol Scale <span id="fitSymScaleVal">1.00×</span></label><input type="range" id="fittingSymScale" min="0.50" max="2.20" step="0.05" value="1.00" />
          <label class="chk"><input type="checkbox" id="optShowWeldDots" checked /> Weld Joint Dots</label>
        </div>
        <div class="subhead">Continuation Context (Grey)</div>
        <label>Ghost Extent <span id="ghostPctVal">25%</span></label><input type="range" id="ghostExtentPct" min="0" max="40" step="1" value="25" />
        <div class="row"><label class="chk"><input type="checkbox" id="optGhostShowSupp" /> Ghost Supports</label><label class="chk"><input type="checkbox" id="optGhostDashed" /> Dashed Grey</label></div>
      </div>
    </div>
    <div class="section">
      <div class="sec-head" data-sec="3"><span>3. Dimensions &amp; Annotations</span><span>&#9662;</span></div>
      <div class="sec-body">
        <div class="row">
          <div class="field"><label>Dim Mode</label><select id="optDimMode"><option value="full" selected>Full Chains</option><option value="overall">Overall Only</option><option value="off">Off</option></select></div>
          <div class="field"><label>Terminator</label><select id="optDimTerminator"><option value="tick" selected>Tick</option><option value="arrow">Arrow</option></select></div>
        </div>
        <label>Dim Text <span id="dimFontVal">2.80 mm</span></label><input type="range" id="dimFontSizeMm" min="1.4" max="10.0" step="0.1" value="2.8" />
        <label>Line Callout</label><input type="text" id="lineTemplate" value="{NominalBore} -{Pipeline}" />
        <div class="row"><label class="chk"><input type="checkbox" id="optShowLineLbl" checked /> Lines</label><label class="chk"><input type="checkbox" id="optShowSuppLbl" checked /> Supports</label><label class="chk"><input type="checkbox" id="optShowFitLbl" /> Fittings</label><label class="chk"><input type="checkbox" id="optShowContLbl" checked /> Cont.</label></div>
        <label>Support Callout</label><input type="text" id="suppTemplate" value="{ComponentId} ({Type} / {SupportKind})" />
        <label>Support Font <span id="suppFontVal">2.60 mm</span></label><input type="range" id="suppFontSizeMm" min="1.4" max="8.0" step="0.05" value="2.6" />
        <label>Text Scale <span id="annoScaleVal">1.00×</span></label><input type="range" id="annoScale" min="0.7" max="2.2" step="0.05" value="1.0" />
      </div>
    </div>
    <div class="section">
      <div class="sec-head" data-sec="4"><span>4. MTO, Paper &amp; Splits</span><span>&#9662;</span></div>
      <div class="sec-body">
        <div class="row">
          <div class="field"><label>MTO Corner</label><select id="mtoPos"><option value="tl" selected>Top-Left</option><option value="tr">Top-Right</option><option value="bl">Bottom-Left</option><option value="br">Bottom-Right</option><option value="off">Hidden</option></select></div>
          <div class="field"><label>Scale</label><select id="scaleMode"><option value="auto" selected>Auto Fit</option><option value="15">1:15</option><option value="20">1:20</option><option value="25">1:25</option><option value="30">1:30</option><option value="50">1:50</option></select></div>
        </div>
        <div class="row"><label class="chk"><input type="checkbox" id="optMtoGrpSupp" checked /> Group Supports</label><label class="chk"><input type="checkbox" id="optMtoSplitFE" /> Split FAB/ERECT</label></div>
        <div class="row">
          <div class="field"><label>Paper</label><select id="paperSize"><option value="A3" selected>A3</option><option value="A4">A4</option><option value="A2">A2</option><option value="ANSIB">ANSI B</option></select></div>
          <div class="field"><label>Plot Mode</label><select id="plotMode"><option value="color" selected>Color</option><option value="printdark">Dark CAD</option><option value="mono">Mono</option><option value="blueprint">Blueprint</option></select></div>
        </div>
        <label>Drawing No</label><input type="text" id="tbDwgNo" value="ISO-MODEL-3D" />
        <label>Title</label><input type="text" id="tbTitle" value="3D ANNOTATED PIPING ISOMETRIC" />
        <div class="row"><button class="btn sm primary" id="presetSplit5">Split 5</button><button class="btn sm" id="presetPerLine4">Per-Line</button><button class="btn sm" id="presetSingle">Single</button></div>
        <div class="row"><select id="splitJunctionSelect"></select><button class="btn sm" id="btnSplitHere">Split</button><button class="btn sm" id="btnMergeSheets">Merge</button></div>
      </div>
    </div>
    <div class="section">
      <div class="sec-head" data-sec="5"><span>5. Layers &amp; Colors</span><span>&#9662;</span></div>
      <div class="sec-body collapsed" id="layerControls"></div>
    </div>
  </aside>
  <main>
    <div class="toolbar">
      <div class="tool-group">
        <button class="btn sm primary" id="viewSingleBtn">Single Sheet</button><button class="btn sm" id="viewGridBtn">Grid Preview</button>
        <button class="btn sm primary" id="toolRot1Btn">1-Axis Spin</button><button class="btn sm" id="toolPanBtn">Pan</button>
        <button class="btn sm" id="toolDragLblBtn">Move Labels</button><button class="btn sm" id="toolCropBtn">Crop Detail</button>
        <button class="btn sm" id="btnResetView">Fit</button>
      </div>
      <span id="sheetStatsBar" style="font-size:11px;color:var(--muted)">Ready</span>
    </div>
    <div class="canvas-wrap" id="canvasWrap"><canvas id="preview"></canvas></div>
    <div class="grid-wrap" id="gridWrap"></div>
  </main>
  <footer class="sheet-bar">
    <div class="sheet-tabs" id="sheetTabs"></div>
    <div style="display:flex;gap:5px;flex-shrink:0;">
      <button class="btn sm" id="btnAddSheet">+ Add</button><button class="btn sm" id="btnDupSheet">Dup</button><button class="btn sm danger" id="btnDelSheet">Del</button>
    </div>
  </footer>
</div>`;
}
