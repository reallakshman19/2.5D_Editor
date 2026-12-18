const radians = Math.PI / 180;
const tolerance = 1e-8;
const finitePoint = p => p && [p.x, p.y, p.z ?? 0].every(Number.isFinite);
const along = (p, dx, dy, z = p.z ?? 0) => ({ x: p.x + dx, y: p.y + dy, z });
const zeroTiny = n => Math.abs(n) < Number.EPSILON ? 0 : n;

export function hasFixedDimensionText(text) {
  const value = String(text ?? '');
  return Boolean(value) && !value.includes('<>');
}

/** WCS definition points and dimension-line intersections for planar linear/aligned dimensions. */
export function linearDimension(entity, points = entity?.geometry?.defPoints) {
  const g = entity?.geometry;
  const flags = entity?.attributes?.dimType ?? 0;
  const kind = flags & 7;
  const n = g?.extrusion;
  if (entity?.type !== 'DIMENSION' || kind > 1 || (n && (n.x || n.y || n.z !== 1))) return null;
  if (g.obliqueAngle) return null; // Oblique extension lines need their own intersections.
  const { p10, p11, p13, p14 } = points || {};
  if (![p10, p13, p14].every(finitePoint)) return null;
  const z = p10.z ?? 0;
  if ([p13, p14].some(p => Math.abs((p.z ?? 0) - z) > tolerance)) return null;
  if (p11 && (!finitePoint(p11) || Math.abs((p11.z ?? 0) - z) > tolerance)) return null;
  const dx = p14.x - p13.x, dy = p14.y - p13.y;
  // Older dimensions created by this editor omitted group 50. Their placement
  // point is the second intersection, which retains the vertical orientation.
  const legacyVertical = !entity.attributes?.styleName && Math.abs(p10.y - p14.y) < tolerance
    && Math.abs(p10.x - p14.x) > tolerance;
  const angle = kind === 1 ? Math.atan2(dy, dx) : (g.rotation ?? (legacyVertical ? 90 : 0)) * radians;
  const ux = zeroTiny(Math.cos(angle)), uy = zeroTiny(Math.sin(angle));
  const signedLength = dx * ux + dy * uy;
  if (!Number.isFinite(signedLength) || Math.abs(signedLength) <= tolerance) return null;
  const normal = { x: -uy, y: ux };
  const intersection = point => {
    const offset = (p10.x - point.x) * normal.x + (p10.y - point.y) * normal.y;
    return along(point, offset * normal.x, offset * normal.y, z);
  };
  const start = intersection(p13), end = intersection(p14);
  const middle = along(start, (end.x - start.x) / 2, (end.y - start.y) / 2);
  return { z, kind, flags, start, end, middle, ux, uy, normal, signedLength, length: Math.abs(signedLength) };
}

export function editableLinearDimension(entity) {
  if (entity?.source?.rawTags?.some(tag => tag.code === 102 && /^\{ACAD_(REACTORS|XDICTIONARY)$/i.test(tag.value.trim()))) return null;
  return linearDimension(entity);
}

export function linearDimensionEdit(entity, updates) {
  const before = editableLinearDimension(entity);
  if (!before) throw new Error('This dimension needs unsupported plane or association handling');
  const points = { ...entity.geometry.defPoints };
  const merge = (current, patch) => {
    const next = {
      x: Number(patch.x ?? current.x), y: Number(patch.y ?? current.y), z: Number(patch.z ?? current.z ?? before.z),
    };
    if (!finitePoint(next) || Math.abs((next.z ?? 0) - before.z) > tolerance) {
      throw new Error('Dimension grips must stay on the source plane');
    }
    return next;
  };
  if (updates.start) points.p13 = merge(points.p13, updates.start);
  if (updates.end) points.p14 = merge(points.p14, updates.end);
  if (updates.placement) points.p10 = merge(points.p10, updates.placement);
  // Cache the legacy angle before moving its definition points.
  const rotated = before.kind === 0 && entity.geometry.rotation == null && !entity.attributes?.styleName;
  const rotation = rotated ? Math.atan2(before.uy, before.ux) / radians : entity.geometry.rotation;
  const basis = rotated ? { ...entity, geometry: { ...entity.geometry, rotation } } : entity;
  let next = linearDimension(basis, points);
  if (!next) throw new Error('Dimension extension origins must define a non-zero measurement');
  if (updates.measurement != null) {
    const value = Number(updates.measurement);
    if (!Number.isFinite(value) || value <= tolerance) throw new Error('Measurement must be positive');
    const delta = Math.sign(next.signedLength) * (value - next.length);
    points.p14 = along(points.p14, next.ux * delta, next.uy * delta);
    next = linearDimension(basis, points);
    if (!next) throw new Error('Measurement cannot be represented at these coordinates');
  }
  if (updates.start || updates.end || updates.placement || updates.measurement != null) {
    points.p10 = next.end;
    if (points.p11) {
      const dx = next.middle.x - before.middle.x, dy = next.middle.y - before.middle.y;
      // Keep user-positioned text in place on a stretch. Follow a moved dimension line.
      if (!(before.flags & 128) || updates.placement) points.p11 = along(points.p11, dx, dy);
    }
  }
  const text = updates.text != null ? String(updates.text) : entity.attributes?.text ?? '';
  if (/[\r\n\0]/.test(text)) throw new Error('Dimension text must use DXF formatting for line breaks');
  return { before, next, points, text, rotation };
}
