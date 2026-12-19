import {
  WORLD_UP_PRESETS,
  add,
  clamp,
  cross,
  derivePipeFrame,
  dot,
  normalize,
  parseAxisToken,
  positiveNumber,
  roundNum,
  roundVec3,
  scale,
  sub,
  toVec3
} from './math.js';

export const SUPPORT_GRAPHIC_PROTOCOL_SCHEMA = 'SupportGraphicMappingProtocol.v1';

const GAP_FIELD_PRIORITY = Object.freeze([
  'SUPPORT_GAP_MM',
  'SUPPORT_GAP',
  'SUPPORTGAP',
  'GAP_MM',
  'GAPMM',
  'GAP',
  'GUIDE_GAP',
  'GUIDE_GAP_MM',
  'LINESTOP_GAP',
  'LINE_STOP_GAP',
  'LIMIT_GAP',
  'RESTRAINT_GAP'
]);

const GAP_METADATA_PATTERN = /(?:RECORD_SCOPED|CARRY_FORWARD|SOURCE_FIELD|MAPPER_SCHEMA|POLICY|AUDIT|ISSUE|WARNING|ERROR)$/i;
const AXIAL_FAMILIES = new Set(['LINE_STOP', 'LIMIT_STOP', 'ANCHOR']);

const FAMILY_COLOR_ROLE = Object.freeze({
  REST: 'rest',
  HOLDDOWN: 'holddown',
  GUIDE: 'guide',
  LINE_STOP: 'axial',
  LIMIT_STOP: 'axial',
  ANCHOR: 'axial',
  AXIS_RESTRAINT_SIGNED: 'axial',
  AXIS_RESTRAINT_BILATERAL: 'axial',
  SPRING_CAN: 'spring',
  SPRING_HANGER: 'spring',
  SINGLE_AXIS_WARNING: 'warning',
  UNKNOWN_RESTRAINT: 'warning'
});

/**
 * Extracts and normalizes a record-scoped gap in millimetres from the current support record only.
 * Negative sentinels and bare load annotations return 0; carry-forward is strictly forbidden.
 */
export function normalizeRecordGapMm(record = {}) {
  if (!record || typeof record !== 'object') {
    return emptyGapResult();
  }

  const directScalar = record.gapMm ?? record.gap;
  if (isPresent(directScalar)) {
    const parsed = parseGapScalar(directScalar, record.gapUnit || record.unit);
    return {
      gapMm: parsed > 0 ? roundNum(parsed, 4) : 0,
      gapPositive: parsed > 0,
      rawValue: directScalar,
      sourceField: record.gapMm !== undefined ? 'gapMm' : 'gap',
      recordScoped: true,
      carryForward: false
    };
  }

  const attrs = record.attrs || record.attributes || record;
  for (const key of GAP_FIELD_PRIORITY) {
    if (isPresent(attrs[key])) {
      const parsed = parseGapScalar(attrs[key], attrs.GAP_UNIT || attrs.UNIT);
      return {
        gapMm: parsed > 0 ? roundNum(parsed, 4) : 0,
        gapPositive: parsed > 0,
        rawValue: attrs[key],
        sourceField: key,
        recordScoped: true,
        carryForward: false
      };
    }
  }

  const wildcardKey = Object.keys(attrs)
    .filter((key) => isGapEngineeringKey(key) && isPresent(attrs[key]))
    .sort((a, b) => a.localeCompare(b))[0];

  if (wildcardKey) {
    const parsed = parseGapScalar(attrs[wildcardKey], attrs.GAP_UNIT || attrs.UNIT);
    return {
      gapMm: parsed > 0 ? roundNum(parsed, 4) : 0,
      gapPositive: parsed > 0,
      rawValue: attrs[wildcardKey],
      sourceField: wildcardKey,
      recordScoped: true,
      carryForward: false
    };
  }

  return emptyGapResult();
}

/**
 * Classifies raw support/restraint input into a canonical protocol family + axis resolution state.
 */
