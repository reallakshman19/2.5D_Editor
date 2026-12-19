import { buildValveIr } from "./component-valve.js";
import { makeCylinder, makeFrustum, pointAtDist, resolveDim } from "./component-primitives.js";
import {
  WORLD_UP_PRESETS,
  add,
  clamp,
  cross,
  dot,
  midpoint,
  normalize,
  positiveNumber,
  resolveOperatorDirection,
  roundNum,
  roundVec3,
  scale,
  sub,
  toVec3,
  vecLength
} from './math.js';

export const COMPONENT_GRAPHIC_PROTOCOL_SCHEMA = 'ComponentGraphicMappingProtocol.v1';

const DETAIL_TIERS = new Set(['schematic_2d', 'compact_5p', 'engineering_3d']);

const VALVE_SUBTYPE_ALIASES = Object.freeze([
  ['CHECK', 'VALVE_CHECK'],
  ['NRV', 'VALVE_CHECK'],
  ['NON_RETURN', 'VALVE_CHECK'],
  ['BUTTERFLY', 'VALVE_BUTTERFLY'],
  ['WAFER', 'VALVE_BUTTERFLY'],
  ['CONTROL', 'VALVE_CONTROL'],
  ['ACTUAT', 'VALVE_CONTROL'],
  ['DIAPHRAGM', 'VALVE_CONTROL'],
  ['BALL', 'VALVE_BALL'],
  ['PLUG', 'VALVE_PLUG'],
  ['GLOBE', 'VALVE_GLOBE'],
  ['GATE', 'VALVE_GATE'],
  ['FLANGED', 'VALVE_FLANGED']
]);

/**
 * Classifies a piping component and its subtype + end preparation cleanly.
 */
export function classifyComponentProtocol(component = {}) {
  const props = component.props || {};
  const tokens = [
    component.rawType,
    component.type,
    component.componentType,
    component.subtype,
    component.valveSubtype,
    component.flangeSubtype,
    props.rawType,
    props.type,
    props.valveSubtype,
    props.flangeSubtype,
    props.meshRole,
    props.skey,
    props.SKEY
  ].filter(Boolean).map((v) => String(v).trim().toUpperCase().replace(/[^A-Z0-9]+/g, '_'));

  const joined = tokens.join(' ');
  let componentClass = 'PIPE';
  if (tokens.some((t) => t === 'BEND' || t === 'ELBOW' || t.includes('ELBOW'))) componentClass = 'ELBOW';
  else if (tokens.some((t) => t === 'TEE' || t.includes('TEE'))) componentClass = 'TEE';
  else if (tokens.some((t) => t === 'OLET' || t.includes('OLET'))) componentClass = 'OLET';
  else if (tokens.some((t) => t === 'REDUCER' || t === 'RED' || t.includes('REDUCER'))) componentClass = 'REDUCER';
  else if (joined.includes('VALVE') || tokens.some((t) => ['VBAL', 'VGAT', 'VGLB', 'VCHK', 'VBUT', 'VCON', 'NRV', 'VALV'].includes(t))) componentClass = 'VALVE';
  else if (joined.includes('FLANGE') || tokens.some((t) => ['FLAN', 'FLG', 'WNF', 'WNRF', 'FLWN', 'FLBL'].includes(t))) componentClass = 'FLANGE';
  else if (tokens.some((t) => t === 'RIGID')) componentClass = 'RIGID';

  return {
    componentClass,
    valveSubtype: componentClass === 'VALVE' ? resolveValveSubtype(joined) : '',
    flangeSubtype: componentClass === 'FLANGE' ? resolveFlangeSubtype(joined, props) : '',
    endPrep: resolveEndPrep(joined, props, componentClass),
    joinedToken: joined
  };
}

/**
 * Validates that inline primitives completely cover [0, expectedLengthMm] with no gaps or overlaps.
 */
