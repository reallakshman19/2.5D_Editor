const CSS=`#macro-terminal{position:relative;width:100%;max-height:100%;display:flex;flex-direction:column;overflow:hidden;background:rgba(10,14,26,.97);border-top:1px solid #3a4255;color:#e8eaf0;font-family:monospace;font-size:12px;z-index:120;box-shadow:0 -10px 24px rgba(0,0,0,.25)}#macro-terminal.mt-hifi{border-top:none;box-shadow:none}#macro-terminal .mt-hdr{display:flex;align-items:center;gap:8px;padding:8px 10px;border-bottom:1px solid #3a4255}#macro-terminal .mt-title{font-weight:600;color:#f59e0b}#macro-terminal .mt-badge{font-size:11px;color:#94a3b8;opacity:.85}#macro-terminal .mt-hist{margin-left:auto;font-size:11px;color:#94a3b8}#macro-terminal .mt-out{flex:1 1 auto;min-height:56px;max-height:140px;overflow:auto;padding:8px 10px}#macro-terminal .mt-panel{flex:0 1 auto;max-height:195px;overflow:auto;border-top:1px solid rgba(58,66,85,.5);padding:8px 10px;background:rgba(15,23,42,.75)}#macro-terminal .mt-bar{display:flex;flex-wrap:wrap;align-items:center;gap:6px 8px;margin-bottom:4px}#macro-terminal .mt-grp{display:flex;flex-wrap:wrap;align-items:center;gap:5px;padding:3px 6px;border:1px solid rgba(58,66,85,.55);border-radius:5px;background:rgba(10,14,26,.45)}#macro-terminal .mt-lbl{font-weight:600;color:#93c5fd;font-size:10px;text-transform:uppercase}#macro-terminal .mt-chk{display:flex;align-items:center;gap:4px;color:#cbd5e1;font-size:11px}#macro-terminal .mt-btn{border:1px solid #3a4255;background:#252a3a;color:#e8eaf0;border-radius:4px;cursor:pointer;padding:2px 7px;font-family:inherit;font-size:11px}#macro-terminal .mt-btn--run{background:#1f3b2d;color:#bbf7d0}#macro-terminal .mt-btn--lint{background:#273449;color:#bfdbfe}#macro-terminal .mt-btn--info{background:#252a3a;color:#bfdbfe}#macro-terminal .mt-btn--save{background:#17324a;color:#bfdbfe}#macro-terminal .mt-btn--meta{background:#1f2f46;color:#bfdbfe}#macro-terminal .mt-btn--danger{background:#3a1f1f;color:#fecaca}#macro-terminal .mt-btn--warn{background:#2e2a1f;color:#fde68a}#macro-terminal .mt-in{min-width:150px;background:#070b14;border:1px solid #3a4255;border-radius:4px;color:#e8eaf0;font-family:monospace;font-size:11px;padding:4px 6px}#macro-terminal .mt-in--name{min-width:160px}#macro-terminal .mt-in--select{max-width:260px}#macro-terminal .mt-in--mode{min-width:85px;max-width:110px}#macro-terminal .mt-ta{width:100%;min-height:68px;max-height:110px;resize:vertical;background:#070b14;border:1px solid #3a4255;border-radius:6px;color:#e8eaf0;font-family:monospace;font-size:12px;padding:8px;box-sizing:border-box}#macro-terminal .mt-row{display:flex;align-items:center;gap:8px;padding:8px 10px;border-top:1px solid rgba(58,66,85,.5);flex-shrink:0;background:rgba(10,14,26,.97)}#macro-terminal .mt-prompt{color:#f59e0b}#macro-terminal .mt-cmd{flex:1;background:transparent;border:none;outline:none;color:#e8eaf0;font-family:monospace;font-size:12px}`;
const HTML = `<style>${CSS}</style>
  <div id="macro-header" class="mt-hdr">
    <span class="mt-title">⌨ MACRO TERMINAL</span>
    <span id="macro-route-badge" class="mt-badge">idle</span>
    <span class="mt-hist">History: <span id="macro-history-count">0</span> cmds</span>
    <button id="macro-script-toggle" type="button" class="mt-btn">Script</button>
    <button id="macro-run-script" type="button" class="mt-btn mt-btn--run">Run</button>
    <button id="macro-toggle" type="button" class="mt-btn">▼</button>
  </div>
  <div id="macro-output" class="mt-out"></div>
  <div id="macro-script-panel" class="mt-panel" style="display:none;">
    <div class="mt-bar">
      <div class="mt-grp">
        <span class="mt-lbl">Script</span>
        <label class="mt-chk"><input id="macro-script-stop-on-error" type="checkbox" checked>Stop on error</label>
        <label class="mt-chk"><input id="macro-script-lint-before-run" type="checkbox" checked>Lint before run</label>
        <button id="macro-script-example" type="button" class="mt-btn">Example</button>
        <button id="macro-script-lint" type="button" class="mt-btn mt-btn--lint">Lint</button>
        <button id="macro-run-atomic-engineering" type="button" class="mt-btn mt-btn--run" title="Run supported engineering script commands in one Undo step. A failure applies nothing.">Run engineering batch atomically</button>
        <button id="macro-script-clear" type="button" class="mt-btn">Clear</button>
      </div>
      <div class="mt-grp">
        <span class="mt-lbl">Reports</span>
        <button id="macro-script-export" type="button" class="mt-btn">Export Run</button>
        <button id="macro-script-export-lint" type="button" class="mt-btn mt-btn--info">Export Lint</button>
        <button id="macro-script-export-blocked" type="button" class="mt-btn mt-btn--danger">Export Blocked</button>
      </div>
      <div class="mt-grp">
        <span class="mt-lbl">Library</span>
        <input id="macro-script-library-name" class="mt-in mt-in--name" placeholder="Script name">
        <input id="macro-script-library-tags" class="mt-in" placeholder="Tags: route, edit">
        <input id="macro-script-library-filter" class="mt-in" placeholder="Filter scripts">
        <select id="macro-script-library-select" class="mt-in mt-in--select"></select>
        <button id="macro-script-library-save" type="button" class="mt-btn mt-btn--save">Save Script</button>
        <button id="macro-script-library-update-meta" type="button" class="mt-btn mt-btn--meta">Update Meta</button>
        <button id="macro-script-library-load" type="button" class="mt-btn">Load</button>
        <button id="macro-script-library-delete" type="button" class="mt-btn mt-btn--danger">Delete</button>
        <button id="macro-script-library-export" type="button" class="mt-btn">Export Library</button>
        <select id="macro-script-library-import-mode" class="mt-in mt-in--mode"><option value="merge">Merge</option><option value="replace">Replace</option></select>
        <button id="macro-script-library-import" type="button" class="mt-btn mt-btn--warn">Import Library</button>
        <input id="macro-script-library-file" type="file" accept="application/json,.json" style="display:none;">
      </div>
    </div>
    <textarea id="macro-script-textarea" class="mt-ta" spellcheck="false" placeholder="LINE START=0,0,0 X1000&#10;ROUTES&#10;USE_ROUTE LAST"></textarea>
  </div>
  <div id="macro-input-row" class="mt-row">
    <span class="mt-prompt">›</span>
    <input id="macro-input" class="mt-cmd" autocomplete="off" spellcheck="false" placeholder="PIPE 0,0,0 3000,0,0 OD=168.3">
  </div>`;