export function resolveSupportProtocolRecord(record = {}, context = {}) {
  const attrs = record.attrs || record.attributes || {};
  const rawKind = firstText(
    record.family,
    record.restraintType,
    record.supportFamily,
    attrs.SUPPORT_KIND_MAPPED,
    attrs.SUPPORT_KIND,
    attrs.RESTRAINT_KIND,
    attrs.RESTRAINT,
    attrs.TYPE_CODE,
    record.typeCode,
    record.rawType,
    record.name
  );
  const axisToken = firstText(record.axis, record.signAxis, attrs.SUPPORT_AXIS_CANVAS, attrs.SUPPORT_AXIS, attrs.AXIS, attrs.DIRECTION);
  const signToken = firstText(record.sign, attrs.SUPPORT_SIGN_MAPPED, attrs.SUPPORT_SIGN, attrs.SIGN);
  const worldUp = context.worldUp || WORLD_UP_PRESETS.Y_UP;
  const parsedAxis = parseAxisToken(axisToken || rawKind, signToken, worldUp);
  const heldDirections = record.heldDirections?.map(direction => normalize(toVec3(direction)));
  const family = record.directionIssue ? 'UNKNOWN_RESTRAINT' :
    rawKind === 'RESTRAINT' && heldDirections?.length ?
      (record.unilateral ? 'AXIS_RESTRAINT_SIGNED' : 'AXIS_RESTRAINT_BILATERAL') : classifyFamily(rawKind, parsedAxis);
  const gap = normalizeRecordGapMm(record);
  const explicitDirection = parsedAxis?.hasExplicitSign ? parsedAxis.dir : null;

  let resolutionState = 'RESOLVED';
  let popupRequired = false;
  let bidirectional = family === 'LINE_STOP' || family === 'LIMIT_STOP' ? !explicitDirection : true;

  if (family === 'SINGLE_AXIS_WARNING') {
    resolutionState = 'UNRESOLVED_SIGN';
    popupRequired = true;
    bidirectional = false;
  } else if (family === 'UNKNOWN_RESTRAINT') {
    resolutionState = record.directionIssue || 'UNKNOWN';
    popupRequired = true;
    bidirectional = false;
  } else if (family === 'SPRING_CAN' && record.springResolved !== true && attrs.SPRING_RATE === undefined) {
    resolutionState = 'WARNING_INCOMPLETE';
    popupRequired = true;
  }

  if (family === 'AXIS_RESTRAINT_SIGNED') {
    bidirectional = false;
  }

  return {
    schema: SUPPORT_GRAPHIC_PROTOCOL_SCHEMA,
    id: firstText(record.id, record.supportMarkerId, record.supportId, attrs.SUPPORT_MARKER_ID, attrs.NAME, 'SUPPORT'),
    nodeId: String(record.node ?? record.nodeNumber ?? attrs.NODE ?? '').trim(),
    tag: firstText(record.supportTag, record.tag, attrs.SUPPORT_TAG, attrs.SUPPORT_NO),
    rawKind,
    family,
    colorRole: FAMILY_COLOR_ROLE[family] || 'warning',
    axisToken: parsedAxis ? `${parsedAxis.sign}${parsedAxis.axis}` : '',
    axisLineDir: parsedAxis ? parsedAxis.dir : null,
    explicitSignedDir: explicitDirection,
    heldDirections,
    hasHost: context.hasHost !== false,
    explicitSignApplied: Boolean(explicitDirection),
    bidirectional,
    popupRequired,
    resolutionState,
    gap
  };
}

/**
 * Compiles a support record + pipe host context into basis-independent SupportGraphicIR.
 * Strictly separates engineering contact from the post-contact OD*(2/3) axial lane resolver.
 */
