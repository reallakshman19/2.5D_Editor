// Standalone isolated dialog launcher for 3D ISO Studio v7
// wired to Smart 2D / 3D Edit geometry selection + DXF + standalone W3D/XML DWF ingestion.
import { captureEditorSelectionToIsoScene, finalizeIsoScene } from './iso/iso-scene-ingest.js';
import { ISO_STUDIO_CSS, buildIsoStudioBodyHtml } from './iso/iso-studio-template.js';
import { mountIsoStudioApp } from './iso/iso-studio-app.js';
import { openIsolatedStudioModal } from './shared/popup-dialog-host.js';

export async function captureIsoSceneFromEditor({ getComponents, getSolidSnapshot, getSelectionIds, projectName }, selectedOnly = true) {
  const ids = selectedOnly ? (getSelectionIds?.() || []).filter(Boolean) : [];
  const components = getComponents?.() || [];
  const title = String(projectName?.() || 'Smart 2D model').replace(/\.[a-z0-9]{2,6}$/i, '');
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
  return openIsolatedStudioModal({
    title: `3D ISO Studio — ${initialScene.title}`,
    cssText: ISO_STUDIO_CSS,
    bodyHtml: buildIsoStudioBodyHtml(),
    dialogClass: 'iso-studio-dialog',
    ownWorkspaceDialog: ctx.ownWorkspaceDialog,
    mountApp: doc => mountIsoStudioApp(doc, { initialScene, editorBridge }),
    onStatus: () => ctx.status?.(`Opened 3D ISO Studio (${initialScene.instances.length} part(s))`, 'ok'),
  });
}