const IDS = {
  input: '#macro-input', output: '#macro-output', toggle: '#macro-toggle', badge: '#macro-route-badge', countEl: '#macro-history-count',
  scriptToggle: '#macro-script-toggle', runScriptBtn: '#macro-run-script', runAtomicBtn: '#macro-run-atomic-engineering',
  scriptPanel: '#macro-script-panel', scriptTextarea: '#macro-script-textarea',
  scriptStopOnError: '#macro-script-stop-on-error', scriptLintBeforeRun: '#macro-script-lint-before-run', scriptExample: '#macro-script-example', scriptLint: '#macro-script-lint', scriptClear: '#macro-script-clear',
  scriptExport: '#macro-script-export', scriptExportLint: '#macro-script-export-lint', scriptExportBlocked: '#macro-script-export-blocked', scriptLibraryName: '#macro-script-library-name',
  scriptLibraryTags: '#macro-script-library-tags', scriptLibraryFilter: '#macro-script-library-filter', scriptLibrarySelect: '#macro-script-library-select', scriptLibrarySave: '#macro-script-library-save',
  scriptLibraryUpdateMeta: '#macro-script-library-update-meta', scriptLibraryLoad: '#macro-script-library-load', scriptLibraryDelete: '#macro-script-library-delete', scriptLibraryExport: '#macro-script-library-export',
  scriptLibraryImportMode: '#macro-script-library-import-mode', scriptLibraryImport: '#macro-script-library-import', scriptLibraryFile: '#macro-script-library-file', inputRow: '#macro-input-row',
};

export function createMacroTerminalHost(container) {
  const host = document.createElement('div');
  const isHiFiTray = container.id === 'hifi-macro-tray';
  host.id = 'macro-terminal';
  if (isHiFiTray) host.classList.add('mt-hifi');
  else if (host.style) {
    Object.assign(host.style, { position: 'absolute', left: '0', right: '0', bottom: '0', top: 'auto', inset: 'auto 0 0 0' });
  }
  host.innerHTML = HTML;
  if (container.style) container.style.position ||= 'relative';
  container.appendChild(host);
  const elements = Object.fromEntries(Object.entries(IDS).map(([key, selector]) => [key, host.querySelector(selector)]));
  return { host, elements };
}
