import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  BASIS_TRANSFORMS,
  COMPONENT_GRAPHIC_PROTOCOL_SCHEMA,
  RVM_GRAPHIC_ADAPTER_SCHEMA,
  SUPPORT_GRAPHIC_PROTOCOL_SCHEMA,
  SVG_GRAPHIC_ADAPTER_SCHEMA,
  THREE_GRAPHIC_ADAPTER_SCHEMA,
  WORLD_UP_PRESETS,
  buildThreeObjectsFromGraphicIR,
  classifyComponentProtocol,
  compileComponentGraphicIR,
  compileGraphicIrToRvmNode,
  compileGraphicIrToRvmPrimitives,
  compileSupportGraphicIR,
  derivePipeFrame,
  normalizeRecordGapMm,
  renderGraphicIrToSvg,
  resolveSupportProtocolRecord,
  validateComponentSpanContinuity
} from '../vendor/graphic-mapping/index.js';

function approx(actual, expected, tol = 1e-3, msg = '') {
  assert.ok(Math.abs(actual - expected) <= tol, `${msg}: expected ${expected} ± ${tol}, got ${actual}`);
}

function approxVec(actual, expected, tol = 1e-3, msg = '') {
  assert.equal(actual.length, 3, `${msg}: expected 3-vector`);
  approx(actual[0], expected[0], tol, `${msg}[0]`);
  approx(actual[1], expected[1], tol, `${msg}[1]`);
  approx(actual[2], expected[2], tol, `${msg}[2]`);
}

// 1. Support REST & HOLDDOWN across Y-up and Z-up
{
  const restY = compileSupportGraphicIR({ family: 'REST' }, { point: [0, 0, 0], tangent: [1, 0, 0], odMm: 200, worldUp: WORLD_UP_PRESETS.Y_UP });
  assert.equal(restY.schema, SUPPORT_GRAPHIC_PROTOCOL_SCHEMA);
  assert.equal(restY.primitives.length, 1);
  approxVec(restY.primitives[0].dir, [0, 1, 0], 1e-3, 'REST Y-up dir');
  approxVec(restY.primitives[0].tipMm, [0, -100, 0], 1e-3, 'REST Y-up tip touches -Y OD/2');
  assert.equal(restY.primitives[0].visualLaneApplied, false);

  const restZ = compileSupportGraphicIR({ family: 'REST' }, { point: [0, 0, 0], tangent: [1, 0, 0], odMm: 200, worldUp: WORLD_UP_PRESETS.Z_UP });
  approxVec(restZ.primitives[0].dir, [0, 0, 1], 1e-3, 'REST Z-up dir');
  approxVec(restZ.primitives[0].tipMm, [0, 0, -100], 1e-3, 'REST Z-up tip touches -Z OD/2');

  const holdY = compileSupportGraphicIR({ family: 'HOLDDOWN' }, { point: [0, 0, 0], tangent: [1, 0, 0], odMm: 100, worldUp: 'Y_UP' });
  assert.equal(holdY.primitives.length, 2);
  approxVec(holdY.primitives[0].dir, [0, 1, 0], 1e-3, 'HOLDDOWN +Y');
  approxVec(holdY.primitives[1].dir, [0, -1, 0], 1e-3, 'HOLDDOWN -Y');
}

// 2. GUIDE rules for X, Z, vertical, Z-up, and skewed pipes
{
  const guideX = compileSupportGraphicIR({ family: 'GUIDE' }, { tangent: [1, 0, 0], worldUp: 'Y_UP' });
  assert.equal(guideX.primitives.length, 2);
  assert.ok(guideX.primitives.every((p) => Math.abs(p.dir[2]) > 0.99), 'Horizontal X pipe -> Z pair');

  const guideZ = compileSupportGraphicIR({ family: 'GUIDE' }, { tangent: [0, 0, 1], worldUp: 'Y_UP' });
  assert.equal(guideZ.primitives.length, 2);
  assert.ok(guideZ.primitives.every((p) => Math.abs(p.dir[0]) > 0.99), 'Horizontal Z pipe -> X pair');

  const guideVertY = compileSupportGraphicIR({ family: 'GUIDE' }, { tangent: [0, 1, 0], worldUp: 'Y_UP' });
  assert.equal(guideVertY.primitives.length, 4, 'Vertical Y pipe -> 4 arrows in X and Z');

  const guideVertZ = compileSupportGraphicIR({ family: 'GUIDE' }, { tangent: [0, 0, 1], worldUp: 'Z_UP' });
  assert.equal(guideVertZ.primitives.length, 4, 'Vertical Z pipe in Z-up -> 4 arrows in X and Y');
  assert.ok(guideVertZ.primitives.every((p) => Math.abs(p.dir[2]) < 1e-3), 'Vertical Z pipe arrows lie in XY');

  const skewed = compileSupportGraphicIR({ family: 'GUIDE' }, { tangent: [1, 0, 1], worldUp: 'Y_UP' });
  approx(Math.abs(skewed.primitives[0].dir[0]), Math.SQRT1_2, 1e-3, 'Skewed pipe Guide smooth lateral X');
  approx(Math.abs(skewed.primitives[0].dir[2]), Math.SQRT1_2, 1e-3, 'Skewed pipe Guide smooth lateral Z');
}

