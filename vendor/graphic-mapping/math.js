/**
 * Pure 3D/2D vector geometry, coordinate-basis transforms, and pipe-frame helpers
 * for GraphicMappingProtocol.v1. Zero browser or external library dependencies.
 */

export const WORLD_UP_PRESETS = Object.freeze({
  Y_UP: Object.freeze([0, 1, 0]),
  Z_UP: Object.freeze([0, 0, 1]),
  THREE_GLTF: Object.freeze([0, 1, 0]),
  CAD_Z_UP: Object.freeze([0, 0, 1]),
  UXML_Z_UP: Object.freeze([0, 0, 1])
});

export const BASIS_TRANSFORMS = Object.freeze({
  identity: Object.freeze([
    Object.freeze([1, 0, 0]),
    Object.freeze([0, 1, 0]),
    Object.freeze([0, 0, 1])
  ]),
  canvasEngineeringToNavis: Object.freeze([
    Object.freeze([0, 0, -1]),
    Object.freeze([-1, 0, 0]),
    Object.freeze([0, 1, 0])
  ]),
  yUpToZUp: Object.freeze([
    Object.freeze([1, 0, 0]),
    Object.freeze([0, 0, -1]),
    Object.freeze([0, 1, 0])
  ]),
  zUpToYUp: Object.freeze([
    Object.freeze([1, 0, 0]),
    Object.freeze([0, 0, 1]),
    Object.freeze([0, -1, 0])
  ])
});

const SQRT2_INV = Math.SQRT1_2;
const ISO_ELEV_SIN = 1 / Math.sqrt(6); // Vertical projection scale of horizontal X/Z axes in true isometric view
const ISO_R = Math.sqrt(2 / 3);
const ISO_S = 1 / Math.sqrt(3);

export const VIEW_PROJECTION_PRESETS = Object.freeze({
  plan_xy: Object.freeze({
    name: 'plan_xy',
    right: Object.freeze([1, 0, 0]),
    up: Object.freeze([0, 1, 0]),
    forward: Object.freeze([0, 0, 1])
  }),
  plan_xz: Object.freeze({
    name: 'plan_xz',
    right: Object.freeze([1, 0, 0]),
    up: Object.freeze([0, 0, -1]),
    forward: Object.freeze([0, 1, 0])
  }),
  elev_xy: Object.freeze({
    name: 'elev_xy',
    right: Object.freeze([1, 0, 0]),
    up: Object.freeze([0, 1, 0]),
    forward: Object.freeze([0, 0, 1])
  }),
  elev_xz: Object.freeze({
    name: 'elev_xz',
    right: Object.freeze([1, 0, 0]),
    up: Object.freeze([0, 0, 1]),
    forward: Object.freeze([0, -1, 0])
  }),
  elev_yz: Object.freeze({
    name: 'elev_yz',
    right: Object.freeze([0, 0, -1]),
    up: Object.freeze([0, 1, 0]),
    forward: Object.freeze([1, 0, 0])
  }),
  iso_ne: Object.freeze({
    name: 'iso_ne',
    right: Object.freeze([SQRT2_INV, 0, -SQRT2_INV]),
    up: Object.freeze([-ISO_ELEV_SIN, ISO_R, -ISO_ELEV_SIN]),
    forward: Object.freeze([ISO_S, ISO_S, ISO_S])
  }),
  iso_z_up: Object.freeze({
    name: 'iso_z_up',
    right: Object.freeze([SQRT2_INV, SQRT2_INV, 0]),
    up: Object.freeze([-ISO_ELEV_SIN, ISO_ELEV_SIN, ISO_R]),
    forward: Object.freeze([ISO_S, -ISO_S, ISO_S])
  })
});

export function toVec3(value, fallback = [0, 0, 0]) {
  if (Array.isArray(value) && value.length >= 3) {
    const x = Number(value[0]);
    const y = Number(value[1]);
    const z = Number(value[2]);
    if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) return [x, y, z];
  }
  if (value && typeof value === 'object') {
    const x = Number(value.x ?? value.X);
    const y = Number(value.y ?? value.Y);
    const z = Number(value.z ?? value.Z);
    if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) return [x, y, z];
  }
  return [...fallback];
}

export function add(a, b) {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

export function sub(a, b) {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

export function scale(v, factor) {
  return [v[0] * factor, v[1] * factor, v[2] * factor];
}

export function midpoint(a, b) {
  return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
}

export function dot(a, b) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

export function cross(a, b) {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0]
  ];
}

export function vecLength(v) {
  return Math.hypot(v[0], v[1], v[2]);
}

export function normalize(v, fallback = [1, 0, 0]) {
  const len = vecLength(v);
  return len > 1e-9 ? scale(v, 1 / len) : [...fallback];
}