export function validateComponentSpanContinuity(primitives, expectedLengthMm) {
  const expected = Number(expectedLengthMm) || 0;
  const tol = Math.max(expected * 1e-4, 1e-3);
  const inline = (primitives || [])
    .filter((p) => p.spanRole === 'inline' && Number.isFinite(p.spanStartMm) && Number.isFinite(p.spanEndMm))
    .map((p) => ({
      role: p.role,
      start: Math.min(p.spanStartMm, p.spanEndMm),
      end: Math.max(p.spanStartMm, p.spanEndMm)
    }))
    .sort((a, b) => a.start - b.start);

  if (!inline.length) {
    return { ok: expected <= tol, coveredLengthMm: 0, expectedLengthMm: roundNum(expected, 4), gaps: [], overlaps: [] };
  }

  const gaps = [];
  const overlaps = [];
  let cursor = 0;
  for (const item of inline) {
    if (item.start > cursor + tol) gaps.push({ fromMm: roundNum(cursor, 4), toMm: roundNum(item.start, 4), beforeRole: item.role });
    if (item.start < cursor - tol) overlaps.push({ fromMm: roundNum(item.start, 4), toMm: roundNum(cursor, 4), role: item.role });
    cursor = Math.max(cursor, item.end);
  }
  if (cursor < expected - tol) {
    gaps.push({ fromMm: roundNum(cursor, 4), toMm: roundNum(expected, 4), beforeRole: 'END' });
  }

  return {
    ok: gaps.length === 0 && overlaps.length === 0,
    coveredLengthMm: roundNum(cursor, 4),
    expectedLengthMm: roundNum(expected, 4),
    gaps,
    overlaps
  };
}

/**
 * Compiles any piping component (PIPE, ELBOW, FLANGE, VALVE, REDUCER, TEE, OLET)
 * into basis-independent ComponentGraphicIR in authoring coordinates (mm).
 */
export function compileComponentGraphicIR(component = {}, options = {}) {
  const props = component.props || {};
  const ep1 = toVec3(component.ep1 ?? component.from ?? component.startMm ?? props.ep1PointMm, [0, 0, 0]);
  const ep2 = toVec3(component.ep2 ?? component.to ?? component.endMm ?? props.ep2PointMm, [100, 0, 0]);
  const delta = sub(ep2, ep1);
  const lengthMm = vecLength(delta);
  const worldUp = options.worldUp || WORLD_UP_PRESETS.Y_UP;
  const dir = lengthMm > 1e-6 ? scale(delta, 1 / lengthMm) : [1, 0, 0];
  const detailTier = DETAIL_TIERS.has(options.detailTier) ? options.detailTier : 'engineering_3d';
  const classification = classifyComponentProtocol(component);
  const catalogue = options.catalogueDimensions || component.catalogueDimensions || {};

  const odDim = resolveDim(
    positiveNumber(component.odMm ?? props.odMm),
    positiveNumber(catalogue.odMm),
    positiveNumber(component.boreMm ?? props.nominalBoreMm ?? props.bore, 100)
  );
  const odMm = odDim.value;
  const pipeRadiusMm = odMm / 2;
  const operatorInfo = resolveOperatorDirection(dir, worldUp, props.operatorDir ?? component.operatorDir);
  const uAxis = operatorInfo.dir;
  const vAxis = normalize(cross(dir, uAxis));

  const ctx = {
    component,
    props,
    catalogue,
    classification,
    detailTier,
    ep1,
    ep2,
    dir,
    lengthMm,
    odDim,
    odMm,
    pipeRadiusMm,
    worldUp: operatorInfo.frame.worldUp,
    isVertical: operatorInfo.frame.isVertical,
    uAxis,
    vAxis,
    operatorDirSource: operatorInfo.source,
    dimensionsAudit: { odMm: odDim }
  };

  let built;
  switch (classification.componentClass) {
    case 'FLANGE':
      built = buildFlangeIr(ctx);
      break;
    case 'VALVE':
      built = buildValveIr(ctx);
      break;
    case 'REDUCER':
      built = buildReducerIr(ctx);
      break;
    case 'TEE':
      built = buildTeeIr(ctx);
      break;
    case 'OLET':
      built = buildOletIr(ctx);
      break;
    case 'ELBOW':
      built = buildElbowIr(ctx);
      break;
    default:
      built = buildPipeIr(ctx);
      break;
  }

  const requiresInlineSpan = ['PIPE', 'FLANGE', 'VALVE', 'REDUCER', 'TEE', 'RIGID'].includes(classification.componentClass);
  const spanContinuity = requiresInlineSpan
    ? validateComponentSpanContinuity(built.primitives, lengthMm)
    : { ok: true, coveredLengthMm: roundNum(lengthMm, 4), expectedLengthMm: roundNum(lengthMm, 4), gaps: [], overlaps: [] };

  return {
    schema: COMPONENT_GRAPHIC_PROTOCOL_SCHEMA,
    kind: 'COMPONENT',
    id: String(component.id || props.id || `${classification.componentClass}_1`),
    componentClass: classification.componentClass,
    subtype: classification.valveSubtype || classification.flangeSubtype || classification.componentClass,
    endPrep: classification.endPrep,
    detailTier,
    ep1Mm: roundVec3(ep1),
    ep2Mm: roundVec3(ep2),
    dir: roundVec3(dir),
    operatorDir: roundVec3(uAxis),
    operatorDirSource: operatorInfo.source,
    lengthMm: roundNum(lengthMm, 4),
    odMm: roundNum(odMm, 4),
    dimensionsAudit: ctx.dimensionsAudit,
    spanContinuity,
    schematicHints: built.schematicHints || {},
    primitives: built.primitives
  };
}