// 3. LINE STOP / LIMIT / LIM: ± pairs, explicit sign, tip contact, 10x gap, OD*2/3 post-contact
{
  const limNoGap = compileSupportGraphicIR({ family: 'LIM' }, { point: [0, 0, 0], tangent: [1, 0, 0], odMm: 200 });
  assert.equal(limNoGap.family, 'LIMIT_STOP');
  assert.equal(limNoGap.primitives.length, 2);
  // Zero gap: X coordinates of both tips match node X = 0
  approx(limNoGap.primitives[0].tipMm[0], 0, 1e-3, 'No gap tips touch axially at X=0');
  approx(limNoGap.primitives[1].tipMm[0], 0, 1e-3, 'No gap tips touch axially at X=0');
  assert.equal(limNoGap.visualResolver.axialNoOdHalfRadialContact, true);
  assert.equal(limNoGap.visualResolver.odTwoThirdsAppliedCount, 2);
  const laneDist = Math.hypot(limNoGap.primitives[0].tipMm[1], limNoGap.primitives[0].tipMm[2]);
  assert.ok(laneDist >= 200 * (2 / 3) - 1e-3, `Expected lane >= OD*2/3 (${200 * 2 / 3}), got ${laneDist}`);

  const stopGap = compileSupportGraphicIR({ family: 'LINE STOP', gapMm: 10 }, { point: [0, 0, 0], tangent: [1, 0, 0], odMm: 200 });
  assert.equal(stopGap.gap.rawTenXGapMm, 100);
  assert.equal(stopGap.gap.visualGapSeparationMm, 100);
  approx(stopGap.primitives[0].tipMm[0] - stopGap.primitives[1].tipMm[0], 100, 1e-3, '10x gap axial separation');

  const clampedTinyPipe = compileSupportGraphicIR({ family: 'LINE STOP', gapMm: 50 }, { point: [0, 0, 0], tangent: [1, 0, 0], odMm: 40 });
  assert.equal(clampedTinyPipe.gap.rawTenXGapMm, 500);
  assert.equal(clampedTinyPipe.gap.visualGapSeparationMm, 80, 'Clamped to max 2.0 * OD = 80mm on OD=40');

  const explicitStop = compileSupportGraphicIR({ family: 'LIMIT', axis: '+X' }, { point: [0, 0, 0], tangent: [1, 0, 0], odMm: 200 });
  assert.equal(explicitStop.primitives.length, 1, 'Explicit sign emits unilateral single arrow');
  approxVec(explicitStop.primitives[0].dir, [-1, 0, 0], 1e-3, 'Explicit +X stop resists +X motion pointing -X');
}

// 4. SINGLE AXIS without +/- -> warning marker & popupRequired=true (no direction assumed)
{
  const singleAxis = compileSupportGraphicIR({ family: 'SINGLE AXIS X' }, { tangent: [1, 0, 0], odMm: 150 });
  assert.equal(singleAxis.family, 'SINGLE_AXIS_WARNING');
  assert.equal(singleAxis.popupRequired, true);
  assert.equal(singleAxis.resolutionState, 'UNRESOLVED_SIGN');
  assert.equal(singleAxis.primitives.some((p) => p.kind === 'warning_badge'), true);
  assert.equal(singleAxis.primitives.some((p) => p.kind === 'axis_cue'), true);
  assert.equal(singleAxis.primitives.some((p) => p.kind === 'arrow'), false, 'Must not emit signed arrow');
}