export function compileSupportGraphicIR(record = {}, context = {}) {
  const semantic = resolveSupportProtocolRecord(record, context);
  const worldUp = context.worldUp || WORLD_UP_PRESETS.Y_UP;
  const pointMm = toVec3(context.point ?? context.center ?? record.point ?? record.positionMm, [0, 0, 0]);
  const frame = derivePipeFrame(context.tangent ?? record.tangent ?? [1, 0, 0], worldUp);
  const odMm = positiveNumber(context.odMm ?? context.od ?? context.pipeOdMm ?? record.odMm ?? record.od, 100);
  const supportScale = clamp(positiveNumber(context.supportScale ?? record.supportScale, 1), 0.1, 10);
  const contactRadiusMm = odMm * 0.5;
  const symbolLengthMm = Math.max(odMm * 1.2, 80) * supportScale;
  const arrowRadiusMm = Math.max(odMm * 0.08, 8) * supportScale;
  const stemRadiusMm = arrowRadiusMm * 0.38;
  const headRadiusMm = arrowRadiusMm * 1.45;
  const headLengthMm = symbolLengthMm * 0.32;
  const radialGapMm = semantic.gap.gapMm;

  const rawTenXGapMm = radialGapMm > 0 ? roundNum(radialGapMm * 10, 4) : 0;
  const clampGap = context.clampVisualGap !== false;
  const visualGapSeparationMm = radialGapMm > 0
    ? (clampGap ? roundNum(clamp(rawTenXGapMm, odMm * 0.25, odMm * 2.0), 4) : rawTenXGapMm)
    : 0;

  const metrics = {
    pointMm,
    odMm,
    contactRadiusMm,
    symbolLengthMm,
    arrowRadiusMm,
    stemRadiusMm,
    headRadiusMm,
    headLengthMm,
    radialGapMm,
    visualGapSeparationMm,
    supportScale,
    slotIndex: Math.max(0, Math.trunc(Number(context.slotIndex ?? record.slotIndex ?? 0)) || 0),
    occupiedDirs: Array.isArray(context.occupiedDirs) ? context.occupiedDirs.map((d) => normalize(toVec3(d))) : []
  };

  const primitives = buildSupportIrPrimitives(semantic, frame, metrics);
  const axialArrows = primitives.filter((p) => p.kind === 'arrow' && p.isAxialParallel);

  return {
    schema: SUPPORT_GRAPHIC_PROTOCOL_SCHEMA,
    kind: 'SUPPORT',
    id: semantic.id,
    nodeId: semantic.nodeId,
    tag: semantic.tag,
    family: semantic.family,
    colorRole: semantic.colorRole,
    popupRequired: semantic.popupRequired,
    resolutionState: semantic.resolutionState,
    frame: {
      worldUp: roundVec3(frame.worldUp),
      pipeTangent: roundVec3(frame.tangent),
      isVertical: frame.isVertical,
      lateralH: roundVec3(frame.lateralH),
      lateralV: roundVec3(frame.lateralV),
      horizontalAxes: frame.horizontalAxes.map((ax) => roundVec3(ax))
    },
    gap: {
      ...semantic.gap,
      rawTenXGapMm,
      visualGapSeparationMm
    },
    visualResolver: {
      axialNoOdHalfRadialContact: AXIAL_FAMILIES.has(semantic.family) || axialArrows.length > 0,
      odTwoThirdsAppliedCount: axialArrows.length,
      odTwoThirdsFactor: 2 / 3
    },
    centerMm: roundVec3(pointMm),
    odMm: roundNum(odMm, 4),
    primitives
  };
}

