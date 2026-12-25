// Shared isolated host container (<dialog> + srcdoc <iframe>) and HiFi theme tokens
// so standalone CAD studios never leak CSS or global window listeners into the editor.

export const escHtml = s => String(s ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

export const SHARED_HIFI_TOKENS = `
  :root {
    --bg:#0d1117; --panel:#131922; --panel2:#1b2330; --panel3:#232d3d;
    --border:#2d3748; --text:#e6edf3; --muted:#8b949e;
    --accent:#38bdf8; --accent2:#0284c7; --ok:#22c55e; --warn:#f59e0b; --err:#ef4444;
    --paper:#ffffff; --cad-ink:#0f2238; --cad-steel:#eef4fa; --cad-plate:#dcebf7;
  }
  * { box-sizing:border-box; margin:0; padding:0; }
  body {
    font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;
    background:var(--bg); color:var(--text); font-size:12px; line-height:1.4;
  }
  .btn {
    background:var(--panel2); color:var(--text); border:1px solid var(--border);
    padding:5px 9px; border-radius:6px; cursor:pointer; font-size:11px; font-weight:600;
    transition:background 0.12s, border-color 0.12s; white-space:nowrap;
  }
  .btn:hover { background:var(--panel3); border-color:#4b5563; }
  .btn.primary, .btn-primary { background:var(--accent2); border-color:var(--accent); color:#fff; }
  .btn.success { background:#15803d; border-color:var(--ok); color:#fff; }
  .btn.warn, .btn-warn { background:#b45309; border-color:var(--warn); color:#fff; }
  .btn.danger { background:#991b1b; border-color:var(--err); color:#fff; }
  .btn.sm { padding:3px 7px; font-size:11px; }
  .studio-toast {
    display:none; align-items:center; justify-content:space-between; gap:10px;
    padding:6px 12px; background:#7f1d1d; color:#fecaca; border-bottom:1px solid #ef4444;
    font-size:11.5px; font-weight:600; flex-shrink:0;
  }
  .studio-toast.show { display:flex; }
  .studio-toast.note { background:#78350f; color:#fde68a; border-bottom-color:#f59e0b; }
`;

let activeDialogHandle = null;

export async function openIsolatedStudioModal({
  title,
  cssText,
  bodyHtml,
  dialogClass = 'studio-modal',
  ownWorkspaceDialog,
  mountApp,
  onStatus,
}) {
  if (activeDialogHandle) activeDialogHandle.close();

  const dlg = document.createElement('dialog');
  dlg.className = `standalone-popup-dialog ${dialogClass}`;
  dlg.setAttribute('aria-label', title);
  dlg.style.cssText = [
    'width:96vw', 'height:92vh', 'max-width:96vw', 'max-height:92vh',
    'margin:auto', 'padding:0', 'border:1px solid #334155', 'border-radius:10px',
    'background:#0d1117', 'overflow:hidden', 'box-shadow:0 24px 60px rgba(0,0,0,0.65)',
  ].join(';');

  const iframe = document.createElement('iframe');
  iframe.title = title;
  iframe.style.cssText = 'width:100%;height:100%;border:0;display:block;background:#0d1117;';
  iframe.srcdoc = `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"/><title>${escHtml(title)}</title><style>${cssText}</style></head><body>${bodyHtml}</body></html>`;
  dlg.appendChild(iframe);
  document.body.appendChild(dlg);

  let app = null;
  let closed = false;
  const cleanup = () => {
    if (closed) return;
    closed = true;
    try { app?.dispose?.(); } catch { /* ignore */ }
    if (dlg.open) dlg.close();
    dlg.remove();
    if (activeDialogHandle?.dialog === dlg) activeDialogHandle = null;
  };
  dlg.addEventListener('close', cleanup, { once: true });
  // Registered before loading, so a second click replaces this studio instead of stacking on it.
  activeDialogHandle = { dialog: dlg, close: cleanup };
  ownWorkspaceDialog?.(dlg, cleanup);
  dlg.showModal();

  await new Promise(resolve => {
    if (iframe.contentDocument?.readyState === 'complete' && iframe.contentDocument.body?.children.length) resolve();
    else iframe.addEventListener('load', resolve, { once: true });
  });
  if (closed) return null;

  const doc = iframe.contentDocument;
  try {
    const closeBtn = doc.getElementById('btnCloseStudio');
    if (closeBtn) closeBtn.onclick = cleanup;
    app = mountApp(doc, { requestClose: cleanup });
  } catch (error) { cleanup(); throw error; }
  const handle = { dialog: dlg, iframe, doc, app, close: cleanup };
  activeDialogHandle = handle;
  onStatus?.();
  return handle;
}
