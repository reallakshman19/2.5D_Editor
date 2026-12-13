/**
 * js/renderer/cad-entity-pick.js
 *
 * Shared CAD pointer hit-testing helper used across marquee click selection,
 * context menu entity targeting, and double-click text editing.
 */

// Use the painted canvas, rather than its potentially differently sized host.
// Non-DOM callers may supply their existing container. Never invent a point.
export function cadPointerNdc(ev,renderer,container){
  const rect=(renderer?._renderer?.domElement||container)?.getBoundingClientRect?.();
  if(!rect||!(rect.width>0)||!(rect.height>0)||!Number.isFinite(ev?.clientX)||!Number.isFinite(ev?.clientY))return null;
  const x=(ev.clientX-rect.left)*2/rect.width-1,y=1-(ev.clientY-rect.top)*2/rect.height;
  return Number.isFinite(x)&&Number.isFinite(y)?{x,y,rect}:null;
}

export function isRendererPlanView(renderer) {
  const cam = renderer?._camera;
  const THREE = renderer?.getThree?.();
  if (!cam || !THREE?.Vector3) return true;
  const dir = new THREE.Vector3();
  cam.getWorldDirection(dir);
  return Math.abs(dir.z) >= 0.7;
}

export function pickCadEntityAtEvent({
  ev,
  container = null,
  renderer = null,
  cadSession = null,
  hoverController = null,
  fallbackWorldPt = null,
  useHover = true,
} = {}) {
  if (!ev || !container || !renderer || !cadSession?.hasDocument?.()) return null;
  const ndc=cadPointerNdc(ev,renderer,container);
  if(!ndc)return null;
  const {x:ndcX,y:ndcY,rect}=ndc;

  let hitId = useHover ? (hoverController?.getActiveHoverId?.() || null) : null;
  const spatialIndex = cadSession.spatialIndex;
  const isPlan = isRendererPlanView(renderer);

  if (!hitId && isPlan && spatialIndex) {
    const pickPt = renderer.pickPlane?.(ndcX, ndcY, 0) || fallbackWorldPt;
    if (pickPt) {
      const cam = renderer._camera;
      const tol = cam?.isOrthographicCamera
        ? Math.max((9 * ((cam.top - cam.bottom) / (cam.zoom || 1))) / Math.max(rect.height, 1), 1)
        : Math.max((cam?.position?.distanceTo?.(renderer._controls?.target) || 500) * 0.015, 2);
      const hits = spatialIndex.searchPoint?.(pickPt.x, pickPt.y, tol, { preferSmallest: true }) || [];
      if (hits.length > 0) hitId = hits[0];
    }
  }

  if (!hitId && !isPlan && spatialIndex?.searchProjectedPoint && renderer.projectWorldToNdc) {
    const ndcTol = Math.max(24 / Math.max(Math.min(rect.width, rect.height), 1), 0.025);
    const hits = spatialIndex.searchProjectedPoint(
      { x: ndcX, y: ndcY },
      (x, y, z) => renderer.projectWorldToNdc(x, y, z),
      ndcTol,
      { preferSmallest: true },
    ) || [];
    if (hits.length > 0) hitId = hits[0];
  }

  if (!hitId && renderer.pick) {
    const meshHit = renderer.pick(ndcX, ndcY);
    hitId = meshHit?.comp?.sourceEntityId || meshHit?.comp?.id || null;
  }

  if (!hitId) return null;
  const entity = cadSession.getEntity?.(hitId) || null;
  return entity && !entity.state?.deleted ? entity : null;
}
