import { add, clamp, cross, dot, midpoint, normalize, positiveNumber, roundNum, roundVec3, scale, sub, toVec3 } from "./math.js";
import { makeCylinder, makeFrustum, pointAtDist, resolveDim } from "./component-primitives.js";

export function buildValveIr(ctx) {
  const { ep1, dir, lengthMm, pipeRadiusMm, props, catalogue, detailTier, classification, uAxis } = ctx;
  const subtype = classification.valveSubtype;
  const hasFlangedEnds = classification.endPrep === 'FLANGED' && lengthMm > pipeRadiusMm * 0.6;
  const flangeOdDim = resolveDim(positiveNumber(props.flangeOdMm), positiveNumber(catalogue.flangeOdMm), pipeRadiusMm * 2 * 1.48);
  const endFlangeTDim = resolveDim(positiveNumber(props.flangeThicknessMm), positiveNumber(catalogue.flangeThicknessMm), clamp(Math.min(lengthMm * 0.1, pipeRadiusMm * 0.34), 6, 34));
  ctx.dimensionsAudit.flangeOdMm = flangeOdDim;
  ctx.dimensionsAudit.flangeThicknessMm = endFlangeTDim;

  const endFlangeR = clamp(flangeOdDim.value / 2, pipeRadiusMm * 1.2, pipeRadiusMm * 1.72);
  const endFlangeT = hasFlangedEnds && lengthMm > endFlangeTDim.value * 2.4 ? endFlangeTDim.value : 0;
  const innerStartDist = endFlangeT;
  const innerEndDist = lengthMm - endFlangeT;
  const innerLen = Math.max(innerEndDist - innerStartDist, 1e-3);

  const rawCp = props.cpPointMm ? toVec3(props.cpPointMm, null) : null;
  let cpDist = lengthMm * 0.5;
  if (rawCp) {
    const projected = dot(sub(rawCp, ep1), dir);
    if (projected > innerStartDist + 1e-3 && projected < innerEndDist - 1e-3) {
      cpDist = clamp(projected, innerStartDist + innerLen * 0.22, innerEndDist - innerLen * 0.22);
    }
  }

  const isBallOrPlug = subtype === 'VALVE_BALL' || subtype === 'VALVE_PLUG';
  const isButterfly = subtype === 'VALVE_BUTTERFLY';
  const bodySpan = isButterfly
    ? clamp(innerLen * 0.28, Math.min(innerLen * 0.45, pipeRadiusMm * 0.4), innerLen * 0.6)
    : clamp(innerLen * 0.4, Math.min(innerLen * 0.6, pipeRadiusMm * 0.9), innerLen * 0.68);
  const bodyStart = clamp(cpDist - bodySpan / 2, innerStartDist + (innerLen > 12 ? 3 : 0), innerEndDist - bodySpan);
  const bodyEnd = bodyStart + bodySpan;
  const bodyRadius = isButterfly ? pipeRadiusMm * 1.48 : clamp(pipeRadiusMm * 1.32, pipeRadiusMm * 1.15, pipeRadiusMm * 1.68);
  const primitives = [];

  if (endFlangeT > 0) {
    primitives.push(makeCylinder('END_FLANGE_1', ep1, pointAtDist(ep1, dir, innerStartDist), endFlangeR, 'flange', { spanStartMm: 0, spanEndMm: innerStartDist, spanRole: 'inline' }));
  }

  if (bodyStart > innerStartDist + 1e-4) {
    primitives.push(makeFrustum('NECK_1', pointAtDist(ep1, dir, innerStartDist), pointAtDist(ep1, dir, bodyStart), pipeRadiusMm * 1.02, bodyRadius * 0.88, 'valve', { spanStartMm: innerStartDist, spanEndMm: bodyStart, spanRole: 'inline' }));
  }

  if (isBallOrPlug) {
    const ballDia = Math.max(bodyRadius * 2, bodySpan);
    primitives.push(makeCylinder('VALVE_SEAT_SPAN', pointAtDist(ep1, dir, bodyStart), pointAtDist(ep1, dir, bodyEnd), pipeRadiusMm * 1.05, 'valve', { spanStartMm: bodyStart, spanEndMm: bodyEnd, spanRole: 'inline' }));
    primitives.push({
      kind: 'sphere',
      role: 'VALVE_BALL_BODY',
      spanRole: 'body',
      centerMm: roundVec3(pointAtDist(ep1, dir, (bodyStart + bodyEnd) / 2)),
      radiusMm: roundNum(ballDia / 2, 4),
      colorRole: 'valve'
    });
  } else {
    primitives.push(makeCylinder('VALVE_CHEST', pointAtDist(ep1, dir, bodyStart), pointAtDist(ep1, dir, bodyEnd), bodyRadius, 'valve', { spanStartMm: bodyStart, spanEndMm: bodyEnd, spanRole: 'inline' }));
  }

  if (innerEndDist > bodyEnd + 1e-4) {
    primitives.push(makeFrustum('NECK_2', pointAtDist(ep1, dir, bodyEnd), pointAtDist(ep1, dir, innerEndDist), bodyRadius * 0.88, pipeRadiusMm * 1.02, 'valve', { spanStartMm: bodyEnd, spanEndMm: innerEndDist, spanRole: 'inline' }));
  }

  if (endFlangeT > 0) {
    primitives.push(makeCylinder('END_FLANGE_2', pointAtDist(ep1, dir, innerEndDist), ctx.ep2, endFlangeR, 'flange', { spanStartMm: innerEndDist, spanEndMm: lengthMm, spanRole: 'inline' }));
  }

  const operatorCenter = pointAtDist(ep1, dir, (bodyStart + bodyEnd) / 2);
  let operatorStyle = 'handwheel';
  if (subtype === 'VALVE_CHECK') operatorStyle = 'flow-arrow';
  else if (subtype === 'VALVE_CONTROL') operatorStyle = 'actuator';
  else if ((isBallOrPlug || isButterfly) && !positiveNumber(props.valveHandwheelDiaMm)) operatorStyle = 'lever';

  if (ctx.detailTier !== 'compact_5p') {
    addValveOperatorPrimitives(primitives, ctx, operatorCenter, bodyRadius, uAxis, subtype, operatorStyle);
  }

  const flowReversed = String(props.flowDirection || '').trim().toUpperCase() === 'REVERSE';
  const flowDir = flowReversed ? scale(dir, -1) : dir;

  return {
    schematicHints: {
      symbolKind: 'VALVE',
      valveSubtype: subtype,
      endPrep: classification.endPrep,
      cpFraction: roundNum(cpDist / Math.max(lengthMm, 1e-6), 4),
      operatorStyle,
      operatorDir: roundVec3(uAxis),
      flowDir: roundVec3(flowDir)
    },
    primitives
  };
}

