import {workspaceOverlays,activeWorkspace} from '../js/ui/workspace-overlay-lifecycle.js';
import {bindWorkspaceTheme} from '../js/ui/workspace-theme-link.js';
import {APP_NAME,APP_STORAGE_KEYS,APP_THEME_LINK_KEY,readBrandStorage} from './branding.js';
﻿/**
 * Application bootstrap.
 * Registers the piping domain, wires tab routing, and initializes active tabs.
 */

import { registerDomain } from './domain-registry.js';
import { appLogger } from '../js/debug/logger.js';
import { capabilities } from '../js/capabilities/capability-registry.js';
import { emit } from './event-bus.js';
import { renderPanel } from '../js/ui/component-panel.js';
import { applyHeatmap, clearHeatmap } from '../js/ui/heatmap.js';
import { SceneRenderer } from '../js/renderer/scene-renderer.js';
import { buildSupportSymbol } from '../domains/piping/symbol-library.js';
import { domain as pipingDomain } from '../domains/piping/index.js';
import { initViewerTab, getViewerShellApi } from '../js/tabs/viewer-tab.js';
import {createEditTransfer} from '../editor/shared-edit-transfer.js';
import {createThreeEditTab} from '../js/tabs/three-edit-tab.js';
import { initDebugTab } from '../js/tabs/debug-tab.js';
import { initBm1DashboardPanel } from '../js/ui/bm1-dashboard-panel.js';
import {createWorkBar} from '../js/ui/work-bar.js';
import {createMemberTools} from '../js/ui/member-tools.js';
import { TAB_IDS, PANEL_IDS } from '../js/ui/viewer-ui-contract.js';
import {onKey} from '../js/commands/keys.js';
import {attachCommands} from '../js/commands/page.js';

window.capabilities = capabilities;

const TABS = ['viewer', 'threeEdit', 'debug'];
let workBar=null;
let threeEdit=null;const editTransfer=createEditTransfer();
const BM1_DASHBOARD_TOGGLE_ID = 'hifi-btn-bm1-dashboard';

let _activeTab = null;
let _destroyFn = null;
let _bm1DashboardApi = null;

function switchTab(target) {
  if (target === _activeTab) return;
  const outgoing=_activeTab==='viewer'?window.__viewerShell:_activeTab==='threeEdit'?threeEdit:null;
  if(outgoing)editTransfer.capture(_activeTab,outgoing.captureGeometryDraft?.(),window.__viewerShell?.getGeometryDraftContext?.());
  if(_activeTab){const receipt=workspaceOverlays.closeOwner(_activeTab);for(const item of receipt.errors)console.warn('Workspace overlay cleanup',item.error);}

  if (typeof _destroyFn === 'function') {
    try {
      _destroyFn();
    } catch (error) {
      console.warn('[App] destroy error', error);
    }
    _destroyFn = null;
  }

  TABS.forEach((id) => {
    const panelId = PANEL_IDS[id];
    document.getElementById(panelId)?.classList.toggle('active', id === target);
  });

  _activeTab = target;workBar?.refresh();
  const main=window.__viewerShell?.renderer;
  window.__viewerShell?.setViewerActive?.(target==='viewer');if(target!=='viewer')main?.setPresentationActive?.(false);
  threeEdit?.setActive(target==='threeEdit');
  if(target==='viewer')main?.setPresentationActive?.(true);
  if(target==='viewer')window.__cadInspectorController?.resumeOverview?.();
  const shell=window.__viewerShell,incoming=target==='viewer'?shell:target==='threeEdit'?threeEdit:null;
  if(incoming){const context=shell?.getGeometryDraftContext?.(),draft=editTransfer.take(target,context?.engine,context?.model,context?.componentId,context?.revision,context?.selectionIds);if(draft.kind==='resume')incoming.resumeGeometryDraft?.(draft);else if(draft.kind==='stale')incoming.reportGeometryDraft?.('Source or selection changed; suspended edit discarded');}
}

function initTabRouter() {
  TABS.forEach((id) => {
    document.getElementById(TAB_IDS[id])?.addEventListener('click', () => switchTab(id));
  });

  onKey(ev=>{if(ev.key==='Escape'&&!ev.defaultPrevented&&workspaceOverlays.closeFocused(activeWorkspace(),ev.target)){ev.preventDefault();ev.stopImmediatePropagation();}});
}