function buildPipeIr(ctx) {
  const start = Array.isArray(ctx.props.trimmedStartMm) ? toVec3(ctx.props.trimmedStartMm) : ctx.ep1;
  const end = Array.isArray(ctx.props.trimmedEndMm) ? toVec3(ctx.props.trimmedEndMm) : ctx.ep2;
  const colorRole = ctx.classification.componentClass === 'RIGID' ? 'rigid' : 'pipe';
  return {
    schematicHints: { symbolKind: ctx.classification.componentClass },
    primitives: [
      makeCylinder('PIPE_BODY', start, end, ctx.pipeRadiusMm, colorRole, { spanStartMm: 0, spanEndMm: ctx.lengthMm, spanRole: 'inline' })
    ]
  };
}

function buildFlangeIr(ctx) {
  const { ep1, dir, lengthMm, pipeRadiusMm, odMm, props, catalogue, detailTier, classification } = ctx;
  const subtype = classification.flangeSubtype;
  const matingRaw = String(props.flangeMatingFace || '').trim().toUpperCase();
  const matingFace = subtype === 'FLANGE_PAIR' ? 'CENTER' : (matingRaw === 'EP1' || matingRaw === 'FROM' ? 'EP1' : matingRaw === 'EP2' || matingRaw === 'TO' ? 'EP2' : 'EP2');

  const flangeOdDim = resolveDim(positiveNumber(props.flangeOdMm), positiveNumber(catalogue.flangeOdMm), odMm * 1.66);
  const plateTDim = resolveDim(
    positiveNumber(props.flangeThicknessMm),
    positiveNumber(catalogue.flangeThicknessMm),
    subtype === 'FLANGE_BLIND' ? clamp(lengthMm * 0.72, 12, Math.max(lengthMm * 0.85, 16)) : clamp(lengthMm * 0.28, 8, Math.max(lengthMm * 0.62, 10))
  );
  ctx.dimensionsAudit.flangeOdMm = flangeOdDim;
  ctx.dimensionsAudit.flangeThicknessMm = plateTDim;

  const plateRadiusMm = flangeOdDim.value / 2;
  const hubBaseR = positiveNumber(props.flangeHubBaseOdMm, Math.max(pipeRadiusMm * 1.38, 1)) / 2;
  const hubEndR = positiveNumber(props.flangeHubEndOdMm, pipeRadiusMm * 2) / 2;
  const primitives = [];

  if (subtype === 'FLANGE_BLIND') {
    const plateEndDist = clamp(plateTDim.value, Math.min(lengthMm, 8), lengthMm);
    primitives.push(makeCylinder('FLANGE_BLIND_CAP', ep1, pointAtDist(ep1, dir, lengthMm), plateRadiusMm, 'flange', { spanStartMm: 0, spanEndMm: lengthMm, spanRole: 'inline' }));
    if (detailTier === 'engineering_3d') {
      maybeAddBolts(primitives, ctx, pointAtDist(ep1, dir, plateEndDist * 0.5), plateRadiusMm, hubBaseR);
    }
    return {
      schematicHints: { symbolKind: 'FLANGE', flangeSubtype: subtype, matingFace, flangeRadiusMm: roundNum(plateRadiusMm, 3) },
      primitives
    };
  }

  if (subtype === 'FLANGE_PAIR') {
    const gasketT = clamp(lengthMm * 0.06, 2, Math.min(8, lengthMm * 0.15));
    const half = lengthMm / 2;
    const plateT = Math.min(plateTDim.value, (lengthMm - gasketT) * 0.45);
    const leftPlateStart = half - gasketT / 2 - plateT;
    const leftPlateEnd = half - gasketT / 2;
    const rightPlateStart = half + gasketT / 2;
    const rightPlateEnd = half + gasketT / 2 + plateT;

    if (leftPlateStart > 1e-4) {
      primitives.push(makeFrustum('WELD_NECK_A', ep1, pointAtDist(ep1, dir, leftPlateStart), hubEndR, hubBaseR, 'flange', { spanStartMm: 0, spanEndMm: leftPlateStart, spanRole: 'inline' }));
    }
    primitives.push(
      makeCylinder('FLANGE_DISC_A', pointAtDist(ep1, dir, leftPlateStart), pointAtDist(ep1, dir, leftPlateEnd), plateRadiusMm, 'flange', { spanStartMm: leftPlateStart, spanEndMm: leftPlateEnd, spanRole: 'inline' }),
      makeCylinder('GASKET_CENTER', pointAtDist(ep1, dir, leftPlateEnd), pointAtDist(ep1, dir, rightPlateStart), pipeRadiusMm * 1.12, 'gasket', { spanStartMm: leftPlateEnd, spanEndMm: rightPlateStart, spanRole: 'inline' }),
      makeCylinder('FLANGE_DISC_B', pointAtDist(ep1, dir, rightPlateStart), pointAtDist(ep1, dir, rightPlateEnd), plateRadiusMm, 'flange', { spanStartMm: rightPlateStart, spanEndMm: rightPlateEnd, spanRole: 'inline' })
    );
    if (rightPlateEnd < lengthMm - 1e-4) {
      primitives.push(makeFrustum('WELD_NECK_B', pointAtDist(ep1, dir, rightPlateEnd), ctx.ep2, hubBaseR, hubEndR, 'flange', { spanStartMm: rightPlateEnd, spanEndMm: lengthMm, spanRole: 'inline' }));
    }
    if (detailTier === 'engineering_3d') {
      maybeAddBolts(primitives, ctx, pointAtDist(ep1, dir, (leftPlateStart + leftPlateEnd) / 2), plateRadiusMm, hubBaseR);
      maybeAddBolts(primitives, ctx, pointAtDist(ep1, dir, (rightPlateStart + rightPlateEnd) / 2), plateRadiusMm, hubBaseR);
    }
    return {
      schematicHints: { symbolKind: 'FLANGE', flangeSubtype: subtype, matingFace: 'CENTER', flangeRadiusMm: roundNum(plateRadiusMm, 3) },
      primitives
    };
  }

  // Single oriented flange (WN / Slip-On / Generic) covering full [0, lengthMm]
  const plateT = clamp(plateTDim.value, Math.min(lengthMm * 0.25, 8), Math.max(lengthMm * 0.72, 1));
  const rfT = detailTier === 'engineering_3d' && plateT > 6 ? clamp(plateT * 0.14, 1.5, 4.5) : 0;
  const rfRadius = clamp(Math.max(hubBaseR * 1.06, plateRadiusMm * 0.8), hubBaseR, plateRadiusMm * 0.96);

  if (matingFace === 'EP1') {
    if (rfT > 0) primitives.push(makeCylinder('RAISED_FACE', ep1, pointAtDist(ep1, dir, rfT), rfRadius, 'flange_face', { spanStartMm: 0, spanEndMm: rfT, spanRole: 'inline' }));
    primitives.push(makeCylinder('FLANGE_FACE', pointAtDist(ep1, dir, rfT), pointAtDist(ep1, dir, plateT), plateRadiusMm, 'flange', { spanStartMm: rfT, spanEndMm: plateT, spanRole: 'inline' }));
    if (lengthMm - plateT > 1e-4) {
      primitives.push(makeFrustum('WELD_NECK_HUB', pointAtDist(ep1, dir, plateT), ctx.ep2, hubBaseR, hubEndR, 'flange', { spanStartMm: plateT, spanEndMm: lengthMm, spanRole: 'inline' }));
    }
    if (detailTier === 'engineering_3d') maybeAddBolts(primitives, ctx, pointAtDist(ep1, dir, (rfT + plateT) / 2), plateRadiusMm, hubBaseR);
  } else {
    const hubEndDist = Math.max(lengthMm - plateT, 0);
    const rfStartDist = lengthMm - rfT;
    if (hubEndDist > 1e-4) {
      primitives.push(makeFrustum('WELD_NECK_HUB', ep1, pointAtDist(ep1, dir, hubEndDist), hubEndR, hubBaseR, 'flange', { spanStartMm: 0, spanEndMm: hubEndDist, spanRole: 'inline' }));
    }
    primitives.push(makeCylinder('FLANGE_FACE', pointAtDist(ep1, dir, hubEndDist), pointAtDist(ep1, dir, rfStartDist), plateRadiusMm, 'flange', { spanStartMm: hubEndDist, spanEndMm: rfStartDist, spanRole: 'inline' }));
    if (rfT > 0) primitives.push(makeCylinder('RAISED_FACE', pointAtDist(ep1, dir, rfStartDist), ctx.ep2, rfRadius, 'flange_face', { spanStartMm: rfStartDist, spanEndMm: lengthMm, spanRole: 'inline' }));
    if (detailTier === 'engineering_3d') maybeAddBolts(primitives, ctx, pointAtDist(ep1, dir, (hubEndDist + rfStartDist) / 2), plateRadiusMm, hubBaseR);
  }

  return {
    schematicHints: { symbolKind: 'FLANGE', flangeSubtype: subtype, matingFace, flangeRadiusMm: roundNum(plateRadiusMm, 3) },
    primitives
  };
}

