// Where a pipe starts, and with which values: those of the running line, else the last ones used, else those of the project.
import {getActiveRouteAnchor} from './hud-line-draw.js';
import {safeResolveLineDraftPreview} from './hud-line-professional.js';
import {pipeOptions} from './hud-memory.js';
export function hasRealRouteAnchor(shellApi) {
  const route = shellApi?.getRouteEngine?.()?.getActiveRoute?.();
  const selected = shellApi?.getSelectedComponent?.();
  return route?.nodes?.length > 0 || Boolean(selected?.geometry?.origin || selected?.geometry?.ep2 || selected?.geometry?.ep1);
}
export function buildInitialLineDraft(shellApi, prev = {}) {
  const axis = String(prev.axis || 'X').toUpperCase(),kept=pipeOptions(),given=shellApi?.getRouteEngine?.()?.getProjectDefaults?.()||{},defaults={...given,...Object.fromEntries(Object.entries(kept).filter(([,v])=>v))};
  const routeId = shellApi?.getRouteEngine?.()?.getActiveRoute?.()?.id || prev.routeId || null;
  const anchorPoint = prev.anchorPoint || (hasRealRouteAnchor(shellApi) ? getActiveRouteAnchor(shellApi) : null);
  return safeResolveLineDraftPreview({
    axis, sign: prev.sign < 0 ? -1 : 1, lengthMm: Number(prev.lengthMm) > 0 ? Number(prev.lengthMm) : (defaults.lineLengthMm??1000),
    routeId, inputMode: prev.inputMode || 'Length', angleDeg: Number(prev.angleDeg) || 0, dx: Number(prev.dx) || 0,
    dy: Number(prev.dy) || 0, dz: Number(prev.dz) || 0, commandText: String(prev.commandText || ''), anchorPoint,
    cornerMode:prev.cornerMode||defaults.cornerMode||'manual',elbowSubtype:prev.elbowSubtype??defaults.elbowSubtype??'',elbowEndType:prev.elbowEndType??defaults.elbowEndType??'',elbowRecordId:prev.elbowRecordId??'',riseMm:prev.riseMm??'',lateralMm:prev.lateralMm??'',runMm:prev.runMm??'',offsetAngle:prev.offsetAngle??'90',offsetMode:prev.offsetMode??'relative',targetX:prev.targetX??'',targetY:prev.targetY??'',targetZ:prev.targetZ??'',offsetSummary:prev.offsetSummary??'',
    previewPoint: prev.previewPoint || null, size: prev.size || defaults.size || '', schedule: prev.schedule || defaults.schedule || '', rating: prev.rating || defaults.rating || '', pipelineRef: prev.pipelineRef || '', startElevationMm:prev.startElevationMm??defaults.startElevationMm??0,
  });
}
