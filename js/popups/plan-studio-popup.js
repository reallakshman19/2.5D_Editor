// Standalone popup launcher for UXML Plan Drawing Studio (window.open popup with inline modal fallback)
// supporting uxml-topology-v1, uxml-topology-v2.1, and 2.5D/3D Editor geometry selection.
import { serializeEngineeringExport } from '../../formats/engineering/export-snapshot.js';
import { PLAN_STUDIO_CSS, buildPlanStudioBodyHtml } from './plan/plan-studio-template.js';
import { mountPlanStudioApp } from './plan/plan-studio-app.js';

let activePopup = null;
let fallbackDialog = null;

function filterSnapshotBySelection(snapshot, selectionIds) {
  const selSet = new Set(selectionIds.map(String));
  const model = snapshot?.model || {};
  const routes = model.routes || [];
  const components = model.components || [];
  const sourceComponents = snapshot?.sourceComponents || [];

  const matchedRoutes = [];
  const matchedRouteIds = new Set();
  for (const r of routes) {
    const rid = String(r.id || '');
    const prefix = `route:${rid}:`;
    const hit = selSet.has(rid)
      || [...selSet].some(id => id.startsWith(prefix))
      || (r.nodes || []).some(n => selSet.has(n.id))
      || (r.segments || []).some(s => selSet.has(s.id) || selSet.has(`${prefix}${s.id}`))
      || (r.attachments || []).some(a => selSet.has(a.id))
      || (r.engineering || []).some(e => selSet.has(e.id));
    if (hit) {
      matchedRoutes.push(r);
      if (rid) matchedRouteIds.add(rid);
    }
  }

  const matchesComp = c => {
    const id = String(c?.id || '');
    const srcId = String(c?.attributes?.['SOURCE-ID'] || '');
    const rId = String(c?.attributes?.ROUTE_ID || '');
    const owner = String(c?.attributes?.SUPPORT_OWNER || '');
    return selSet.has(id) || (srcId && selSet.has(srcId)) || (rId && matchedRouteIds.has(rId)) || (owner && selSet.has(owner));
  };

  const matchedComps = components.filter(matchesComp);
  const matchedSourceComps = sourceComponents.filter(matchesComp);

  let filteredGraph = null;
  if (snapshot?.sourceGraph?.components) {
    const keptComps = {};
    const keptAnchorIds = new Set();
    for (const [id, comp] of Object.entries(snapshot.sourceGraph.components)) {
      const attrs = comp?.attributes || comp?.rawAttributes || {};
      const srcId = String(attrs['SOURCE-ID'] || '');
      const hit = selSet.has(id) || (srcId && selSet.has(srcId)) || (comp.pipelineRef && matchedRouteIds.has(comp.pipelineRef));
      if (hit) {
        keptComps[id] = comp;
        for (const aid of comp.anchorIds || []) keptAnchorIds.add(aid);
      }
    }
    if (Object.keys(keptComps).length) {
      const keptAnchors = {};
      for (const aid of keptAnchorIds) {
        if (snapshot.sourceGraph.anchors?.[aid]) keptAnchors[aid] = snapshot.sourceGraph.anchors[aid];
      }
      const keptLinks = (snapshot.sourceGraph.topologyLinks || []).filter(
        l => (l.anchorIds || []).some(aid => keptAnchorIds.has(aid)),
      );
      filteredGraph = { ...snapshot.sourceGraph, anchors: keptAnchors, components: keptComps, topologyLinks: keptLinks };
    }
  }

  const totalMatched = matchedRoutes.length + matchedComps.length + matchedSourceComps.length + Object.keys(filteredGraph?.components || {}).length;
  if (!totalMatched) return null;

  const { uxmlSource: _omitted, ...cleanModel } = model;
  const keptCompIds = new Set(matchedComps.map(c => c.id));
  const matchedConns = (model.connections || []).filter(cn =>
    matchedRouteIds.has(cn.a?.routeId) || matchedRouteIds.has(cn.b?.routeId)
    || keptCompIds.has(cn.a?.componentId) || keptCompIds.has(cn.b?.componentId));
  return {
    ...snapshot,
    sourceGraph: filteredGraph,
    sourceComponents: matchedSourceComps,
    model: {
      ...cleanModel,
      routes: matchedRoutes,
      components: matchedComps,
      connections: matchedConns,
      guides: matchedRoutes.length || matchedComps.length ? (model.guides || []) : [],
    },
  };
}