function buildReducerIr(ctx) {
  const { ep1, ep2, lengthMm, pipeRadiusMm, props, uAxis, vAxis } = ctx;
  const smallOd = positiveNumber(props.smallOdMm);
  const startBore = positiveNumber(props.startBore ?? props.fromBore);
  const endBore = positiveNumber(props.endBore ?? props.toBore);
  let rStart = pipeRadiusMm;
  let rEnd = pipeRadiusMm;
  if (smallOd) {
    const smallR = smallOd / 2;
    const expander = startBore && endBore && startBore < endBore;
    rStart = expander ? smallR : pipeRadiusMm;
    rEnd = expander ? pipeRadiusMm : smallR;
  } else if (startBore && endBore && Math.abs(startBore - endBore) > 1e-3) {
    const ratio = endBore / startBore;
    rStart = pipeRadiusMm;
    rEnd = pipeRadiusMm * ratio;
  }
  const eccX = Number(props.offsetXMm ?? 0) || 0;
  const eccY = Number(props.offsetYMm ?? 0) || 0;
  const isEccentric = Boolean(props.isEccentric) || Math.abs(eccX) > 1e-3 || Math.abs(eccY) > 1e-3 || /ECC/i.test(ctx.classification.joinedToken);
  const computedOffset = isEccentric && eccX === 0 && eccY === 0 ? -(rStart - rEnd) : eccY;
  const eccentricVec = add(scale(vAxis, eccX), scale(uAxis, computedOffset));

  return {
    schematicHints: {
      symbolKind: 'REDUCER',
      isEccentric,
      radiusStartMm: roundNum(rStart, 4),
      radiusEndMm: roundNum(rEnd, 4),
      eccentricOffsetVec: roundVec3(eccentricVec)
    },
    primitives: [
      makeFrustum('REDUCER_CONICAL_BODY', ep1, ep2, rStart, rEnd, 'fitting', {
        offsetXMm: roundNum(eccX, 4),
        offsetYMm: roundNum(computedOffset, 4),
        spanStartMm: 0,
        spanEndMm: lengthMm,
        spanRole: 'inline'
      })
    ]
  };
}