// 5. Can Spring / Spring Can -> coil below pipe (horizontal) or outboard with bracket (vertical)
{
  const scHoriz = compileSupportGraphicIR({ family: 'Can Spring' }, { point: [0, 0, 0], tangent: [1, 0, 0], odMm: 200, worldUp: 'Y_UP' });
  assert.equal(scHoriz.family, 'SPRING_CAN');
  const coilH = scHoriz.primitives.find((p) => p.kind === 'coil');
  assert.ok(coilH && coilH.centerMm[1] < -100, 'Horizontal Can Spring placed below pipe (-Y)');

  const scVert = compileSupportGraphicIR({ family: 'Spring Can' }, { point: [0, 0, 0], tangent: [0, 0, 1], odMm: 200, worldUp: 'Z_UP' });
  const coilV = scVert.primitives.find((p) => p.kind === 'coil');
  assert.ok(coilV && Math.abs(coilV.centerMm[0]) > 100, 'Vertical Spring Can placed outboard laterally with bracket');
  assert.ok(coilV.bracketStartMm && coilV.bracketEndMm);
}

// 6. Gap is record-scoped (no carry-forward, bare loads ignored, negative sentinel = 0)
{
  const recA = normalizeRecordGapMm({ SUPPORT_GAP_MM: 12 });
  const recB = normalizeRecordGapMm({ attrs: { SUPPORT_KIND: 'REST(28kN)', GAP: -1 } });
  assert.equal(recA.gapMm, 12);
  assert.equal(recB.gapMm, 0);
  assert.equal(recB.carryForward, false);
  assert.equal(recB.recordScoped, true);
}

// 7. Valve & Flange Protocol (subtypes, continuity, CP asymmetry, gravity stem, tiers)
{
  const ballValve = compileComponentGraphicIR({
    id: 'V-BALL-01',
    rawType: 'VALVE',
    ep1: [0, 0, 0],
    ep2: [400, 0, 0],
    odMm: 168.3,
    props: { valveSubtype: 'BALL_VALVE', cpPointMm: [240, 0, 0] }
  }, { detailTier: 'engineering_3d', worldUp: 'Y_UP' });
  assert.equal(ballValve.schema, COMPONENT_GRAPHIC_PROTOCOL_SCHEMA);
  assert.equal(ballValve.subtype, 'VALVE_BALL');
  assert.equal(ballValve.spanContinuity.ok, true);
  assert.equal(ballValve.schematicHints.operatorStyle, 'lever');
  approxVec(ballValve.operatorDir, [0, 1, 0], 1e-3, 'Gravity-projected operator stem +Y');
  const ballSphere = ballValve.primitives.find((p) => p.kind === 'sphere');
  assert.ok(ballSphere && ballSphere.centerMm[0] > 200, 'Asymmetric cpPoint shifts ball body toward 240mm');

  const checkValve = compileComponentGraphicIR({
    id: 'V-CHK-01',
    rawType: 'CHECK_VALVE',
    ep1: [0, 0, 0],
    ep2: [300, 0, 0],
    odMm: 114.3,
    props: { flowDirection: 'REVERSE' }
  }, { worldUp: 'Z_UP' });
  assert.equal(checkValve.subtype, 'VALVE_CHECK');
  assert.equal(checkValve.spanContinuity.ok, true);
  const flowArrow = checkValve.primitives.find((p) => p.role === 'CHECK_FLOW_ARROW');
  assert.ok(flowArrow);
  approxVec(flowArrow.dir, [-1, 0, 0], 1e-3, 'Reversed check valve flow arrow points -X');
  approxVec(checkValve.operatorDir, [0, 0, 1], 1e-3, 'Z-up operator stem resolves +Z');

  const compactGate = compileComponentGraphicIR({
    id: 'V-GATE-COMPACT',
    rawType: 'GATE_VALVE',
    ep1: [0, 0, 0],
    ep2: [300, 0, 0],
    odMm: 114.3
  }, { detailTier: 'compact_5p' });
  assert.equal(compactGate.spanContinuity.ok, true);
  assert.equal(compactGate.primitives.length, 5, 'compact_5p flanged gate valve has strictly 5 primitives');

  const wnFlange = compileComponentGraphicIR({
    id: 'F-WN-01',
    rawType: 'WELD_NECK_FLANGE',
    ep1: [0, 0, 0],
    ep2: [120, 0, 0],
    odMm: 219.1,
    props: { flangeMatingFace: 'EP1', flangeThicknessMm: 35, flangeOdMm: 380, flangeBoltCount: 8 }
  }, { detailTier: 'engineering_3d' });
  assert.equal(wnFlange.subtype, 'FLANGE_WELD_NECK');
  assert.equal(wnFlange.spanContinuity.ok, true);
  assert.equal(wnFlange.dimensionsAudit.flangeOdMm.source, 'EXPLICIT');
  assert.equal(wnFlange.dimensionsAudit.flangeThicknessMm.source, 'EXPLICIT');
  const rf = wnFlange.primitives.find((p) => p.role === 'RAISED_FACE');
  assert.ok(rf && rf.startMm[0] === 0, 'Mating face at EP1 starts at x=0');
  assert.equal(wnFlange.primitives.filter((p) => p.role.startsWith('FLANGE_BOLT_')).length, 8);
}

