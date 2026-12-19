import { add, roundNum, roundVec3, scale } from "./math.js";

export function resolveDim(explicitVal, catalogueVal, fallbackVal) {
  if (explicitVal > 0) return { value: roundNum(explicitVal, 4), source: 'EXPLICIT' };
  if (catalogueVal > 0) return { value: roundNum(catalogueVal, 4), source: 'CATALOGUE' };
  return { value: roundNum(fallbackVal, 4), source: 'PROPORTIONAL_FALLBACK' };
}

export function pointAtDist(origin, dir, dist) {
  return add(origin, scale(dir, dist));
}

export function makeCylinder(role, startMm, endMm, radiusMm, colorRole, extra = {}) {
  return {
    kind: 'cylinder',
    role,
    startMm: roundVec3(startMm),
    endMm: roundVec3(endMm),
    radiusMm: roundNum(Math.max(radiusMm, 0.5), 4),
    colorRole,
    ...extra
  };
}

export function makeFrustum(role, startMm, endMm, radiusStartMm, radiusEndMm, colorRole, extra = {}) {
  return {
    kind: 'frustum',
    role,
    startMm: roundVec3(startMm),
    endMm: roundVec3(endMm),
    radiusStartMm: roundNum(Math.max(radiusStartMm, 0.5), 4),
    radiusEndMm: roundNum(Math.max(radiusEndMm, 0.5), 4),
    colorRole,
    ...extra
  };
}