function buildTeeIr(ctx) {
  const { ep1, ep2, pipeRadiusMm, odMm, props, lengthMm } = ctx;
  const branchOd = positiveNumber(props.branchOdMm ?? props.branchBoreMm, odMm);
  const brRadius = branchOd / 2;
  const cp = props.cpPointMm ? toVec3(props.cpPointMm) : midpoint(ep1, ep2);
  const bp = props.branchPointMm ? toVec3(props.branchPointMm) : null;
  const primitives = [
    makeCylinder('TEE_RUN_BODY', ep1, ep2, pipeRadiusMm, 'fitting', { spanStartMm: 0, spanEndMm: lengthMm, spanRole: 'inline' }),
    { kind: 'sphere', role: 'TEE_CROTCH', spanRole: 'body', centerMm: roundVec3(cp), radiusMm: roundNum(Math.max(odMm, branchOd) * 0.56, 4), colorRole: 'fitting' }
  ];

  if (bp && vecLength(sub(bp, cp)) > 1e-3) {
    const brDir = normalize(sub(bp, cp));
    const brLen = vecLength(sub(bp, cp));
    if (brLen > 24) {
      const saddleLen = brLen * 0.72;
      const saddleEnd = add(cp, scale(brDir, saddleLen));
      const saddleR = Math.max(brRadius * 1.24, Math.min(pipeRadiusMm * 1.04, brRadius * 1.38));
      primitives.push(makeFrustum('TEE_BRANCH_SADDLE', cp, saddleEnd, saddleR, brRadius, 'fitting', { spanRole: 'branch' }));
      primitives.push(makeCylinder('TEE_BRANCH_OUTLET', saddleEnd, bp, brRadius, 'fitting', { spanRole: 'branch' }));
    } else {
      primitives.push(makeCylinder('TEE_BRANCH_OUTLET', cp, bp, brRadius, 'fitting', { spanRole: 'branch' }));
    }
  }

  return {
    schematicHints: { symbolKind: 'TEE', cpMm: roundVec3(cp), bpMm: bp ? roundVec3(bp) : null, branchRadiusMm: roundNum(brRadius, 4) },
    primitives
  };
}