function buildSupportIrPrimitives(semantic, frame, metrics) {
  const { family, colorRole } = semantic;
  const { pointMm, contactRadiusMm, radialGapMm } = metrics;
  const rawPrimitives = [];

  if (family === 'REST') {
    const tip = add(pointMm, scale(frame.worldUp, -(contactRadiusMm + radialGapMm)));
    rawPrimitives.push(makeArrow(tip, frame.worldUp, 'REST_PLUS_UP', colorRole, metrics));
  } else if (family === 'HOLDDOWN') {
    const bottomTip = add(pointMm, scale(frame.worldUp, -(contactRadiusMm + radialGapMm)));
    const topTip = add(pointMm, scale(frame.worldUp, contactRadiusMm + radialGapMm));
    rawPrimitives.push(
      makeArrow(bottomTip, frame.worldUp, 'HOLDDOWN_UP', colorRole, metrics),
      makeArrow(topTip, scale(frame.worldUp, -1), 'HOLDDOWN_DOWN', colorRole, metrics)
    );
  } else if (family === 'GUIDE') {
    const lateralDirs = semantic.heldDirections ?? (frame.isVertical ? frame.horizontalAxes : [frame.lateralH]);
    lateralDirs.forEach((dir, idx) => {
      const plusTip = add(pointMm, scale(dir, contactRadiusMm + radialGapMm));
      const minusTip = add(pointMm, scale(dir, -(contactRadiusMm + radialGapMm)));
      rawPrimitives.push(
        makeArrow(plusTip, scale(dir, -1), `GUIDE_${idx + 1}_POS`, colorRole, metrics),
        makeArrow(minusTip, dir, `GUIDE_${idx + 1}_NEG`, colorRole, metrics)
      );
    });
  } else if (family === 'LINE_STOP' || family === 'LIMIT_STOP') {
    rawPrimitives.push(...buildAxialArrows(semantic, frame, metrics));
  } else if (family === 'ANCHOR') {
    rawPrimitives.push(...buildAxialArrows(semantic, frame, metrics, { includeDiagonalPreference: true }));
    const radialDirs = frame.isVertical ? frame.horizontalAxes : [frame.lateralH, frame.lateralV];
    radialDirs.forEach((dir, idx) => {
      const plusTip = add(pointMm, scale(dir, contactRadiusMm + radialGapMm));
      const minusTip = add(pointMm, scale(dir, -(contactRadiusMm + radialGapMm)));
      rawPrimitives.push(
        makeArrow(plusTip, scale(dir, -1), `ANCHOR_RAD_${idx + 1}_POS`, colorRole, metrics, { lengthFactor: 0.85 }),
        makeArrow(minusTip, dir, `ANCHOR_RAD_${idx + 1}_NEG`, colorRole, metrics, { lengthFactor: 0.85 })
      );
    });
  } else if (semantic.heldDirections?.length && (family === 'AXIS_RESTRAINT_BILATERAL' || family === 'AXIS_RESTRAINT_SIGNED')) {
    const signs = family === 'AXIS_RESTRAINT_SIGNED' ? [1] : [1, -1];
    semantic.heldDirections.forEach((held, index) => {
      const isAxial = semantic.hasHost && Math.abs(dot(held, frame.tangent)) > 0.85;
      const radius = isAxial ? metrics.visualGapSeparationMm / 2 : contactRadiusMm + radialGapMm;
      signs.forEach(sign => {
        const dir = scale(held, sign);
        const tip = add(pointMm, scale(dir, -radius));
        rawPrimitives.push(makeArrow(tip, dir, 'HELD_AXIS_' + index + '_' + sign, colorRole, metrics));
      });
    });
  } else if (family === 'AXIS_RESTRAINT_SIGNED') {
    const stopDir = semantic.explicitSignedDir || frame.tangent;
    const isParallel = Math.abs(dot(stopDir, frame.tangent)) > 0.85;
    if (isParallel) {
      const halfSep = metrics.visualGapSeparationMm * 0.5;
      const tip = add(pointMm, scale(stopDir, halfSep));
      rawPrimitives.push(makeArrow(tip, scale(stopDir, -1), 'AXIS_SIGNED_AXIAL', colorRole, metrics));
    } else {
      const tip = add(pointMm, scale(stopDir, contactRadiusMm + radialGapMm));
      rawPrimitives.push(makeArrow(tip, scale(stopDir, -1), 'AXIS_SIGNED_RADIAL', colorRole, metrics));
    }
  } else if (family === 'SPRING_CAN' || family === 'SPRING_HANGER') {
    rawPrimitives.push(...buildSpringPrimitives(semantic, frame, metrics));
  } else if (family === 'SINGLE_AXIS_WARNING') {
    rawPrimitives.push(...buildSingleAxisWarningPrimitives(semantic, frame, metrics));
  } else {
    const badgeCenter = add(pointMm, scale(frame.worldUp, Math.max(metrics.odMm, 100) * metrics.supportScale));
    rawPrimitives.push(makeWarningBadge(badgeCenter, '!', colorRole, null, metrics.odMm * 0.55 * metrics.supportScale));
  }

  return semantic.hasHost ? applyPostContactAxialVisualResolver(rawPrimitives, frame, metrics) : rawPrimitives;
}