function addValveOperatorPrimitives(primitives, ctx, mid, bodyRadius, uAxis, subtype, operatorStyle) {
  const { dir, pipeRadiusMm, props, catalogue, lengthMm } = ctx;
  const overallDim = resolveDim(
    positiveNumber(props.valveOverallHeightMm),
    positiveNumber(catalogue.valveOverallHeightMm),
    Math.max(pipeRadiusMm * 5.2, 320)
  );
  const wheelDim = resolveDim(
    positiveNumber(props.valveHandwheelDiaMm),
    positiveNumber(catalogue.valveHandwheelDiaMm),
    Math.max(pipeRadiusMm * 2.6, 200)
  );
  ctx.dimensionsAudit.valveOverallHeightMm = overallDim;
  ctx.dimensionsAudit.valveHandwheelDiaMm = wheelDim;

  if (subtype === 'VALVE_CHECK') {
    const capPos = add(mid, scale(uAxis, bodyRadius * 1.05));
    const flowDir = String(props.flowDirection || '').trim().toUpperCase() === 'REVERSE' ? scale(dir, -1) : dir;
    const arrowLen = Math.min(lengthMm * 0.55, pipeRadiusMm * 2.2);
    const arrowCenter = add(mid, scale(uAxis, bodyRadius * 1.55));
    const tip = add(arrowCenter, scale(flowDir, arrowLen * 0.5));
    const base = sub(arrowCenter, scale(flowDir, arrowLen * 0.5));
    primitives.push(makeCylinder('CHECK_CAP', sub(capPos, scale(uAxis, pipeRadiusMm * 0.25)), add(capPos, scale(uAxis, pipeRadiusMm * 0.25)), pipeRadiusMm * 0.65, 'valve', { spanRole: 'operator' }));
    primitives.push({
      kind: 'arrow',
      role: 'CHECK_FLOW_ARROW',
      spanRole: 'operator',
      tipMm: roundVec3(tip),
      baseMm: roundVec3(base),
      dir: roundVec3(flowDir),
      lengthMm: roundNum(arrowLen, 4),
      stemRadiusMm: roundNum(Math.max(pipeRadiusMm * 0.1, 4), 4),
      headRadiusMm: roundNum(Math.max(pipeRadiusMm * 0.32, 10), 4),
      headLengthMm: roundNum(arrowLen * 0.38, 4),
      colorRole: 'warning'
    });
    return;
  }

  const topReach = clamp(overallDim.value - pipeRadiusMm * 1.2, pipeRadiusMm * 2.4, Math.max(overallDim.value, pipeRadiusMm * 5.5));
  const bonnetBase = add(mid, scale(uAxis, bodyRadius * 0.72));
  const bonnetTop = add(bonnetBase, scale(uAxis, clamp(topReach * 0.36, pipeRadiusMm * 0.7, pipeRadiusMm * 2.4)));
  const stemTop = add(mid, scale(uAxis, topReach));
  const wheelR = wheelDim.value / 2;

  primitives.push(makeCylinder('VALVE_BONNET', bonnetBase, bonnetTop, pipeRadiusMm * 0.54, 'valve', { spanRole: 'operator' }));
  primitives.push(makeCylinder('VALVE_STEM', bonnetTop, stemTop, clamp(pipeRadiusMm * 0.11, 6, 20), 'pipe', { spanRole: 'operator' }));

  if (operatorStyle === 'lever') {
    const leverLen = Math.max(pipeRadiusMm * 2.4, 180);
    primitives.push(makeCylinder('VALVE_LEVER', stemTop, add(stemTop, scale(dir, leverLen)), clamp(pipeRadiusMm * 0.1, 6, 16), 'warning', { spanRole: 'operator' }));
    return;
  }

  if (operatorStyle === 'actuator') {
    const actBase = sub(stemTop, scale(uAxis, pipeRadiusMm * 0.25));
    const actTop = add(stemTop, scale(uAxis, pipeRadiusMm * 0.85));
    primitives.push(makeCylinder('CONTROL_ACTUATOR', actBase, actTop, Math.max(pipeRadiusMm * 0.82, 45), 'warning', { spanRole: 'operator' }));
    return;
  }

  primitives.push({
    kind: 'torus_ring',
    role: 'VALVE_HANDWHEEL_RIM',
    spanRole: 'operator',
    centerMm: roundVec3(stemTop),
    normalDir: roundVec3(uAxis),
    majorRadiusMm: roundNum(wheelR, 4),
    tubeRadiusMm: roundNum(clamp(wheelR * 0.09, 7, 16), 4),
    segments: 12,
    colorRole: 'valve'
  });
}