// 8. Reducer / Tee / Elbow continuity & IR
{
  const eccRed = compileComponentGraphicIR({
    id: 'RED-1',
    rawType: 'ECCENTRIC_REDUCER',
    ep1: [0, 0, 0],
    ep2: [250, 0, 0],
    odMm: 219.1,
    props: { smallOdMm: 114.3, startBore: 200, endBore: 100 }
  });
  assert.equal(eccRed.spanContinuity.ok, true);
  assert.equal(eccRed.schematicHints.isEccentric, true);
  assert.ok(Math.abs(eccRed.primitives[0].offsetYMm) > 10);

  const elbow = compileComponentGraphicIR({
    id: 'ELB-1',
    rawType: 'ELBOW',
    ep1: [0, 0, 0],
    ep2: [300, 0, 300],
    odMm: 200,
    props: { cpPointMm: [300, 0, 0], bendRadiusMm: 300 }
  });
  assert.equal(elbow.dimensionsAudit.bendRadiusMm.source, 'EXPLICIT');
  assert.equal(elbow.primitives[0].kind, 'arc_elbow');

  const tee = compileComponentGraphicIR({
    id: 'TEE-1',
    rawType: 'TEE',
    ep1: [0, 0, 0],
    ep2: [300, 0, 0],
    odMm: 200,
    props: { cpPointMm: [150, 0, 0], branchPointMm: [150, 0, 150], branchOdMm: 100 }
  });
  assert.equal(tee.spanContinuity.ok, true);
  assert.ok(tee.primitives.some((p) => p.role === 'TEE_BRANCH_SADDLE'));

  const olet = compileComponentGraphicIR({
    id: 'OLT-1',
    rawType: 'OLET',
    ep1: [0, 0, 0],
    ep2: [0, 120, 0],
    odMm: 200,
    props: { branchOdMm: 50 }
  });
  assert.equal(olet.primitives[0].kind, 'frustum');

  const blindFlange = compileComponentGraphicIR({
    id: 'FLG-BLD',
    rawType: 'BLIND_FLANGE',
    ep1: [0, 0, 0],
    ep2: [50, 0, 0],
    odMm: 200
  });
  assert.equal(blindFlange.subtype, 'FLANGE_BLIND');
  assert.equal(blindFlange.spanContinuity.ok, true);

  const butterfly = compileComponentGraphicIR({
    id: 'V-BFV',
    rawType: 'BUTTERFLY_VALVE',
    ep1: [0, 0, 0],
    ep2: [120, 0, 0],
    odMm: 200
  });
  assert.equal(butterfly.subtype, 'VALVE_BUTTERFLY');
  assert.equal(butterfly.endPrep, 'WAFER');
  assert.equal(butterfly.spanContinuity.ok, true);

  const controlValve = compileComponentGraphicIR({
    id: 'V-CON',
    rawType: 'CONTROL_VALVE',
    ep1: [0, 0, 0],
    ep2: [350, 0, 0],
    odMm: 150
  });
  assert.equal(controlValve.subtype, 'VALVE_CONTROL');
  assert.equal(controlValve.schematicHints.operatorStyle, 'actuator');
  assert.ok(controlValve.primitives.some((p) => p.role === 'CONTROL_ACTUATOR'));

  const anchor = compileSupportGraphicIR({ family: 'ANCHOR' }, { point: [0, 0, 0], tangent: [1, 0, 0], odMm: 200, worldUp: 'Y_UP' });
  assert.equal(anchor.visualResolver.odTwoThirdsAppliedCount, 2, 'Anchor has 2 OD*2/3 axial arrows + radial pairs');
  assert.equal(anchor.primitives.length, 6);

  const multiSlotStop = compileSupportGraphicIR(
    { family: 'LINE_STOP' },
    { point: [0, 0, 0], tangent: [1, 0, 0], odMm: 200, worldUp: 'Y_UP', occupiedDirs: [[0, -1, 0]] }
  );
  assert.ok(Math.abs(multiSlotStop.primitives[0].tipMm[1]) < 1e-3, 'Occupied -Y slot moves axial stop to horizontal +Z lateral lane');
}