function buildAxialArrows(semantic, frame, metrics, options = {}) {
  const halfSep = metrics.visualGapSeparationMm * 0.5;
  const { pointMm } = metrics;
  const prefix = semantic.family;
  if (!options.includeDiagonalPreference && semantic.explicitSignedDir) {
    const stopDir = Math.abs(dot(semantic.explicitSignedDir, frame.tangent)) > 0.85
      ? (dot(semantic.explicitSignedDir, frame.tangent) >= 0 ? frame.tangent : scale(frame.tangent, -1))
      : semantic.explicitSignedDir;
    const tip = add(pointMm, scale(stopDir, halfSep));
    return [makeArrow(tip, scale(stopDir, -1), `${prefix}_EXPLICIT`, semantic.colorRole, metrics)];
  }
  const tipA = add(pointMm, scale(frame.tangent, halfSep));
  const tipB = add(pointMm, scale(frame.tangent, -halfSep));
  return [
    makeArrow(tipA, scale(frame.tangent, -1), `${prefix}_POS`, semantic.colorRole, metrics),
    makeArrow(tipB, frame.tangent, `${prefix}_NEG`, semantic.colorRole, metrics)
  ];
}

function buildSpringPrimitives(semantic, frame, metrics) {
  const { pointMm, contactRadiusMm, radialGapMm, symbolLengthMm, odMm, supportScale } = metrics;
  const isHanger = semantic.family === 'SPRING_HANGER';
  const coilCount = 5;
  const coilRadiusMm = Math.max(odMm * 0.24, 24) * supportScale;
  const wireRadiusMm = Math.max(odMm * 0.055, 5.5) * supportScale;
  const coilLen = Math.max(symbolLengthMm * 0.68, odMm * 0.72 * supportScale);
  const sideSign = isHanger ? 1 : -1;

  if (frame.isVertical) {
    const lateralOut = frame.lateralH;
    const coilCenter = add(pointMm, scale(lateralOut, contactRadiusMm + radialGapMm + Math.max(odMm * 0.48 * supportScale, 42)));
    const attachWall = add(pointMm, scale(lateralOut, contactRadiusMm));
    return [{
      kind: 'coil',
      role: `${semantic.family}_COIL_VERTICAL`,
      centerMm: roundVec3(coilCenter),
      axisDir: roundVec3(frame.worldUp),
      crossDir: roundVec3(normalize(cross(frame.worldUp, lateralOut))),
      bracketStartMm: roundVec3(attachWall),
      bracketEndMm: roundVec3(coilCenter),
      coilCount,
      coilRadiusMm: roundNum(coilRadiusMm, 4),
      lengthMm: roundNum(coilLen, 4),
      wireRadiusMm: roundNum(wireRadiusMm, 4),
      colorRole: semantic.colorRole,
      warningState: semantic.resolutionState !== 'RESOLVED'
    }];
  }

  const radialDir = scale(frame.worldUp, sideSign);
  const contactPoint = add(pointMm, scale(radialDir, contactRadiusMm + radialGapMm));
  const centerMm = add(contactPoint, scale(radialDir, symbolLengthMm * 0.55));
  return [{
    kind: 'coil',
    role: `${semantic.family}_COIL`,
    centerMm: roundVec3(centerMm),
    axisDir: roundVec3(frame.worldUp),
    crossDir: roundVec3(frame.lateralH),
    bracketStartMm: roundVec3(contactPoint),
    bracketEndMm: roundVec3(sub(centerMm, scale(radialDir, coilLen * 0.5))),
    coilCount,
    coilRadiusMm: roundNum(coilRadiusMm, 4),
    lengthMm: roundNum(coilLen, 4),
    wireRadiusMm: roundNum(wireRadiusMm, 4),
    colorRole: semantic.colorRole,
    warningState: semantic.resolutionState !== 'RESOLVED'
  }];
}