function initTheme() {
  const stored = readBrandStorage(localStorage,APP_STORAGE_KEYS.theme) || 'dark';
  document.documentElement.setAttribute('data-theme', stored);

  const applyShell=next=>{document.documentElement.setAttribute('data-theme',next);localStorage.setItem(APP_STORAGE_KEYS.theme,next);};
  readBrandStorage(localStorage,APP_THEME_LINK_KEY);
  const linked=bindWorkspaceTheme({shell:()=>document.documentElement.getAttribute('data-theme'),canvas:document.getElementById('hifi-select-theme'),link:document.getElementById('hifi-link-canvas-theme'),storage:localStorage,key:APP_THEME_LINK_KEY,applyShell});
  document.getElementById('hifi-theme-toggle')?.addEventListener('click', () => {
    applyShell(document.documentElement.getAttribute('data-theme')==='dark'?'light':'dark');
    linked?.syncFromShell();
  });
  if(linked)linked.syncFromShell();
}

function syncBm1DashboardToggle(visible) {
  document.getElementById(BM1_DASHBOARD_TOGGLE_ID)?.classList.toggle('active', Boolean(visible));
}

function initBm1Dashboard() {
  const host = document.getElementById('hifi-viewer-stage');
  const shellApi = window.__viewerShell || null;
  _bm1DashboardApi?.destroy?.();
  _bm1DashboardApi = initBm1DashboardPanel({
    host,
    shellApi,
    setStatus: (tone, text) => shellApi?.setViewerStatus?.(text, tone),
    onVisibilityChange: (visible) => syncBm1DashboardToggle(visible),
  });
  if (_bm1DashboardApi && typeof window !== 'undefined') window.__bm1Dashboard = _bm1DashboardApi;
  if (shellApi) shellApi.bm1Dashboard = _bm1DashboardApi;
  initBm1DashboardToolbarToggle(shellApi);
  _bm1DashboardApi?.hide?.();shellApi?.setViewerStatus?.('Ready','idle');
  syncBm1DashboardToggle(!(_bm1DashboardApi?.isHidden?.()));
}

function initBm1DashboardToolbarToggle(shellApi) {
  const toolbar = document.getElementById('hifi-menu-check');
  if (!toolbar || document.getElementById(BM1_DASHBOARD_TOGGLE_ID)) return;
  const button = document.createElement('button');
  button.id = BM1_DASHBOARD_TOGGLE_ID;
  button.className = 'hifi-btn';
  button.type = 'button';
  button.textContent = 'BM1 benchmark';
  button.title = 'Show or hide BM1 benchmark dashboard';
  button.addEventListener('click', () => {
    const visible = _bm1DashboardApi?.toggle?.();
    syncBm1DashboardToggle(visible);
    shellApi?.setViewerStatus?.(visible ? 'BM1 dashboard shown' : 'BM1 dashboard hidden', visible ? 'active' : 'idle');
  });
  document.getElementById('hifi-check-anchor').insertAdjacentElement('afterend', button);
}

function loadOptionalFonts(){
  const link=document.createElement('link');link.rel='stylesheet';link.href='https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&family=JetBrains+Mono:wght@400;600;700&family=DM+Sans:wght@300;400;500;600&display=swap';
  link.media='print';link.onload=()=>{link.media='all';};link.onerror=()=>{link.remove();appLogger.warn('OPTIONAL_FONT_UNAVAILABLE');};document.head.append(link);
}

async function boot() {
  try {
    if (typeof window !== 'undefined' && window.__GLB_PCF_DEV__) {
      const { registerDevMocks } = await import('../js/mock/register-mocks.js');
      registerDevMocks({ domain: pipingDomain, capabilities, emit, renderPanel, applyHeatmap, clearHeatmap, SceneRenderer, buildSupportSymbol });
    }

    initTheme();
    registerDomain(pipingDomain);
    appLogger.info('DOMAIN_REGISTERED', { name: pipingDomain.name });

    initTabRouter();
    switchTab('viewer');

    initViewerTab();
    initBm1Dashboard();
    threeEdit=createThreeEditTab(document.getElementById(PANEL_IDS.threeEdit),()=>window.__viewerShell);
    window.__threeEdit=threeEdit;
    initDebugTab(getViewerShellApi);
    const shell=getViewerShellApi();
    const members=createMemberTools(shell);workBar=createWorkBar({modes:shell.workModes,showViewer:()=>switchTab('viewer'),cancelTool:()=>shell.cancelTool(),...members});shell.onToolChange(()=>workBar.syncTools());attachCommands({shell,edit:()=>threeEdit,members,startDrawing:workBar.startDrawing});

    appLogger.info('APP_BOOT_COMPLETE');
    console.info(`[${APP_NAME}] Boot complete.`);
    loadOptionalFonts();
  } catch (error) {
    appLogger.error('APP_BOOT_FAILED', { message: String(error?.message || error) });
    console.error(`[${APP_NAME}] Boot failed:`, error);
  }
}

document.addEventListener('DOMContentLoaded', boot);
