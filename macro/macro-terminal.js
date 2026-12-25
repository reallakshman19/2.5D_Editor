import {runAtomicEngineeringScript} from './macro-atomic-engineering.js';
import { executeMacro, executeMacroScriptReport, executeMacroAsync, executeMacroScriptReportAsync, lintMacroScript } from './macro-engine.js';
import { formatMacroScriptSummary } from './macro-script-report.js';
import { formatMacroScriptLintSummary } from './macro-script-lint.js';
import { createMacroScriptRunBlockedReport, formatMacroScriptRunBlockedSummary, normalizeMacroScriptRunOptions, shouldRunMacroScriptAfterLint } from './macro-script-run-policy.js';
import { createMacroReportDownloadPayload } from './macro-report-io.js';
import { buildMacroScriptExample, createMacroScriptDownloadPayload, normalizeMacroScriptText } from './macro-script-io.js';
import {
  buildDefaultMacroScriptLibrary, createMacroScriptLibraryDownloadPayload, filterMacroScriptLibrary, findMacroScriptLibraryEntry,
  formatMacroScriptLibraryOptionLabel, formatMacroScriptTags, importMacroScriptLibraryJson, loadMacroScriptLibraryFromStorage,
  parseMacroScriptTags, removeMacroScriptLibraryEntry, saveMacroScriptLibraryToStorage, sortMacroScriptLibrary,
  updateMacroScriptLibraryEntryMetadata, upsertMacroScriptLibraryEntry, validateMacroScriptLibraryImportJson,
} from './macro-script-library.js';
import { emit } from '../core/event-bus.js';
import { pushHistory, undoLast, redoLast, historyCount } from './macro-history.js';
import { createMacroTerminalHost } from './macro-terminal-ui.js';
import { buildMacroHelpLines } from './macro-utils.js';

const HELP_LINES = [
  'USE_ROUTE, CURRENT_ROUTE, CLEAR_ROUTE | ROUTES, ROUTE_INFO, ROUTE_DERIVED | LINE, POLYLINE, SPLINE/SPLINE_GUIDE',
  'Draft tokens: START=x,y,z X1000 Y-750 R500 D250 @dx,dy,dz @length<angle',
  'Route inspect: ROUTES / ROUTE_INFO ROUTE=<id> / ROUTE_DERIVED ROUTE=<id> | Route session: USE_ROUTE <id> / CURRENT_ROUTE / CLEAR_ROUTE',
  'Script runner: terminal.runScript(script, { stopOnError:true|false })',
];
const removeByIds = (components, ids) => {
  const set = new Set(ids || []);
  return (components || []).filter((comp) => !set.has(comp.id));
};
function downloadText(name, text, mime = 'text/plain;charset=utf-8') {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}
function readTextFile(file) {
  return new Promise((resolve, reject) => {
    if (!file) { reject(new Error('No file selected')); return; }
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error || new Error('Failed to read file'));
    reader.readAsText(file);
  });
}