function buildOletIr(ctx) {
  const { ep1, ep2, pipeRadiusMm, props } = ctx;
  const outOd = positiveNumber(props.branchOdMm ?? props.smallOdMm, pipeRadiusMm * 1.44);
  const topR = outOd / 2;
  const bottomR = Math.max(pipeRadiusMm * 1.12, topR * 1.35);
  return {
    schematicHints: { symbolKind: 'OLET', bottomRadiusMm: roundNum(bottomR, 4), topRadiusMm: roundNum(topR, 4) },
    primitives: [
      makeFrustum('OLET_SADDLE', ep1, ep2, bottomR, topR, 'fitting', { spanRole: 'branch' })
    ]
  };
}

function buildElbowIr(ctx) {
  const { ep1, ep2, pipeRadiusMm, odMm, props, catalogue } = ctx;
  const cp = props.cpPointMm ? toVec3(props.cpPointMm) : midpoint(ep1, ep2);
  const bendDim = resolveDim(positiveNumber(props.bendRadiusMm ?? props.bendRadius), positiveNumber(catalogue.bendRadiusMm), odMm * 1.5);
  ctx.dimensionsAudit.bendRadiusMm = bendDim;

  return {
    schematicHints: { symbolKind: 'ELBOW', cpMm: roundVec3(cp), bendRadiusMm: roundNum(bendDim.value, 4) },
    primitives: [{
      kind: 'arc_elbow',
      role: 'ELBOW_ARC',
      spanRole: 'body',
      ep1Mm: roundVec3(ep1),
      cpMm: roundVec3(cp),
      ep2Mm: roundVec3(ep2),
      radiusMm: roundNum(pipeRadiusMm, 4),
      bendRadiusMm: roundNum(bendDim.value, 4),
      segments: ctx.detailTier === 'compact_5p' ? 8 : 16,
      colorRole: 'bend'
    }]
  };
}

