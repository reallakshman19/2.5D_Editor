import {
  add,
  applyMatrix3Dir,
  applyMatrix3Point,
  cross,
  midpoint,
  normalize,
  orthogonal,
  resolveBasisMatrix,
  roundNum,
  roundVec3,
  scale,
  sub,
  vecLength
} from './math.js';

export const RVM_GRAPHIC_ADAPTER_SCHEMA = 'RvmGraphicAdapter.v1';

export const RVM_MATERIAL_BY_ROLE = Object.freeze({
  pipe: 1,
  bend: 14,
  fitting: 2,
  flange: 2,
  flange_face: 2,
  gasket: 7,
  valve: 4,
  bolt: 1,
  rigid: 2,
  rest: 6,
  holddown: 22,
  guide: 17,
  axial: 19,
  spring: 31,
  warning: 11
});

/**
 * Compiles SupportGraphicIR or ComponentGraphicIR primitives into writer-safe RVM primitives
 * (cylinder code-8, snout code-7, box code-2, sphere code-9), applying basisTransform strictly here.
 */
export function compileGraphicIrToRvmPrimitives(ir, options = {}) {
  if (!ir || !Array.isArray(ir.primitives)) return [];
  const matrix = resolveBasisMatrix(options.basisTransform || 'identity');
  const materialMap = { ...RVM_MATERIAL_BY_ROLE, ...(options.materialMap || {}) };
  const arrowHeadStyle = options.arrowHeadStyle || 'snout';
  const baseName = sanitizeRvmName(options.namePrefix || ir.id || ir.family || ir.componentClass || 'ITEM');
  const out = [];

  for (const p of ir.primitives) {
    const mat = materialMap[p.colorRole] ?? materialMap.pipe;
    const roleName = `${baseName}_${sanitizeRvmName(p.role || p.kind)}`;

    if (p.kind === 'cylinder') {
      const a = applyMatrix3Point(p.startMm, matrix);
      const b = applyMatrix3Point(p.endMm, matrix);
      pushCylinderIfValid(out, roleName, a, b, p.radiusMm, mat, p.role);
    } else if (p.kind === 'frustum') {
      const a = applyMatrix3Point(p.startMm, matrix);
      const b = applyMatrix3Point(p.endMm, matrix);
      const delta = sub(b, a);
      const height = vecLength(delta);
      if (height > 1e-4) {
        out.push({
          kind: 'snout',
          name: roleName,
          role: p.role,
          center: roundVec3(midpoint(a, b)),
          direction: roundVec3(normalize(delta)),
          radiusBottom: roundNum(Math.max(p.radiusStartMm, 0), 4),
          radiusTop: roundNum(Math.max(p.radiusEndMm, 0), 4),
          height: roundNum(height, 4),
          offsetX: roundNum(p.offsetXMm || 0, 4),
          offsetY: roundNum(p.offsetYMm || 0, 4),
          material: mat
        });
      }
    } else if (p.kind === 'sphere') {
      out.push({
        kind: 'sphere',
        name: roleName,
        role: p.role,
        center: roundVec3(applyMatrix3Point(p.centerMm, matrix)),
        diameter: roundNum(Math.max(p.radiusMm * 2, 1), 4),
        material: mat
      });
    } else if (p.kind === 'torus_ring') {
      const center = applyMatrix3Point(p.centerMm, matrix);
      const normal = applyMatrix3Dir(p.normalDir || [0, 1, 0], matrix);
      const u = orthogonal(normal);
      const v = normalize(cross(normal, u));
      const segs = Math.max(8, p.segments || 12);
      const R = p.majorRadiusMm || 40;
      const tubeR = Math.max(p.tubeRadiusMm || 6, 1);
      const miter = tubeR * Math.tan(Math.PI / segs);
      for (let i = 0; i < segs; i += 1) {
        const a1 = (2 * Math.PI * i) / segs;
        const a2 = (2 * Math.PI * (i + 1)) / segs;
        const pt1 = add(center, add(scale(u, R * Math.cos(a1)), scale(v, R * Math.sin(a1))));
        const pt2 = add(center, add(scale(u, R * Math.cos(a2)), scale(v, R * Math.sin(a2))));
        const dir = normalize(sub(pt2, pt1));
        pushCylinderIfValid(out, `${roleName}_SEG_${i + 1}`, sub(pt1, scale(dir, miter)), add(pt2, scale(dir, miter)), tubeR, mat, p.role);
      }
    } else if (p.kind === 'arc_elbow') {
      const ep1 = applyMatrix3Point(p.ep1Mm, matrix);
      const cp = applyMatrix3Point(p.cpMm, matrix);
      const ep2 = applyMatrix3Point(p.ep2Mm, matrix);
      const segs = Math.max(6, p.segments || 14);
      const rad = Math.max(p.radiusMm || 25, 1);
      const miter = rad * Math.tan(Math.PI / (segs * 4));
      let prev = ep1;
      for (let i = 1; i <= segs; i += 1) {
        const t = i / segs;
        const mt = 1 - t;
        const cur = [
          mt * mt * ep1[0] + 2 * mt * t * cp[0] + t * t * ep2[0],
          mt * mt * ep1[1] + 2 * mt * t * cp[1] + t * t * ep2[1],
          mt * mt * ep1[2] + 2 * mt * t * cp[2] + t * t * ep2[2]
        ];
        const segDir = normalize(sub(cur, prev));
        pushCylinderIfValid(out, `${roleName}_ARC_${i}`, sub(prev, scale(segDir, i === 1 ? 0 : miter)), add(cur, scale(segDir, i === segs ? 0 : miter)), rad, mat, p.role);
        prev = cur;
      }
    } else if (p.kind === 'arrow') {
      const tip = applyMatrix3Point(p.tipMm, matrix);
      const dir = applyMatrix3Dir(p.dir, matrix);
      const headLen = Math.max(p.headLengthMm || p.lengthMm * 0.32, 4);
      const shaftStart = applyMatrix3Point(p.baseMm, matrix);
      const shaftEnd = sub(tip, scale(dir, headLen));
      if (arrowHeadStyle === 'compact-bar') {
        const perp = orthogonal(dir);
        pushCylinderIfValid(out, `${roleName}_BAR`, shaftStart, tip, Math.max(p.stemRadiusMm || 2, 1), mat, p.role);
        pushCylinderIfValid(out, `${roleName}_TICK`, sub(tip, scale(perp, headLen * 0.5)), add(tip, scale(perp, headLen * 0.5)), Math.max(p.stemRadiusMm || 2, 1), mat, `${p.role}_TICK`);
      } else {
        pushCylinderIfValid(out, `${roleName}_STEM`, shaftStart, shaftEnd, Math.max(p.stemRadiusMm || 3, 1), mat, `${p.role}_STEM`);
        out.push({
          kind: 'snout',
          name: `${roleName}_HEAD`,
          role: `${p.role}_HEAD`,
          center: roundVec3(sub(tip, scale(dir, headLen * 0.5))),
          direction: roundVec3(dir),
          radiusBottom: roundNum(Math.max(p.headRadiusMm || 10, 1), 4),
          radiusTop: roundNum(Math.max((p.headRadiusMm || 10) * 0.05, 0.5), 4),
          height: roundNum(headLen, 4),
          offsetX: 0,
          offsetY: 0,
          material: mat
        });
      }
    } else if (p.kind === 'coil') {
      const center = applyMatrix3Point(p.centerMm, matrix);
      const axis = applyMatrix3Dir(p.axisDir || [0, 1, 0], matrix);
      const coilDir = applyMatrix3Dir(p.crossDir || orthogonal(p.axisDir || [0, 1, 0]), matrix);
      const count = Math.max(3, p.coilCount || 5);
      const spacing = (p.lengthMm || 80) / Math.max(count - 1, 1);
      const barHalf = Math.max(p.coilRadiusMm || 24, 15);
      const r = Math.max(p.wireRadiusMm || 5, 1.5);
      for (let i = 0; i < count; i += 1) {
        const off = (i - (count - 1) / 2) * spacing;
        const c = add(center, scale(axis, off));
        pushCylinderIfValid(out, `${roleName}_COIL_${i + 1}`, sub(c, scale(coilDir, barHalf)), add(c, scale(coilDir, barHalf)), r, mat, `${p.role}_COIL`);
      }
      if (p.bracketStartMm && p.bracketEndMm) {
        pushCylinderIfValid(out, `${roleName}_BRACKET`, applyMatrix3Point(p.bracketStartMm, matrix), applyMatrix3Point(p.bracketEndMm, matrix), Math.max(r * 0.55, 1.5), mat, `${p.role}_BRACKET`);
      }
    } else if (p.kind === 'warning_badge') {
      const size = Math.max(p.sizeMm || 40, 10);
      out.push({
        kind: 'box',
        name: roleName,
        role: p.role,
        center: roundVec3(applyMatrix3Point(p.centerMm, matrix)),
        direction: roundVec3(applyMatrix3Dir([0, 0, 1], matrix)),
        lengths: [roundNum(size, 4), roundNum(size, 4), roundNum(size, 4)],
        material: mat
      });
    } else if (p.kind === 'axis_cue') {
      pushCylinderIfValid(out, roleName, applyMatrix3Point(p.startMm, matrix), applyMatrix3Point(p.endMm, matrix), 3, mat, p.role);
    }
  }

  return out;
}