export async function capturePlanUxmlFromEditor({ getExportSnapshot, getSelectionIds, projectName }, selectedOnly = true, { allowEmptyNull = false } = {}) {
  const snapshot = getExportSnapshot?.();
  const title = String(projectName?.() || '2.5D-Model').replace(/\.[a-z0-9]{2,6}$/i, '') || '2.5D-Model';
  const hasContent = Boolean(
    snapshot?.model?.routes?.length
    || snapshot?.model?.components?.length
    || snapshot?.sourceComponents?.length
    || Object.keys(snapshot?.sourceGraph?.components || {}).length,
  );
  if (!hasContent) {
    if (allowEmptyNull) return { xml: null, name: `${title}.uxml`, title, count: 0 };
    return {
      xml: `<?xml version="1.0" encoding="utf-8"?><UXML schemaVersion="uxml-topology-v1"><Header data='${JSON.stringify({ projectName: title }).replace(/'/g, '&apos;')}'/><Components/><Anchors/></UXML>`,
      name: `${title}_empty.uxml`,
      title,
      count: 0,
    };
  }

  const ids = selectedOnly ? (getSelectionIds?.() || []).filter(Boolean) : [];
  const filtered = ids.length ? filterSnapshotBySelection(snapshot, ids) : null;
  const target = filtered || snapshot;
  const exported = serializeEngineeringExport('uxml', target);
  const name = filtered ? `${title}_sel_${ids.length}.uxml` : `${title}.uxml`;
  const count = (target.model?.routes?.length || 0) + (target.model?.components?.length || 0) + Object.keys(target.sourceGraph?.components || {}).length;
  return { xml: exported.text, name, title, count };
}

export async function openPlanStudioPopup(ctx) {
  const initial = await capturePlanUxmlFromEditor(ctx, true, { allowEmptyNull: true });
  const editorBridge = {
    syncSelection: () => capturePlanUxmlFromEditor(ctx, true),
    syncAll: () => capturePlanUxmlFromEditor(ctx, false),
  };
  let win = null;
  try {
    if (activePopup && !activePopup.closed) activePopup.close();
    win = window.open('', 'editor25dPlanStudioPopup', 'width=1440,height=900,menubar=no,toolbar=no,location=no,status=no,resizable=yes,scrollbars=yes');
  } catch { win = null; }

  if (win && win.document) {
    activePopup = win;
    const d = win.document;
    d.open();
    d.write(`<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"/><title>UXML Plan Drawing Studio — ${initial.title}</title><style>${PLAN_STUDIO_CSS}</style></head><body>${buildPlanStudioBodyHtml()}</body></html>`);
    d.close();
    const app = mountPlanStudioApp(d, { initialUxmlText: initial.xml, initialFileName: initial.name, editorBridge });
    win.focus?.();
    ctx.status?.(initial.xml ? `Opened Plan Studio popup (${initial.name})` : 'Opened Plan Studio popup (Preset + UXML Upload mode)', 'ok');
    return { mode: 'window', window: win, app, close: () => { if (!win.closed) win.close(); } };
  }

  // Fallback standalone fullscreen popup dialog when window.open is blocked
  if (fallbackDialog?.open) fallbackDialog.close();
  fallbackDialog?.remove();
  const dlg = document.createElement('dialog');
  fallbackDialog = dlg;
  dlg.className = 'standalone-popup-dialog plan-studio-dialog';
  dlg.style.cssText = 'width:96vw;height:92vh;max-width:96vw;max-height:92vh;padding:0;border:1px solid #94a3b8;border-radius:10px;background:#eef2f6;color:#1e293b;overflow:hidden;';
  const styleEl = document.createElement('style');
  styleEl.textContent = `.plan-studio-dialog .app-shell{margin:0;border:none;border-radius:0;max-width:none;height:92vh;display:flex;flex-direction:column;} .plan-studio-dialog .workspace{flex:1;min-height:0;overflow:auto;} .plan-close-x{position:absolute;right:10px;top:10px;z-index:200;background:#991b1b;color:#fff;border:1px solid #ef4444;border-radius:6px;padding:4px 9px;cursor:pointer;font-size:11px;font-weight:700;}`;
  const closeBtn = document.createElement('button');
  closeBtn.type = 'button'; closeBtn.className = 'plan-close-x'; closeBtn.textContent = 'Close';
  const wrap = document.createElement('div');
  wrap.style.cssText = 'width:100%;height:100%;position:relative;';
  wrap.innerHTML = `<style>${PLAN_STUDIO_CSS}</style>${buildPlanStudioBodyHtml()}`;
  dlg.append(styleEl, closeBtn, wrap);
  document.body.appendChild(dlg);
  const cleanup = () => { if (dlg.open) dlg.close(); dlg.remove(); if (fallbackDialog === dlg) fallbackDialog = null; };
  closeBtn.onclick = cleanup;
  dlg.addEventListener('close', cleanup, { once: true });
  ctx.ownWorkspaceDialog?.(dlg, cleanup);
  dlg.showModal();
  const app = mountPlanStudioApp(document, { initialUxmlText: initial.xml, initialFileName: initial.name, editorBridge });
  ctx.status?.(initial.xml ? `Opened Plan Studio dialog (${initial.name})` : 'Opened Plan Studio dialog (Preset + UXML Upload mode)', 'ok');
  return { mode: 'dialog', dialog: dlg, app, close: cleanup };
}