function maybeAddBolts(primitives, ctx, ringCenter, plateRadiusMm, hubBaseR) {
  const count = Math.min(Math.max(Math.round(Number(ctx.props.flangeBoltCount || 0)), 0), 24);
  if (count < 4) return;
  const bcdRadius = positiveNumber(ctx.props.flangeBoltCircleMm)
    ? ctx.props.flangeBoltCircleMm / 2
    : (hubBaseR + plateRadiusMm) * 0.54;
  if (!(bcdRadius > hubBaseR && bcdRadius < plateRadiusMm)) return;
  const boltDia = clamp(positiveNumber(ctx.props.flangeBoltHoleMm, 14), 10, plateRadiusMm * 0.22);
  for (let i = 0; i < count; i += 1) {
    const theta = (Math.PI * 2 * i) / count;
    const offset = add(scale(ctx.uAxis, bcdRadius * Math.cos(theta)), scale(ctx.vAxis, bcdRadius * Math.sin(theta)));
    primitives.push({
      kind: 'sphere',
      role: `FLANGE_BOLT_${String(i + 1).padStart(2, '0')}`,
      spanRole: 'detail',
      centerMm: roundVec3(add(ringCenter, offset)),
      radiusMm: roundNum(boltDia / 2, 4),
      colorRole: 'bolt'
    });
  }
}

function resolveValveSubtype(joinedToken) {
  for (const [needle, mapped] of VALVE_SUBTYPE_ALIASES) {
    if (joinedToken.includes(needle)) return mapped;
  }
  return 'VALVE_GENERIC';
}

function resolveFlangeSubtype(joinedToken, props) {
  const explicit = String(props.flangeVisualKind || '').toUpperCase();
  if (joinedToken.includes('BLIND') || joinedToken.includes('FLBL')) return 'FLANGE_BLIND';
  if (joinedToken.includes('PAIR') && explicit !== 'SINGLE_ORIENTED_FLANGE') return 'FLANGE_PAIR';
  if (joinedToken.includes('SLIP') || joinedToken.includes('FLSO')) return 'FLANGE_SLIP_ON';
  if (joinedToken.includes('WELD') || joinedToken.includes('WN')) return 'FLANGE_WELD_NECK';
  return 'FLANGE_GENERIC';
}

function resolveEndPrep(joinedToken, props, componentClass) {
  const explicit = String(props.endPrep || props.endConnection || '').trim().toUpperCase();
  if (explicit) return explicit;
  if (componentClass !== 'VALVE') return '';
  if (joinedToken.includes('WAFER') || joinedToken.includes('BUTTERFLY')) return 'WAFER';
  if (joinedToken.includes('BUTT') || joinedToken.includes('BW')) return 'BUTTWELD';
  if (joinedToken.includes('THREAD') || joinedToken.includes('SCRD')) return 'THREADED';
  if (joinedToken.includes('SOCKET') || joinedToken.includes('SW')) return 'SOCKET';
  return 'FLANGED';
}