/**
 * Compiles SupportGraphicIR or ComponentGraphicIR into a complete RVM node + ATT metadata object.
 */
export function compileGraphicIrToRvmNode(ir, options = {}) {
  const primitives = compileGraphicIrToRvmPrimitives(ir, options);
  const matrix = resolveBasisMatrix(options.basisTransform || 'identity');
  const posSource = ir.kind === 'SUPPORT' ? ir.centerMm : midpoint(ir.ep1Mm, ir.ep2Mm);
  const primaryRole = ir.kind === 'SUPPORT'
    ? ir.colorRole
    : (ir.componentClass === 'VALVE' ? 'valve' : ir.componentClass === 'FLANGE' ? 'flange' : ir.componentClass === 'ELBOW' ? 'bend' : 'pipe');
  const material = (options.materialMap || RVM_MATERIAL_BY_ROLE)[primaryRole] ?? RVM_MATERIAL_BY_ROLE.pipe;
  const reviewName = sanitizeRvmName(options.reviewName || ir.id || 'NODE');

  const attributes = ir.kind === 'SUPPORT'
    ? {
        TYPE: 'SUPPORT_RESTRAINT',
        ID: reviewName,
        NODE: ir.nodeId || '',
        FAMILY: ir.family,
        GAP_MM: String(ir.gap?.gapMm ?? 0),
        GAP_RECORD_SCOPED: String(ir.gap?.recordScoped !== false).toUpperCase(),
        GAP_CARRY_FORWARD: 'FALSE',
        POPUP_REQUIRED: String(Boolean(ir.popupRequired)).toUpperCase(),
        RESOLUTION_STATE: ir.resolutionState || 'RESOLVED',
        PROTOCOL_SCHEMA: ir.schema,
        RVM_ADAPTER_SCHEMA: RVM_GRAPHIC_ADAPTER_SCHEMA
      }
    : {
        TYPE: ir.componentClass,
        ID: reviewName,
        SUBTYPE: ir.subtype || '',
        END_PREP: ir.endPrep || '',
        DETAIL_TIER: ir.detailTier || 'engineering_3d',
        LENGTH_MM: String(ir.lengthMm ?? 0),
        OD_MM: String(ir.odMm ?? 0),
        SPAN_CONTINUITY_OK: String(Boolean(ir.spanContinuity?.ok)).toUpperCase(),
        DIMENSION_BASIS: ir.dimensionsAudit?.odMm?.source || 'PROPORTIONAL_FALLBACK',
        OPERATOR_DIR_SOURCE: ir.operatorDirSource || '',
        PROTOCOL_SCHEMA: ir.schema,
        RVM_ADAPTER_SCHEMA: RVM_GRAPHIC_ADAPTER_SCHEMA
      };

  return {
    name: reviewName,
    reviewName,
    material,
    position: roundVec3(applyMatrix3Point(posSource, matrix)),
    attributes,
    primitives,
    children: []
  };
}

function pushCylinderIfValid(out, name, a, b, radius, material, role) {
  const delta = sub(b, a);
  const length = vecLength(delta);
  if (!(length > 1e-4)) return;
  out.push({
    kind: 'cylinder',
    name,
    role,
    center: roundVec3(midpoint(a, b)),
    direction: roundVec3(normalize(delta)),
    radius: roundNum(Math.max(radius, 0.5), 4),
    length: roundNum(length, 4),
    material
  });
}

function sanitizeRvmName(value) {
  return String(value || 'ITEM').replace(/[^A-Za-z0-9_.-]+/g, '_').replace(/^_+|_+$/g, '') || 'ITEM';
}