function buildSingleAxisWarningPrimitives(semantic, frame, metrics) {
  const { pointMm, odMm, supportScale, contactRadiusMm } = metrics;
  const axisDir = semantic.axisLineDir || frame.lateralH;
  const halfCue = Math.max(odMm * 1.15, 110) * supportScale;
  const badgeCenter = add(pointMm, scale(frame.worldUp, contactRadiusMm + Math.max(odMm * 0.7, 65) * supportScale));
  return [
    {
      kind: 'axis_cue',
      role: 'UNRESOLVED_SIGN_AXIS_CUE',
      startMm: roundVec3(sub(pointMm, scale(axisDir, halfCue))),
      endMm: roundVec3(add(pointMm, scale(axisDir, halfCue))),
      dir: roundVec3(axisDir),
      dashed: true,
      colorRole: 'warning'
    },
    makeWarningBadge(badgeCenter, '!', 'warning', axisDir, odMm * 0.55 * supportScale)
  ];
}

/**
 * Step 2 & 3 of contract:
 * 1. Classify final symbol orientation.
 * 2. Apply OD*(2/3) visual lane offset ONLY to final pipe-parallel arrows after engineering contact.
 */
function applyPostContactAxialVisualResolver(primitives, frame, metrics) {
  const laneDistMm = Math.max(metrics.odMm * (2 / 3), metrics.contactRadiusMm + metrics.headRadiusMm * 1.2);
  const laneDir = chooseAxialLaneDir(frame, metrics.slotIndex, metrics.occupiedDirs);
  const laneOffset = scale(laneDir, laneDistMm);

  return primitives.map((primitive) => {
    if (primitive.kind !== 'arrow') return primitive;
    const isParallel = Math.abs(dot(primitive.dir, frame.tangent)) > 0.85;
    if (!isParallel) {
      return {
        ...primitive,
        isAxialParallel: false,
        visualLaneApplied: false
      };
    }

    const shiftedTip = add(primitive.tipMm, laneOffset);
    const shiftedBase = add(primitive.baseMm, laneOffset);
    return {
      ...primitive,
      tipMm: roundVec3(shiftedTip),
      baseMm: roundVec3(shiftedBase),
      laneOffsetMm: roundVec3(laneOffset),
      laneDistMm: roundNum(laneDistMm, 4),
      isAxialParallel: true,
      visualLaneApplied: true
    };
  });
}

function chooseAxialLaneDir(frame, slotIndex, occupiedDirs) {
  const candidates = frame.isVertical
    ? [
        frame.horizontalAxes[0],
        frame.horizontalAxes[1],
        scale(frame.horizontalAxes[0], -1),
        scale(frame.horizontalAxes[1], -1),
        normalize(add(frame.horizontalAxes[0], frame.horizontalAxes[1])),
        normalize(sub(frame.horizontalAxes[0], frame.horizontalAxes[1]))
      ]
    : [
        scale(frame.lateralV, -1),
        frame.lateralH,
        scale(frame.lateralH, -1),
        frame.lateralV,
        normalize(sub(frame.lateralH, frame.lateralV)),
        normalize(sub(scale(frame.lateralH, -1), frame.lateralV)),
        normalize(add(frame.lateralH, frame.lateralV)),
        normalize(add(scale(frame.lateralH, -1), frame.lateralV))
      ];

  const available = occupiedDirs.length
    ? candidates.filter((cand) => !occupiedDirs.some((occ) => dot(cand, occ) > 0.85))
    : candidates;
  const pool = available.length ? available : candidates;
  return pool[slotIndex % pool.length];
}

function makeArrow(tipMm, dirTowardTip, role, colorRole, metrics, options = {}) {
  const dir = normalize(dirTowardTip);
  const lengthMm = metrics.symbolLengthMm * (options.lengthFactor ?? 1);
  const headLengthMm = lengthMm * 0.32;
  const baseMm = sub(tipMm, scale(dir, lengthMm));
  return {
    kind: 'arrow',
    role,
    tipMm: roundVec3(tipMm),
    baseMm: roundVec3(baseMm),
    dir: roundVec3(dir),
    lengthMm: roundNum(lengthMm, 4),
    stemRadiusMm: roundNum(metrics.stemRadiusMm, 4),
    headRadiusMm: roundNum(metrics.headRadiusMm, 4),
    headLengthMm: roundNum(headLengthMm, 4),
    pointsTowardPipe: true,
    isAxialParallel: false,
    visualLaneApplied: false,
    colorRole
  };
}