export function initMacroTerminal(options) {
  let {
    container = document.getElementById('hifi-viewer-canvas'), renderer = null, getComponents, setComponents, getDomain,
    getRouteEngine = null, getCadCoordinator = null, setStatus = () => {}, addComponents = null, refreshModel = null,
  } = options || {};
  if (typeof getRouteEngine !== 'function') getRouteEngine = () => null;
  if (typeof getCadCoordinator !== 'function') getCadCoordinator = () => null;
  if (!container || !renderer || typeof getComponents !== 'function' || typeof setComponents !== 'function' || typeof getDomain !== 'function') {
    console.error('initMacroTerminal requires container, renderer, getComponents, setComponents, getDomain');
    return null;
  }

  const { host, elements: el } = createMacroTerminalHost(container);
  const inputHistory = [];
  let hIdx = -1;
  let lastScriptReport = null;
  let lastScriptLintReport = null;
  let lastScriptRunBlockedReport = null;
  const macroScriptStorage = typeof window !== 'undefined' ? window.localStorage : null;
  let scriptLibrary = loadMacroScriptLibraryFromStorage(macroScriptStorage);
  let scriptLibraryFilterQuery = '';
  if (!scriptLibrary.length) scriptLibrary = buildDefaultMacroScriptLibrary();

  const ctx = {
    defaultOD: 168.3,
    defaultMat: 'CS',
    pipeline: '',
    workingOrigin: { x: 0, y: 0, z: 0 },
    workingAlignment: 'NORTH',
    lastPoint: null,
    lastEntities: [],
    routeState: null,
    getComponents:()=>{const engine=getRouteEngine?.();return engine?[...getComponents(),...engine.getDerivedComponents()]:getComponents();},
    getDomain,
    getRouteEngine,
    getCadCoordinator,
    renderer,
    undo: () => undoLast({ getComponents, setComponents, getDomain, renderer }),
    redo: () => redoLast({ getComponents, setComponents, getDomain, renderer }),
    fit: () => renderer?.fitAll?.(),
  };
  const updateBadges = () => {
    const cad = getCadCoordinator?.();
    if (cad?.hasDocument?.() && !ctx.routeState?.active) {
      const count = cad.session?.document?.entities?.length ?? 0;
      el.badge.textContent = `cad: ${cad.session?.sourceName || '2d'} (${count})`;
      el.badge.style.color = '#38bdf8';
    } else {
      el.badge.textContent = ctx.routeState?.active ? `route: ${ctx.pipeline || 'active'}` : 'idle';
      el.badge.style.color = ctx.routeState?.active ? '#4ade80' : '#94a3b8';
    }
    const cadHistory = cad?.session?.commandHistory?.undoCount ?? cad?.session?.commandHistory?.undoStack?.length ?? 0;
    el.countEl.textContent = String(Math.max(historyCount(), inputHistory.length, cadHistory));
  };
  const listeners = [];
  const track = (target, event, handler) => {
    listeners.push(() => target?.removeEventListener?.(event, handler));
    return handler;
  };
  const MAX_LOG_LINES = 400;
  const log = (msg, color = '#94a3b8') => {
    const div = document.createElement('div');
    div.textContent = msg;
    div.style.color = color;
    div.style.padding = '1px 0';
    el.output.appendChild(div);
    while (el.output.children?.length > MAX_LOG_LINES && el.output.firstElementChild) {
      el.output.firstElementChild.remove();
    }
    el.output.scrollTop = el.output.scrollHeight;
  };

  function applyResult(result, line) {
    if (!result) return;
    if (result.clearTerminal) {
      el.output.innerHTML = '';
      updateBadges();
      return;
    }
    if (Array.isArray(result.lines)) result.lines.forEach((item) => log(item, '#cbd5e1'));
    for(const warning of result.warnings||[])log('! '+warning,'#fbbf24');
    if (result.message) log(`✓ ${result.message}`, '#4ade80');
    if (Array.isArray(result.cadEntities) && result.cadEntities.length) {
      emit('debug:trace', { scope: 'macro-terminal', event: 'CAD_COMMAND_EXECUTED', ok: true, timestamp: Date.now(), details: { line, createdCount: result.cadEntities.length } });
    }
    const newComps = result.comps || (result.comp ? [result.comp] : []);
    if (newComps.length && !result.committedToEngineering) {
      if (typeof addComponents === 'function') addComponents(newComps);
      else {
        const merged = [...getComponents(), ...newComps];
        setComponents(merged);
        if (typeof refreshModel === 'function') refreshModel();
        else {
          renderer.addComponents ? renderer.addComponents(newComps, getDomain()) : renderer.loadComponents(merged, getDomain());
          emit('model-loaded', { components: merged, domain: getDomain(), source: 'macro-terminal', sourceName: 'macro-terminal', loadedAt: Date.now() });
        }
      }
      emit('debug:trace', { scope: 'macro-terminal', event: 'COMMAND_EXECUTED', ok: true, timestamp: Date.now(), details: { line, createdCount: newComps.length } });
      const createdIds = newComps.map((comp) => comp.id);
      pushHistory({
        label: line,
        createdIds,
        undoMessage: `Undo: removed ${newComps.length} component(s)`,
        redoMessage: `Redo: restored ${newComps.length} component(s)`,
        undo() {
          const next = removeByIds(getComponents(), createdIds);
          setComponents(next);
          renderer.loadComponents(next, getDomain());
          emit('model-loaded', { components: next, domain: getDomain(), source: 'macro-undo', sourceName: 'macro-undo', loadedAt: Date.now() });
          emit('debug:trace', { scope: 'macro-terminal', event: 'UNDO', ok: true, timestamp: Date.now(), details: { removedCount: newComps.length } });
        },
        redo() {
          const next = [...removeByIds(getComponents(), createdIds), ...newComps];
          setComponents(next);
          renderer.loadComponents(next, getDomain());
          emit('model-loaded', { components: next, domain: getDomain(), source: 'macro-redo', sourceName: 'macro-redo', loadedAt: Date.now() });
          emit('debug:trace', { scope: 'macro-terminal', event: 'REDO', ok: true, timestamp: Date.now(), details: { restoredCount: newComps.length } });
        },
      });
    }
    updateBadges();
  }

  const printHelp = (topic = '') => {
    const lines = buildMacroHelpLines(topic, ctx);
    (lines.length ? lines : HELP_LINES).forEach((line) => log(line, '#60a5fa'));
  };
  const setScript = (script = '') => (el.scriptTextarea.value = normalizeMacroScriptText(script));
  const getScript = () => normalizeMacroScriptText(el.scriptTextarea.value || '');
  const toggleScriptPanel = (force = null) => {
    const nextVisible = force == null ? el.scriptPanel.style.display === 'none' : Boolean(force);
    el.scriptPanel.style.display = nextVisible ? 'block' : 'none';
    return nextVisible;
  };
  const exportMacroReport = (report = null, prefix = 'macro-report') => {
    if (!report) { log('• No macro report available to export', '#94a3b8'); return null; }
    const payload = createMacroReportDownloadPayload(report, { prefix });
    downloadText(payload.filename, payload.text, payload.mime);
    log(`✓ Exported ${payload.filename}`, '#4ade80');
    return payload;
  };
  const exportLastReport = () => {
    if (!lastScriptReport) { log('• No macro script report available to export', '#94a3b8'); return null; }
    const payload = createMacroScriptDownloadPayload(lastScriptReport);
    downloadText(payload.filename, payload.text, payload.mime);
    log(`✓ Exported ${payload.filename}`, '#4ade80');
    return payload;
  };
  const exportLastLintReport = () => lastScriptLintReport ? exportMacroReport(lastScriptLintReport, 'macro-script-lint-report') : (log('• No macro lint report available to export', '#94a3b8'), null);
  const exportLastRunBlockedReport = () => lastScriptRunBlockedReport ? exportMacroReport(lastScriptRunBlockedReport, 'macro-script-run-blocked-report') : (log('• No macro blocked-run report available to export', '#94a3b8'), null);

  function lintScript(script = getScript(), options = {}) {
    const cad = getCadCoordinator?.();
    const detectedMode = options.mode ?? (cad?.hasDocument?.() && !ctx.routeState?.active ? 'cad' : (getRouteEngine?.() ? 'engineering' : null));
    const report = lintMacroScript(script, { sourceName: options.sourceName || 'macro-terminal-lint', generatedAt: options.generatedAt, enforceKnownCommands: options.enforceKnownCommands !== false, ...(detectedMode ? { mode: detectedMode } : {}) });
    lastScriptLintReport = report;
    for (const entry of report.results) {
      log(`${entry.ok ? '✓' : '✗'} LINT [${entry.line}] ${entry.command}`, entry.ok ? '#94a3b8' : '#ef4444');
      for (const issue of entry.issues || []) log(`  ${issue.severity.toUpperCase()}: ${issue.message}`, issue.severity === 'error' ? '#ef4444' : '#fbbf24');
    }
    const summary = formatMacroScriptLintSummary(report);
    log(summary, report.ok ? '#4ade80' : '#ef4444');
    setStatus(report.ok ? 'idle' : 'error', summary);
    emit('debug:trace', { scope: 'macro-terminal', event: 'SCRIPT_LINT_RESULT', ok: report.ok, timestamp: Date.now(), details: { summary: report.summary, sourceName: report.sourceName } });
    return report;
  }

  const getFilteredScriptLibrary = () => filterMacroScriptLibrary(scriptLibrary, scriptLibraryFilterQuery);
  const getScriptLibraryFilter = () => scriptLibraryFilterQuery;
  function refreshScriptLibrarySelect(selectedId = null) {
    scriptLibrary = sortMacroScriptLibrary(scriptLibrary);
    const filteredLibrary = getFilteredScriptLibrary();
    const previousSelection = selectedId || el.scriptLibrarySelect.value || '';
    el.scriptLibrarySelect.innerHTML = '';
    const empty = document.createElement('option');
    empty.value = '';
    empty.textContent = !scriptLibrary.length ? 'No saved scripts' : (!filteredLibrary.length ? 'No matching scripts' : (scriptLibraryFilterQuery ? `Select saved script… (${filteredLibrary.length}/${scriptLibrary.length})` : 'Select saved script…'));
    el.scriptLibrarySelect.appendChild(empty);
    for (const entry of filteredLibrary) {
      const option = document.createElement('option');
      option.value = entry.id;
      option.textContent = formatMacroScriptLibraryOptionLabel(entry);
      el.scriptLibrarySelect.appendChild(option);
    }
    if (previousSelection && filteredLibrary.some((entry) => entry.id === previousSelection)) el.scriptLibrarySelect.value = previousSelection;
    else if (selectedId && filteredLibrary.some((entry) => entry.id === selectedId)) el.scriptLibrarySelect.value = selectedId;
    return filteredLibrary;
  }
  function setScriptLibraryFilter(query = '') {
    scriptLibraryFilterQuery = String(query || '').trim();
    if (el.scriptLibraryFilter) el.scriptLibraryFilter.value = scriptLibraryFilterQuery;
    refreshScriptLibrarySelect(el.scriptLibrarySelect.value || null);
    return scriptLibraryFilterQuery;
  }
  const persistScriptLibrary = (selectedId = null) => {
    let failed = null;
    scriptLibrary = saveMacroScriptLibraryToStorage(macroScriptStorage, scriptLibrary, undefined, (error) => { failed = error; });
    if (failed) {
      const message = `Script library is kept for this session only: this browser could not store it (${failed.message}). Use Export to keep a copy.`;
      log(`! ${message}`, '#fbbf24');
      setStatus('error', message);
    }
    refreshScriptLibrarySelect(selectedId);
    return scriptLibrary;
  };
  const getScriptLibrary = () => sortMacroScriptLibrary(scriptLibrary);
  function saveCurrentScriptToLibrary(name = '') {
    const selected = el.scriptLibrarySelect.value || '';
    const existing = selected ? findMacroScriptLibraryEntry(scriptLibrary, selected) : null;
    const result = upsertMacroScriptLibraryEntry(scriptLibrary, {
      id: existing?.id || null,
      name: name || el.scriptLibraryName.value || existing?.name || 'Untitled Macro Script',
      script: getScript(),
      tags: parseMacroScriptTags(el.scriptLibraryTags.value || existing?.tags || []),
    });
    scriptLibrary = result.entries;
    el.scriptLibraryName.value = result.entry.name;
    el.scriptLibraryTags.value = formatMacroScriptTags(result.entry.tags);
    persistScriptLibrary(result.entry.id);
    log(`✓ Saved script: ${result.entry.name}`, '#4ade80');
    return result.entry;
  }
  function loadScriptFromLibrary(id = '') {
    const entry = findMacroScriptLibraryEntry(scriptLibrary, id || el.scriptLibrarySelect.value);
    if (!entry) { log('• Select a saved macro script to load', '#94a3b8'); return null; }
    setScript(entry.script);
    el.scriptLibraryName.value = entry.name;
    el.scriptLibraryTags.value = formatMacroScriptTags(entry.tags);
    el.scriptLibrarySelect.value = entry.id;
    toggleScriptPanel(true);
    log(`✓ Loaded script: ${entry.name}`, '#4ade80');
    return entry;
  }
  function deleteScriptFromLibrary(id = '') {
    const result = removeMacroScriptLibraryEntry(scriptLibrary, id || el.scriptLibrarySelect.value);
    if (!result.removed) { log('• Select a saved macro script to delete', '#94a3b8'); return null; }
    scriptLibrary = result.entries;
    persistScriptLibrary();
    if (el.scriptLibraryName.value === result.removed.name) {
      el.scriptLibraryName.value = '';
      el.scriptLibraryTags.value = '';
    }
    log(`✓ Deleted script: ${result.removed.name}`, '#fbbf24');
    return result.removed;
  }
  function updateScriptLibraryEntryMetadata(id = '', metadata = {}) {
    const scriptId = id || el.scriptLibrarySelect.value;
    if (!scriptId) { log('• Select a saved macro script to update metadata', '#94a3b8'); return null; }
    const result = updateMacroScriptLibraryEntryMetadata(scriptLibrary, scriptId, { name: metadata.name ?? el.scriptLibraryName.value, tags: metadata.tags ?? parseMacroScriptTags(el.scriptLibraryTags.value) });
    scriptLibrary = result.entries;
    el.scriptLibraryName.value = result.entry.name;
    el.scriptLibraryTags.value = formatMacroScriptTags(result.entry.tags);
    persistScriptLibrary(result.entry.id);
    log(`✓ Updated metadata: ${result.entry.name}`, '#4ade80');
    return result.entry;
  }
  const exportScriptLibrary = () => {
    const payload = createMacroScriptLibraryDownloadPayload(scriptLibrary);
    downloadText(payload.filename, payload.text, payload.mime);
    log(`✓ Exported ${payload.filename}`, '#4ade80');
    return payload;
  };
  function importScriptLibraryFromJson(jsonText = '', options = {}) {
    const mode = options.mode === 'replace' ? 'replace' : 'merge';
    const validation = validateMacroScriptLibraryImportJson(jsonText);
    const result = importMacroScriptLibraryJson(scriptLibrary, jsonText, { mode, now: options.now || null });
    scriptLibrary = result.entries;
    persistScriptLibrary();
    log(`✓ Imported ${validation.count} script(s) into library (${mode}; total=${scriptLibrary.length})`, '#4ade80');
    return { ...result, validation };
  }
  const importScriptLibraryFromFile = async (file, options = {}) => importScriptLibraryFromJson(await readTextFile(file), options);

  function executeInputLine(line) {
    setStatus('active', 'Executing macro command…');
    log(`> ${line}`, '#94a3b8');
    try {
      const result = executeMacro(line, ctx);
      applyResult(result, line);
      setStatus('idle', result?.message || 'Macro command executed');
      if (!result?.comp && !result?.comps?.length) emit('debug:trace', { scope: 'macro-terminal', event: 'COMMAND_RESULT', ok: true, timestamp: Date.now(), details: { line, message: result?.message || '' } });
      return { ok: true, result };
    } catch (err) {
      log(`✗ ${err.message}`, '#ef4444');
      setStatus('error', err.message);
      emit('debug:trace', { scope: 'macro-terminal', event: 'COMMAND_ERROR', ok: false, timestamp: Date.now(), details: { line, message: err.message } });
      updateBadges();
      return { ok: false, error: err.message };
    }
  }
  function runScript(script, options = {}) {
    const normalizedOptions = normalizeMacroScriptRunOptions({ ...options, sourceName: options.sourceName || 'macro-terminal-script' });
    const lintReport = normalizedOptions.lintBeforeRun ? lintScript(script, { sourceName: `${normalizedOptions.sourceName}-preflight`, enforceKnownCommands: true }) : null;
    const runDecision = shouldRunMacroScriptAfterLint(lintReport, normalizedOptions);
    if (!runDecision.ok) {
      const blockedReport = createMacroScriptRunBlockedReport(script, lintReport, { sourceName: normalizedOptions.sourceName });
      lastScriptRunBlockedReport = blockedReport;
      const summary = formatMacroScriptRunBlockedSummary(blockedReport);
      log(summary, '#ef4444');
      setStatus('error', summary);
      emit('debug:trace', { scope: 'macro-terminal', event: 'SCRIPT_RUN_BLOCKED', ok: false, timestamp: Date.now(), details: { summary: blockedReport.summary, sourceName: blockedReport.sourceName } });
      updateBadges();
      return blockedReport;
    }
    const report = executeMacroScriptReport(script, ctx, { stopOnError: normalizedOptions.stopOnError, throwOnError: false, sourceName: normalizedOptions.sourceName });
    lastScriptReport = report;
    lastScriptRunBlockedReport = null;
    for (const entry of report.results) {
      log(`> [${entry.line}] ${entry.command}`, '#94a3b8');
      if (entry.ok) { if (!report.rolledBack) applyResult(entry.result, entry.command); }
      else log(`✗ [${entry.line}] ${entry.error?.message || 'Macro script line failed'}`, '#ef4444');
    }
    const summary = formatMacroScriptSummary(report);
    log(summary, report.ok ? '#4ade80' : '#ef4444');
    setStatus(report.ok ? 'idle' : 'error', summary);
    emit('debug:trace', { scope: 'macro-terminal', event: 'SCRIPT_RESULT', ok: report.ok, timestamp: Date.now(), details: { summary: report.summary, sourceName: report.sourceName, lintBeforeRun: normalizedOptions.lintBeforeRun } });
    updateBadges();
    return report;
  }

  el.scriptToggle.addEventListener('click', track(el.scriptToggle, 'click', () => toggleScriptPanel()));
  let uiTail=Promise.resolve();
  const enqueueUi=fn=>{const p=uiTail.then(fn,fn);uiTail=p.catch(()=>{});return p;};
  const executeInputLineAsync=line=>enqueueUi(async()=>{
    setStatus('active','Executing macro command…');log('> '+line,'#94a3b8');
    try{const result=await executeMacroAsync(line,ctx);applyResult(result,line);setStatus('idle',result?.message||'Macro command executed');return {ok:true,result};}
    catch(e){log('✗ '+e.message,'#ef4444');setStatus('error',e.message);updateBadges();return {ok:false,error:e.message};}
  });
  const runScriptAsync=(script,options={})=>enqueueUi(async()=>{
    const normalizedOptions=normalizeMacroScriptRunOptions({...options,sourceName:options.sourceName||'macro-terminal-script'});
    const lintReport=normalizedOptions.lintBeforeRun?lintScript(script,{sourceName:`${normalizedOptions.sourceName}-preflight`,enforceKnownCommands:true}):null;
    const runDecision=shouldRunMacroScriptAfterLint(lintReport,normalizedOptions);
    if(!runDecision.ok){
      const blockedReport=createMacroScriptRunBlockedReport(script,lintReport,{sourceName:normalizedOptions.sourceName});
      lastScriptRunBlockedReport=blockedReport;
      const summary=formatMacroScriptRunBlockedSummary(blockedReport);
      log(summary,'#ef4444');
      setStatus('error',summary);
      emit('debug:trace',{scope:'macro-terminal',event:'SCRIPT_RUN_BLOCKED',ok:false,timestamp:Date.now(),details:{summary:blockedReport.summary,sourceName:blockedReport.sourceName}});
      updateBadges();
      return blockedReport;
    }
    setStatus('active','Executing macro script…');
    const baseGetComponents=ctx.getComponents,stagedLegacyComps=[];
    ctx.getComponents=()=>stagedLegacyComps.length?[...baseGetComponents(),...stagedLegacyComps]:baseGetComponents();
    let report;
    try{
      report=await executeMacroScriptReportAsync(script,ctx,{...normalizedOptions,onResult:entry=>{
        if(entry.ok&&!entry.result?.committedToEngineering){
          const created=entry.result?.comps||(entry.result?.comp?[entry.result.comp]:[]);
          if(created.length)stagedLegacyComps.push(...created);
        }
      }});
    }finally{
      ctx.getComponents=baseGetComponents;
    }
    lastScriptReport=report;
    lastScriptRunBlockedReport=null;
    if(report.transactionWarning)log('! '+report.transactionWarning,'#fbbf24');
    for(const entry of report.results){
      log(`> [${entry.line}] ${entry.command}`,'#94a3b8');
      if(entry.ok){
        if(report.rolledBack)log('  ↺ rolled back (no changes kept)','#fbbf24');
        else applyResult(entry.result,entry.command);
      }else{
        log(`✗ [${entry.line}] ${entry.error?.message||'Macro script line failed'}`,'#ef4444');
      }
    }
    const summary=formatMacroScriptSummary(report);
    log(summary,report.ok?'#4ade80':'#ef4444');
    setStatus(report.ok?'idle':'error',summary);
    emit('debug:trace',{scope:'macro-terminal',event:'SCRIPT_RESULT',ok:report.ok,timestamp:Date.now(),details:{summary:report.summary,sourceName:report.sourceName,lintBeforeRun:normalizedOptions.lintBeforeRun}});
    updateBadges();
    return report;
  });
  const runAtomic=script=>enqueueUi(async()=>{
    const scope=getDomain();setStatus('active','Preparing atomic engineering batch.');
    const report=await runAtomicEngineeringScript(script,ctx,{sourceName:'macro-terminal-atomic',isCurrent:()=>host.isConnected&&getDomain()===scope});
    lastScriptReport=report;lastScriptRunBlockedReport=null;
    for(const row of report.results)log('['+row.line+'] '+(row.ok?row.result.message:row.error.message),row.ok?'#4ade80':'#ef4444');
    const summary=report.ok?'Engineering batch applied in one Undo step':'Engineering batch not applied; no changes';
    log(summary,report.ok?'#4ade80':'#ef4444');setStatus(report.ok?'idle':'error',summary);updateBadges();return report;
  });
  el.runAtomicBtn?.addEventListener?.('click', track(el.runAtomicBtn, 'click', () => runAtomic(getScript())));
  el.runScriptBtn.addEventListener('click', track(el.runScriptBtn, 'click', () => runScriptAsync(getScript(), { stopOnError: Boolean(el.scriptStopOnError.checked), lintBeforeRun:Boolean(el.scriptLintBeforeRun.checked), sourceName: 'macro-terminal-panel' })));
  el.scriptExample.addEventListener('click', track(el.scriptExample, 'click', () => { setScript(buildMacroScriptExample()); toggleScriptPanel(true); }));
  el.scriptLint.addEventListener('click', track(el.scriptLint, 'click', () => lintScript(getScript(), { sourceName: 'macro-terminal-panel-lint' })));
  el.scriptClear.addEventListener('click', track(el.scriptClear, 'click', () => setScript('')));
  el.scriptExport.addEventListener('click', track(el.scriptExport, 'click', exportLastReport));
  el.scriptExportLint.addEventListener('click', track(el.scriptExportLint, 'click', exportLastLintReport));
  el.scriptExportBlocked.addEventListener('click', track(el.scriptExportBlocked, 'click', exportLastRunBlockedReport));
  el.scriptLibrarySave.addEventListener('click', track(el.scriptLibrarySave, 'click', () => saveCurrentScriptToLibrary()));
  el.scriptLibraryUpdateMeta.addEventListener('click', track(el.scriptLibraryUpdateMeta, 'click', () => updateScriptLibraryEntryMetadata()));
  el.scriptLibraryLoad.addEventListener('click', track(el.scriptLibraryLoad, 'click', () => loadScriptFromLibrary()));
  el.scriptLibraryDelete.addEventListener('click', track(el.scriptLibraryDelete, 'click', () => deleteScriptFromLibrary()));
  el.scriptLibraryExport.addEventListener('click', track(el.scriptLibraryExport, 'click', exportScriptLibrary));
  el.scriptLibraryImport.addEventListener('click', track(el.scriptLibraryImport, 'click', () => { el.scriptLibraryFile.value = ''; el.scriptLibraryFile.click(); }));
  el.scriptLibraryFile.addEventListener('change', track(el.scriptLibraryFile, 'change', async () => {
    const file = el.scriptLibraryFile.files?.[0];
    if (!file) return;
    try { await importScriptLibraryFromFile(file, { mode: el.scriptLibraryImportMode.value || 'merge' }); }
    catch (err) { log(`✗ Import failed: ${err.message}`, '#ef4444'); setStatus('error', err.message); }
  }));
  el.scriptLibrarySelect.addEventListener('change', track(el.scriptLibrarySelect, 'change', () => {
    const entry = findMacroScriptLibraryEntry(scriptLibrary, el.scriptLibrarySelect.value);
    if (entry) {
      el.scriptLibraryName.value = entry.name;
      el.scriptLibraryTags.value = formatMacroScriptTags(entry.tags);
    }
  }));
  el.scriptLibraryFilter.addEventListener('input', track(el.scriptLibraryFilter, 'input', () => setScriptLibraryFilter(el.scriptLibraryFilter.value || '')));
  el.input.addEventListener('keydown', track(el.input, 'keydown', (e) => {
    if (e.key === 'Enter') {
      const line = el.input.value.trim();
      if (!line) return;
      inputHistory.unshift(line);
      hIdx = -1;
      el.input.value = '';
      executeInputLineAsync(line);
      return;
    }
    if (e.key === 'ArrowUp') { e.preventDefault(); hIdx = Math.min(hIdx + 1, inputHistory.length - 1); el.input.value = inputHistory[hIdx] || ''; return; }
    if (e.key === 'ArrowDown') { e.preventDefault(); hIdx = Math.max(hIdx - 1, -1); el.input.value = hIdx >= 0 ? inputHistory[hIdx] : ''; return; }
    if (e.key === 'F1') { e.preventDefault(); printHelp(); return; }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'l') { e.preventDefault(); el.output.innerHTML = ''; return; }
    if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'z' || e.key.toLowerCase() === 'y')) {
      e.preventDefault();
      const isRedo = e.key.toLowerCase() === 'y' || e.shiftKey;
      const cad = getCadCoordinator?.();
      if (cad?.hasDocument?.() && !ctx.routeState?.active) {
        const res = isRedo ? cad.redo() : cad.undo();
        const msg = res ? (isRedo ? 'Redo applied' : 'Undo applied') : (isRedo ? 'Nothing to redo' : 'Nothing to undo');
        log(res ? `${isRedo ? '↷' : '↶'} ${msg}` : `• ${msg}`, res ? '#fbbf24' : '#94a3b8');
        setStatus('idle', msg);
      } else {
        enqueueUi(async () => {
          const engine = getRouteEngine?.(), hist = engine?.getState()?.history;
          const committed = isRedo ? hist?.redoStack?.length : hist?.undoStack?.length;
          if (committed) {
            const ok = isRedo ? await engine.redoAsync() : await engine.undoAsync();
            const message = ok ? (isRedo ? 'Redo applied' : 'Undo applied') : (isRedo ? 'Nothing to redo' : 'Nothing to undo');
            log(message, ok ? '#fbbf24' : '#94a3b8');
            setStatus('idle', message);
          } else {
            const res = (isRedo ? redoLast : undoLast)({ getComponents, setComponents, getDomain, renderer });
            log(res.message, res.ok ? '#fbbf24' : '#94a3b8');
            if (res.ok) setStatus('idle', res.message);
          }
          updateBadges();
        }).catch((err) => { log(err.message, '#ef4444'); setStatus('error', err.message); });
      }
      updateBadges();
    }
  }));
  el.toggle.addEventListener('click', track(el.toggle, 'click', () => {
    const collapsed = el.output.style.display === 'none';
    el.output.style.display = collapsed ? 'block' : 'none';
    el.inputRow.style.display = collapsed ? 'flex' : 'none';
    el.toggle.textContent = collapsed ? '▼' : '▲';
  }));
  host.addEventListener('macro:dump', track(host, 'macro:dump', () => downloadText('macro-terminal-history.txt', inputHistory.slice().reverse().join('\n'))));

  const dispose = () => {
    while (listeners.length) {
      try { listeners.pop()(); } catch {}
    }
    host.remove?.();
  };

  refreshScriptLibrarySelect();
  printHelp();
  updateBadges();
  const recordCadMacro = (line, meta = {}) => {
    const clean = String(line || '').trim();
    if (!clean) return false;
    if (inputHistory[0] !== clean) inputHistory.unshift(clean);
    hIdx = -1;
    log(`> [HUD] ${clean}`, '#38bdf8');
    if (meta.message) log(`✓ ${meta.message}`, '#4ade80');
    emit('debug:trace', { scope: 'macro-terminal', event: 'HUD_MACRO_EMIT', ok: true, timestamp: Date.now(), details: { line: clean, ...meta } });
    updateBadges();
    return true;
  };
  const appendScriptLine = (line) => {
    const clean = String(line || '').trim();
    if (!clean) return getScript();
    const cur = getScript();
    setScript(cur ? `${cur}\n${clean}` : clean);
    toggleScriptPanel(true);
    return getScript();
  };

  return {
    host, ctx, executeInputLine, executeInputLineAsync, updateBadges, recordCadMacro, appendScriptLine, runScript, runScriptAsync, runAtomic, lintScript, setScript, getScript, toggleScriptPanel, exportLastReport, exportMacroReport,
    exportLastLintReport, exportLastRunBlockedReport, getLastScriptReport: () => lastScriptReport, getLastScriptLintReport: () => lastScriptLintReport,
    getLastScriptRunBlockedReport: () => lastScriptRunBlockedReport, getScriptLibrary, saveCurrentScriptToLibrary, loadScriptFromLibrary,
    deleteScriptFromLibrary, updateScriptLibraryEntryMetadata, exportScriptLibrary, importScriptLibraryFromJson, importScriptLibraryFromFile,
    setScriptLibraryFilter, getScriptLibraryFilter, getFilteredScriptLibrary, refreshScriptLibrarySelect,
    dispose, destroy: dispose,
  };
}
