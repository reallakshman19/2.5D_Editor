// Standalone popup launcher for 3D ISO Studio v7 (window.open popup with inline modal fallback)
// wired to 2.5D/3D Editor geometry selection + DXF/DWF ingestion.
import { captureEditorSelectionToIsoScene, finalizeIsoScene } from './iso/iso-scene-ingest.js';
import { ISO_STUDIO_CSS, buildIsoStudioBodyHtml } from './iso/iso-studio-template.js';
import { mountIsoStudioApp } from './iso/iso-studio-app.js';

let activePopup = null;
let fallbackDialog = null;

export async function captureIsoSceneFromEditor({ getComponents, getSolidSnapshot, getSelectionIds, projectName }, selectedOnly = true) {
  const ids = selectedOnly ? (getSelectionIds?.() || []).filter(Boolean) : [];
  const components = getComponents?.() || [];
  const title = String(projectName?.() || '2.5D Model').replace(/\.[a-z0-9]{2,6}$/i, '');
  if (!components.length) return finalizeIsoScene(title || 'Empty Scene', [], { sourceKind: 'empty' });
  const snapshot = await getSolidSnapshot(() => true, null, ids.length ? ids : null, true, true);
  return captureEditorSelectionToIsoScene({
    components,
    snapshot,
    selectionIds: ids,
    title: ids.length ? `${title} (Selection ${ids.length})` : title,
  });
}

export async function openIsoStudioPopup(ctx) {
  const initialScene = await captureIsoSceneFromEditor(ctx, true);
  const editorBridge = {
    syncSelection: () => captureIsoSceneFromEditor(ctx, true),
    syncAll: () => captureIsoSceneFromEditor(ctx, false),
  };
  let win = null;
  try {
    if (activePopup && !activePopup.closed) activePopup.close();
    win = window.open('', 'editor25dIsoStudioPopup', 'width=1360,height=860,menubar=no,toolbar=no,location=no,status=no,resizable=yes,scrollbars=yes');
  } catch { win = null; }

  if (win && win.document) {
    activePopup = win;
    const d = win.document;
    d.open();
    d.write(`<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"/><title>3D ISO Studio v7 — ${initialScene.title}</title><style>${ISO_STUDIO_CSS}</style></head><body>${buildIsoStudioBodyHtml()}</body></html>`);
    d.close();
    const app = mountIsoStudioApp(d, { initialScene, editorBridge });
    win.focus?.();
    ctx.status?.(`Opened 3D ISO Studio popup (${initialScene.instances.length} part(s))`, 'ok');
    return { mode: 'window', window: win, app, close: () => { if (!win.closed) win.close(); } };
  }

  // Fallback standalone fullscreen popup dialog when window.open is blocked
  if (fallbackDialog?.open) fallbackDialog.close();
  fallbackDialog?.remove();
  const dlg = document.createElement('dialog');
  fallbackDialog = dlg;
  dlg.className = 'standalone-popup-dialog iso-studio-dialog';
  dlg.style.cssText = 'width:96vw;height:92vh;max-width:96vw;max-height:92vh;padding:0;border:1px solid #334155;border-radius:10px;background:#0f172a;color:#e2e8f0;overflow:hidden;';
  const styleEl = document.createElement('style');
  styleEl.textContent = `.iso-studio-dialog .app{height:92vh;} .iso-close-x{position:absolute;right:10px;top:10px;z-index:200;background:#991b1b;color:#fff;border:1px solid #ef4444;border-radius:6px;padding:4px 9px;cursor:pointer;font-size:11px;font-weight:700;}`;
  const closeBtn = document.createElement('button');
  closeBtn.type = 'button'; closeBtn.className = 'iso-close-x'; closeBtn.textContent = 'Close';
  const wrap = document.createElement('div');
  wrap.style.cssText = 'width:100%;height:100%;position:relative;';
  wrap.innerHTML = `<style>${ISO_STUDIO_CSS}</style>${buildIsoStudioBodyHtml()}`;
  dlg.append(styleEl, closeBtn, wrap);
  document.body.appendChild(dlg);
  const cleanup = () => { if (dlg.open) dlg.close(); dlg.remove(); if (fallbackDialog === dlg) fallbackDialog = null; };
  closeBtn.onclick = cleanup;
  dlg.addEventListener('close', cleanup, { once: true });
  ctx.ownWorkspaceDialog?.(dlg, cleanup);
  dlg.showModal();
  const app = mountIsoStudioApp(document, { initialScene, editorBridge });
  ctx.status?.(`Opened 3D ISO Studio popup dialog (${initialScene.instances.length} part(s))`, 'ok');
  return { mode: 'dialog', dialog: dlg, app, close: cleanup };
}