export function orthogonal(dir) {
  const d = normalize(dir, [1, 0, 0]);
  const ref = Math.abs(d[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  return normalize(cross(d, ref), [0, 0, 1]);
}

export function clamp(value, min, max) {
  return Math.min(max, Math.max(min, Number(value)));
}

export function roundNum(value, decimals = 6) {
  if (!Number.isFinite(Number(value))) return 0;
  const factor = 10 ** decimals;
  return Math.round(Number(value) * factor) / factor;
}

export function roundVec3(v, decimals = 6) {
  return [roundNum(v[0], decimals), roundNum(v[1], decimals), roundNum(v[2], decimals)];
}

export function positiveNumber(value, fallback = null) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

/**
 * Resolves a worldUp vector from preset string or explicit 3-vector.
 */
export function resolveWorldUp(worldUp) {
  if (typeof worldUp === 'string') {
    const key = worldUp.trim().toUpperCase().replace(/[\s-]+/g, '_');
    if (WORLD_UP_PRESETS[key]) return [...WORLD_UP_PRESETS[key]];
  }
  const vec = toVec3(worldUp, WORLD_UP_PRESETS.Y_UP);
  return vecLength(vec) > 1e-9 ? normalize(vec) : [...WORLD_UP_PRESETS.Y_UP];
}

/**
 * Computes the two canonical horizontal basis axes perpendicular to worldUp.
 * For Y-up -> [[1,0,0], [0,0,1]] (X, Z). For Z-up -> [[1,0,0], [0,1,0]] (X, Y).
 */
export function horizontalAxesForUp(worldUp) {
  const up = resolveWorldUp(worldUp);
  if (Math.abs(up[2]) > 0.92) {
    return [[1, 0, 0], [0, 1, 0]];
  }
  if (Math.abs(up[1]) > 0.92) {
    return [[1, 0, 0], [0, 0, 1]];
  }
  const seed = Math.abs(dot(up, [1, 0, 0])) < 0.9 ? [1, 0, 0] : [0, 1, 0];
  const e1 = normalize(sub(seed, scale(up, dot(seed, up))), [1, 0, 0]);
  const e2 = normalize(cross(up, e1), [0, 0, 1]);
  return [e1, e2];
}

/**
 * Derives an orthonormal pipe-local & gravity-relative frame:
 *  - tangent: unit vector along pipe centerline
 *  - worldUp: unit vector opposing gravity
 *  - isVertical: true when |dot(tangent, worldUp)| > 0.92
 *  - lateralH: horizontal lateral perpendicular to pipe and worldUp (t x worldUp)
 *  - lateralV: in-plane upward normal (aligned with +worldUp when non-vertical)
 *  - horizontalAxes: orthogonal horizontal basis pair for vertical-pipe 4-way guides
 */
export function derivePipeFrame(pipeTangent, worldUpInput = WORLD_UP_PRESETS.Y_UP) {
  const worldUp = resolveWorldUp(worldUpInput);
  const horizontalAxes = horizontalAxesForUp(worldUp);
  const tangent = normalize(toVec3(pipeTangent, horizontalAxes[0]), horizontalAxes[0]);
  const isVertical = Math.abs(dot(tangent, worldUp)) > 0.92;

  if (isVertical) {
    return {
      tangent,
      worldUp,
      isVertical: true,
      lateralH: horizontalAxes[0],
      lateralV: horizontalAxes[1],
      horizontalAxes
    };
  }

  const lateralH = normalize(cross(tangent, worldUp), horizontalAxes[1]);
  let lateralV = normalize(cross(lateralH, tangent), worldUp);
  if (dot(lateralV, worldUp) < 0) lateralV = scale(lateralV, -1);

  return {
    tangent,
    worldUp,
    isVertical: false,
    lateralH,
    lateralV,
    horizontalAxes
  };
}

/**
 * Deterministically resolves a valve stem / operator up vector orthogonal to pipe tangent.
 */
export function resolveOperatorDirection(pipeTangent, worldUpInput = WORLD_UP_PRESETS.Y_UP, explicitOperatorDir = null) {
  const frame = derivePipeFrame(pipeTangent, worldUpInput);
  if (explicitOperatorDir) {
    const raw = toVec3(explicitOperatorDir, [0, 0, 0]);
    if (vecLength(raw) > 1e-6) {
      const projected = sub(raw, scale(frame.tangent, dot(raw, frame.tangent)));
      if (vecLength(projected) > 1e-4) {
        return { dir: normalize(projected), source: 'EXPLICIT', frame };
      }
      return { dir: normalize(raw), source: 'EXPLICIT_COLLINEAR', frame };
    }
  }

  if (!frame.isVertical) {
    return { dir: frame.lateralV, source: 'GRAVITY_PROJECTED', frame };
  }

  return { dir: frame.lateralH, source: 'VERTICAL_DETERMINISTIC', frame };
}

/**
 * Parses an axis string/sign pair into unit direction without silently assuming '+' when unsigned.
 */
export function parseAxisToken(axisToken, signToken = '', worldUpInput = WORLD_UP_PRESETS.Y_UP) {
  const raw = String(axisToken || '').trim().toUpperCase();
  const signRaw = String(signToken || '').trim().toUpperCase();
  if (!raw && !signRaw) return null;

  const semanticMap = {
    UP: '+UP', TOP: '+UP', DOWN: '-UP', BOTTOM: '-UP',
    GLOBAL_Y: '+Y', GLOBAL_Z: '+Z', GLOBAL_X: '+X'
  };
  const resolved = semanticMap[raw] || raw;
  if (resolved === '+UP' || resolved === '-UP') {
    const up = resolveWorldUp(worldUpInput);
    const sign = resolved.startsWith('-') ? -1 : 1;
    return { axis: 'UP', sign: sign > 0 ? '+' : '-', hasExplicitSign: true, dir: scale(up, sign) };
  }

  const signedMatch = resolved.match(/(?:^|[^A-Z0-9])([+-])\s*([XYZ])(?:[^A-Z0-9]|$)/);
  if (signedMatch) {
    return buildParsedAxis(signedMatch[2], signedMatch[1], true);
  }

  const unsignedMatch = resolved.match(/(?:^|[^A-Z0-9])([XYZ])(?:[^A-Z0-9]|$)/);
  if (!unsignedMatch) return null;

  const axis = unsignedMatch[1];
  if (/^-|MINUS|NEG/.test(signRaw)) return buildParsedAxis(axis, '-', true);
  if (/^\+|PLUS|POS/.test(signRaw)) return buildParsedAxis(axis, '+', true);
  return buildParsedAxis(axis, '', false);
}

function buildParsedAxis(axis, sign, hasExplicitSign) {
  const factor = sign === '-' ? -1 : 1;
  const dir = axis === 'X' ? [factor, 0, 0] : axis === 'Y' ? [0, factor, 0] : [0, 0, factor];
  return { axis, sign, hasExplicitSign, dir };
}

/**
 * Resolves a 3x3 basis transform matrix from name or matrix array.
 */
export function resolveBasisMatrix(transform) {
  if (!transform) return BASIS_TRANSFORMS.identity;
  if (typeof transform === 'string') {
    return BASIS_TRANSFORMS[transform] || BASIS_TRANSFORMS.identity;
  }
  if (Array.isArray(transform) && transform.length === 3 && transform.every((row) => Array.isArray(row) && row.length >= 3)) {
    return transform.map((row) => [Number(row[0]) || 0, Number(row[1]) || 0, Number(row[2]) || 0]);
  }
  if (transform.matrix) return resolveBasisMatrix(transform.matrix);
  return BASIS_TRANSFORMS.identity;
}

export function applyMatrix3Point(point, matrix) {
  const m = resolveBasisMatrix(matrix);
  const p = toVec3(point);
  return [
    m[0][0] * p[0] + m[0][1] * p[1] + m[0][2] * p[2],
    m[1][0] * p[0] + m[1][1] * p[1] + m[1][2] * p[2],
    m[2][0] * p[0] + m[2][1] * p[1] + m[2][2] * p[2]
  ];
}

export function applyMatrix3Dir(dir, matrix) {
  return normalize(applyMatrix3Point(dir, matrix));
}

export function resolveViewProjection(view = 'iso_ne') {
  if (typeof view === 'string') {
    return VIEW_PROJECTION_PRESETS[view] || VIEW_PROJECTION_PRESETS.iso_ne;
  }
  if (view && view.right && view.up && view.forward) {
    return {
      name: view.name || 'custom',
      right: normalize(toVec3(view.right, [1, 0, 0])),
      up: normalize(toVec3(view.up, [0, 1, 0])),
      forward: normalize(toVec3(view.forward, [0, 0, 1]))
    };
  }
  return VIEW_PROJECTION_PRESETS.iso_ne;
}

/**
 * Projects a 3D world point to 2D SVG view coordinates (with SVG Y inverted upward -> downward).
 */
export function projectPointTo2D(point, viewProjection) {
  const p = toVec3(point);
  const v = resolveViewProjection(viewProjection);
  return {
    x: dot(p, v.right),
    y: -dot(p, v.up),
    depth: dot(p, v.forward)
  };
}

/**
 * Projects a 3D unit direction to 2D SVG screen-space vector + foreshortening ratio.
 */
export function projectDirTo2D(dir, viewProjection) {
  const d = normalize(toVec3(dir, [1, 0, 0]));
  const v = resolveViewProjection(viewProjection);
  const dx = dot(d, v.right);
  const dy = -dot(d, v.up);
  const depth = dot(d, v.forward);
  const len2d = Math.hypot(dx, dy);
  return {
    dx: len2d > 1e-9 ? dx / len2d : 0,
    dy: len2d > 1e-9 ? dy / len2d : 0,
    projectedLength: len2d,
    depth,
    isForeshortened: Math.abs(depth) > 0.88 || len2d < 0.15
  };
}
