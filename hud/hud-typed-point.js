/**
 * hud/hud-typed-point.js
 * WT-01 SP-11 (E-03): a point typed in the CAD command bar for the HUD route Line tool.
 *   x,y,z      absolute (x,y alone keeps the current elevation)
 *   @dx,dy,dz  relative to the last point (the line anchor; the origin before the first point)
 * Returns {point} or {error}; null when the text is not a point (so it can go elsewhere).
 */
const NUM = '[+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:e[+-]?\\d+)?';
const POINT = new RegExp(`^(@)?\\s*(${NUM})\\s*[, ]\\s*(${NUM})(?:\\s*[, ]\\s*(${NUM}))?$`, 'i');
export function isTypedPoint(text) { return POINT.test(String(text ?? '').trim()); }
export function parseTypedPoint(text, last, elevation = 0) {
  const m = String(text ?? '').trim().match(POINT);
  if (!m) return null;
  const [x, y] = [Number(m[2]), Number(m[3])], z = m[4] == null ? null : Number(m[4]);
  if (![x, y, z ?? 0].every(Number.isFinite)) return { error: 'Coordinates must be finite numbers' };
  if (m[1]) {
    const base = last && [last.x, last.y, last.z].every(Number.isFinite) ? last : { x: 0, y: 0, z: Number(elevation) || 0 };
    return { point: { x: base.x + x, y: base.y + y, z: base.z + (z ?? 0) }, relative: true };
  }
  return { point: { x, y, z: z ?? (last && Number.isFinite(last.z) ? last.z : Number(elevation) || 0) }, relative: false };
}
