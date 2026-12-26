import {sceneXYZ} from '../../core/engineering/scene-axes.js';
import {cadPointerNdc} from './cad-entity-pick.js';

export const portSnapPixels = 10;

export function isBranchPlanView(renderer) {
  const camera = renderer._camera;
  return camera?.isOrthographicCamera && Math.abs(camera.getWorldDirection(new (renderer.getThree().Vector3)()).y) > 1 - 1e-10;
}

export function branchPointerRegion(event, renderer, host) {
  const ndc = cadPointerNdc(event, renderer, host);
  if (!ndc || !isBranchPlanView(renderer) || Math.abs(ndc.x) > 1 || Math.abs(ndc.y) > 1) return null;
  const {x, y, rect} = ndc;
  const point = renderer.pickPlane(x, y, 0);
  const offset = renderer.pickPlane(x + 2 * portSnapPixels / rect.width, y + 2 * portSnapPixels / rect.height, 0);
  if (!point || !offset) return null;
  const tolerance = Math.hypot(point.x - offset.x, point.y - offset.y);
  const distance = p => {
    const q = renderer.projectWorldToNdc(...sceneXYZ(p.x, p.y, p.z), true);
    if (!q || Math.abs(q.z) > 1) return Infinity;
    return Math.hypot((q.x - x) * rect.width / 2, (q.y - y) * rect.height / 2);
  };
  return {point, tolerance, distance};
}