function makeWarningBadge(centerMm, label, colorRole, axisHintDir, sizeMm) {
  return {
    kind: 'warning_badge',
    role: 'WARNING_BADGE',
    glyph: 'EXCLAMATION_TRIANGLE',
    centerMm: roundVec3(centerMm),
    axisHintDir: axisHintDir ? roundVec3(axisHintDir) : null,
    sizeMm: roundNum(Math.max(sizeMm, 35), 4),
    label,
    colorRole
  };
}

function classifyFamily(rawKind, parsedAxis) {
  const raw = String(rawKind || '').trim().toUpperCase().replace(/[\s\-]+/g, '_');
  if (/(CAN.*SPRING|SPRING.*CAN|SPRINGCAN)/.test(raw)) return 'SPRING_CAN';
  if (/(SPRING.*HANGER|HANGER.*SPRING|SPRING_HANGER)/.test(raw) || raw.includes('HANGER')) return 'SPRING_HANGER';
  if (raw.includes('SPRING')) return 'SPRING_CAN';
  if (raw.includes('HOLD') && raw.includes('DOWN')) return 'HOLDDOWN';
  if (raw.includes('HOLDDOWN')) return 'HOLDDOWN';
  if (raw.includes('GUIDE')) return 'GUIDE';
  if (raw.includes('ANCHOR')) return 'ANCHOR';
  if (raw.includes('LIMIT') || /(^|_)LIM($|_)/.test(raw)) return 'LIMIT_STOP';
  if (raw.includes('LINE_STOP') || raw.includes('LINESTOP') || raw === 'STOP') return 'LINE_STOP';
  if (raw === 'REST' || raw.includes('RESTRAINT_REST')) return 'REST';
  if (raw.includes('SINGLE_AXIS') || raw === 'AXIS_RESTRAINT' || raw === 'AXIS_RESTRAINT_UNRESOLVED') {
    return parsedAxis?.hasExplicitSign ? 'AXIS_RESTRAINT_SIGNED' : 'SINGLE_AXIS_WARNING';
  }
  if (parsedAxis) {
    return parsedAxis.hasExplicitSign ? 'AXIS_RESTRAINT_SIGNED' : 'SINGLE_AXIS_WARNING';
  }
  return 'UNKNOWN_RESTRAINT';
}

function parseGapScalar(rawValue, unitHint) {
  const text = String(rawValue ?? '').trim();
  if (!text) return 0;
  // Ignore bare loads like "REST(28kN)" when inspecting free-text fields.
  if (/\d+\s*(?:kn|n|lb|lbf|kg)\b/i.test(text) && !/gap/i.test(text)) return 0;
  const numMatch = text.match(/[-+]?\d*\.?\d+/);
  if (!numMatch) return 0;
  const val = Number(numMatch[0]);
  if (!Number.isFinite(val) || val <= 0) return 0;
  const unit = String(unitHint || text).toUpperCase();
  if (/\b(IN|INCH|INCHES)\b/.test(unit) || /"$/.test(text)) return val * 25.4;
  return val;
}

function emptyGapResult() {
  return {
    gapMm: 0,
    gapPositive: false,
    rawValue: null,
    sourceField: '',
    recordScoped: true,
    carryForward: false
  };
}

function isGapEngineeringKey(key) {
  const upper = String(key || '').trim().toUpperCase().replace(/[\s\-]+/g, '_');
  if (!upper.includes('GAP')) return false;
  if (GAP_METADATA_PATTERN.test(upper)) return false;
  if (upper.startsWith('SUPPORT_GAP_') && !/(?:MM|VALUE|DISTANCE|CLEARANCE)$/.test(upper)) return false;
  return true;
}

function isPresent(value) {
  return value !== undefined && value !== null && String(value).trim() !== '';
}

function firstText(...values) {
  for (const val of values) {
    if (isPresent(val)) return String(val).trim();
  }
  return '';
}