// 9. Cross-Platform SVG, Three.js, and RVM Adapters
{
  const restZ = compileSupportGraphicIR({ family: 'GUIDE' }, { point: [100, 0, 0], tangent: [1, 0, 0], odMm: 200, worldUp: 'Y_UP' });
  const lineStop = compileSupportGraphicIR({ family: 'LINE STOP', gapMm: 12 }, { point: [500, 0, 0], tangent: [1, 0, 0], odMm: 200, worldUp: 'Y_UP' });
  const vertValve = compileComponentGraphicIR({ id: 'V-VERT', rawType: 'GATE_VALVE', ep1: [900, 0, 0], ep2: [900, 350, 0], odMm: 168.3 }, { worldUp: 'Y_UP' });
  const ball = compileComponentGraphicIR({ id: 'V-BALL', rawType: 'BALL_VALVE', ep1: [200, 0, 0], ep2: [500, 0, 0], odMm: 200 }, { worldUp: 'Y_UP' });
  const flangePair = compileComponentGraphicIR({ id: 'F-PAIR', rawType: 'FLANGE_PAIR', ep1: [500, 0, 0], ep2: [580, 0, 0], odMm: 200 }, { worldUp: 'Y_UP' });
  const pipe = compileComponentGraphicIR({ id: 'P-1', rawType: 'PIPE', ep1: [0, 0, 0], ep2: [200, 0, 0], odMm: 200 });

  const sceneItems = [pipe, ball, flangePair, vertValve, restZ, lineStop];

  // 9A. SVG Iso + Plan XY foreshortening + Elev XZ 2D lane projection
  const svgIso = renderGraphicIrToSvg(sceneItems, { view: 'iso_ne' });
  assert.match(svgIso, new RegExp(SVG_GRAPHIC_ADAPTER_SCHEMA));
  assert.match(svgIso, /VALVE_BALL/);
  assert.match(svgIso, /FLANGE_BAR_A/);
  assert.match(svgIso, /LINE_STOP_POS/);

  const svgPlan = renderGraphicIrToSvg([vertValve, compileSupportGraphicIR({ family: 'REST' }, { point: [100, 0, 0], tangent: [1, 0, 0], odMm: 200, worldUp: 'Y_UP' })], { view: 'plan_xz' });
  assert.match(svgPlan, /data-foreshortened="true"/, 'Plan view converts +Y REST arrow to bullseye glyph');
  assert.match(svgPlan, /data-end-on="true"/, 'Plan view converts vertical valve to end-on concentric symbol');

  // 9B. Three.js Adapter with real THREE library
  const threeRoot = buildThreeObjectsFromGraphicIR(THREE, sceneItems, { sceneScale: 0.01 });
  assert.equal(threeRoot.userData.schema, THREE_GRAPHIC_ADAPTER_SCHEMA);
  const box = new THREE.Box3().setFromObject(threeRoot);
  assert.equal(box.isEmpty(), false);
  const threeSize = box.getSize(new THREE.Vector3());
  assert.ok(Number.isFinite(threeSize.x) && threeSize.x > 5, 'Three scene has valid scaled X span');

  // 9C. RVM Adapter + Boundary Transform
  const rvmNode = compileGraphicIrToRvmNode(ball, { basisTransform: 'canvasEngineeringToNavis' });
  assert.equal(rvmNode.attributes.RVM_ADAPTER_SCHEMA, RVM_GRAPHIC_ADAPTER_SCHEMA);
  assert.equal(rvmNode.attributes.SPAN_CONTINUITY_OK, 'TRUE');
  // Authoring center [350, 0, 0] under [-z, -x, y] -> [0, -350, 0]
  approxVec(rvmNode.position, [0, -350, 0], 1e-3, 'RVM basisTransform applied strictly at export boundary');
  const allowedRvmKinds = new Set(['cylinder', 'snout', 'box', 'sphere']);
  assert.ok(rvmNode.primitives.length > 0 && rvmNode.primitives.every((p) => allowedRvmKinds.has(p.kind)));

  const compactSupportRvm = compileGraphicIrToRvmPrimitives(lineStop, { arrowHeadStyle: 'compact-bar' });
  assert.ok(compactSupportRvm.every((p) => p.kind === 'cylinder'));
}

console.log('graphic-mapping-protocol.test.mjs: all assertions passed');
