// Standalone isolated dialog launcher for UXML Plan Drawing Studio
// supporting uxml-topology-v1, uxml-topology-v2.1, and Smart 2D / 3D Edit geometry selection.
import { serializeEngineeringExport } from '../../formats/engineering/export-snapshot.js';
import { PLAN_STUDIO_CSS, buildPlanStudioBodyHtml } from './plan/plan-studio-template.js';
import { mountPlanStudioApp } from './plan/plan-studio-app.js';
import { escHtml, openIsolatedStudioModal } from './shared/popup-dialog-host.js';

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
  const title = String(projectName?.() || 'Smart-2D-Model').replace(/\.[a-z0-9]{2,6}$/i, '') || 'Smart-2D-Model';
  const hasContent = Boolean(
    snapshot?.model?.routes?.length
    || snapshot?.model?.components?.length
    || snapshot?.sourceComponents?.length
    || Object.keys(snapshot?.sourceGraph?.components || {}).length,
  );
  if (!hasContent) {
    if (allowEmptyNull) return { xml: null, name: `${title}.uxml`, title, count: 0 };
    return {
      xml: `<?xml version="1.0" encoding="utf-8"?><UXML schemaVersion="uxml-topology-v1"><Header data='${escHtml(JSON.stringify({ projectName: title }))}'/><Components/><Anchors/></UXML>`,
      name: `${title}_empty.uxml`,
      title,
      count: 0,
    };
  }

  const ids = selectedOnly ? (getSelectionIds?.() || []).filter(Boolean) : [];
  const filtered = ids.length ? filterSnapshotBySelection(snapshot, ids) : null;
  const target = filtered || snapshot;
  // The whole model instead of a selection is never loaded without saying so.
  const note = !selectedOnly || filtered ? '' : ids.length ? `None of the ${ids.length} selected items can be drawn here, so the whole model was loaded` : 'Nothing is selected, so the whole model was loaded';
  const exported = serializeEngineeringExport('uxml', target);
  const name = filtered ? `${title}_sel_${ids.length}.uxml` : `${title}.uxml`;
  const count = (target.model?.routes?.length || 0) + (target.model?.components?.length || 0) + Object.keys(target.sourceGraph?.components || {}).length;
  return { xml: exported.text, name, title, count, note };
}

export async function openPlanStudioPopup(ctx) {
  const initial = await capturePlanUxmlFromEditor(ctx, true, { allowEmptyNull: true });
  const editorBridge = {
    syncSelection: () => capturePlanUxmlFromEditor(ctx, true),
    syncAll: () => capturePlanUxmlFromEditor(ctx, false),
  };
  return openIsolatedStudioModal({
    title: `Plan Drawing Studio — ${initial.title}`,
    cssText: PLAN_STUDIO_CSS,
    bodyHtml: buildPlanStudioBodyHtml(),
    dialogClass: 'plan-studio-dialog',
    ownWorkspaceDialog: ctx.ownWorkspaceDialog,
    mountApp: doc => mountPlanStudioApp(doc, { initialUxmlText: initial.xml, initialFileName: initial.name, editorBridge }),
    onStatus: () => ctx.status?.(initial.xml ? `Opened Plan Studio (${initial.name})` : 'Opened Plan Studio (Preset + UXML Upload mode)', 'ok'),
  });
}
