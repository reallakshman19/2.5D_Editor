import {
  add,
  midpoint,
  normalize,
  orthogonal,
  scale,
  sub,
  toVec3,
  vecLength
} from './math.js';

export const THREE_GRAPHIC_ADAPTER_SCHEMA = 'ThreeGraphicAdapter.v1';

export const THREE_COLOR_PALETTE = Object.freeze({
  pipe: 0xf0f4f8,
  bend: 0x67d4ef,
  fitting: 0x8fb2d8,
  flange: 0xb7b7b7,
  flange_face: 0xd9e7f3,
  gasket: 0x334155,
  valve: 0x21d4c4,
  bolt: 0xe2e8f0,
  rigid: 0x8fb2d8,
  rest: 0xf8c34a,
  holddown: 0xf05ab9,
  guide: 0x18d5c0,
  axial: 0xf2a93b,
  spring: 0xd273ff,
  warning: 0xff8c73
});

/**
 * Compiles SupportGraphicIR and/or ComponentGraphicIR objects into Three.js objects
 * using dependency-injected THREE (zero direct bare 'three' import).
 */
export function buildThreeObjectsFromGraphicIR(THREE, irOrList, options = {}) {
  if (!THREE || typeof THREE.Group !== 'function') {
    throw new Error('THREE constructor namespace is required');
  }
  const sceneScale = Number(options.sceneScale ?? 0.01) || 0.01;
  const palette = { ...THREE_COLOR_PALETTE, ...(options.palette || {}) };
  const materialCache = new Map();
  const items = Array.isArray(irOrList) ? irOrList.filter(Boolean) : irOrList ? [irOrList] : [];

  const getMat = (role) => {
    const color = palette[role] ?? palette.pipe;
    if (!materialCache.has(color)) {
      materialCache.set(color, new THREE.MeshStandardMaterial({
        color,
        roughness: 0.62,
        metalness: 0.12,
        side: THREE.DoubleSide
      }));
    }
    return materialCache.get(color);
  };

  if (!Array.isArray(irOrList) && items.length === 1) {
    return buildItemGroup(THREE, items[0], sceneScale, getMat);
  }

  const root = new THREE.Group();
  root.name = options.groupName || 'GRAPHIC_PROTOCOL_SCENE';
  root.userData = { schema: THREE_GRAPHIC_ADAPTER_SCHEMA, itemCount: items.length };
  for (const ir of items) {
    root.add(buildItemGroup(THREE, ir, sceneScale, getMat));
  }
  return root;
}

function buildItemGroup(THREE, ir, sceneScale, getMat) {
  const group = new THREE.Group();
  group.name = `${ir.kind || 'ITEM'}_${ir.id || 'UNNAMED'}`;
  group.userData = {
    schema: THREE_GRAPHIC_ADAPTER_SCHEMA,
    protocolSchema: ir.schema,
    TYPE: ir.kind === 'SUPPORT' ? 'SUPPORT_RESTRAINT' : (ir.componentClass || 'COMPONENT'),
    ID: ir.id,
    kind: ir.kind,
    id: ir.id,
    nodeId: ir.nodeId || '',
    family: ir.family || ir.componentClass,
    subtype: ir.subtype || '',
    popupRequired: Boolean(ir.popupRequired),
    resolutionState: ir.resolutionState || 'RESOLVED',
    dimensionsAudit: ir.dimensionsAudit || null,
    spanContinuity: ir.spanContinuity || null
  };

  for (const p of ir.primitives || []) {
    const obj = buildPrimitiveMesh(THREE, p, sceneScale, getMat, group.userData);
    if (obj) group.add(obj);
  }
  return group;
}

function buildPrimitiveMesh(THREE, p, s, getMat, parentMeta) {
  const mat = getMat(p.colorRole);
  const attachMeta = (obj) => {
    obj.name = p.role || p.kind;
    obj.userData = { ...parentMeta, TYPE: 'RVM_PRIMITIVE', role: p.role, irKind: p.kind, spanRole: p.spanRole || '' };
    return obj;
  };

  if (p.kind === 'cylinder') {
    return attachMeta(cylinderBetween(THREE, scale(p.startMm, s), scale(p.endMm, s), Math.max(p.radiusMm * s, 0.002), mat, 18));
  }

  if (p.kind === 'frustum') {
    const start = scale(p.startMm, s);
    const end = scale(p.endMm, s);
    const delta = sub(end, start);
    const len = Math.max(vecLength(delta), 0.001);
    const geom = new THREE.CylinderGeometry(Math.max(p.radiusEndMm * s, 0.001), Math.max(p.radiusStartMm * s, 0.001), len, 20, 1, false);
    if ((p.offsetXMm || p.offsetYMm) && geom.attributes?.position) {
      applyTopEndShear(geom.attributes.position, len / 2, (p.offsetXMm || 0) * s, (p.offsetYMm || 0) * s);
      geom.computeVertexNormals();
    }
    const mesh = new THREE.Mesh(geom, mat);
    mesh.position.set(...midpoint(start, end));
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(...normalize(delta)));
    return attachMeta(mesh);
  }

  if (p.kind === 'sphere') {
    const c = scale(p.centerMm, s);
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(Math.max(p.radiusMm * s, 0.002), 20, 14), mat);
    mesh.position.set(c[0], c[1], c[2]);
    return attachMeta(mesh);
  }

  if (p.kind === 'torus_ring') {
    const c = scale(p.centerMm, s);
    const geom = new THREE.TorusGeometry(Math.max(p.majorRadiusMm * s, 0.01), Math.max(p.tubeRadiusMm * s, 0.002), 8, 24);
    const mesh = new THREE.Mesh(geom, mat);
    mesh.position.set(c[0], c[1], c[2]);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(...normalize(p.normalDir || [0, 1, 0])));
    return attachMeta(mesh);
  }

  if (p.kind === 'arc_elbow') {
    const p1 = new THREE.Vector3(...scale(p.ep1Mm, s));
    const cp = new THREE.Vector3(...scale(p.cpMm, s));
    const p2 = new THREE.Vector3(...scale(p.ep2Mm, s));
    const curve = new THREE.QuadraticBezierCurve3(p1, cp, p2);
    const mesh = new THREE.Mesh(new THREE.TubeGeometry(curve, Math.max(10, p.segments || 16), Math.max(p.radiusMm * s, 0.003), 14, false), mat);
    return attachMeta(mesh);
  }

  if (p.kind === 'arrow') {
    const g = new THREE.Group();
    const base = scale(p.baseMm, s);
    const tip = scale(p.tipMm, s);
    const dir = normalize(p.dir);
    const headLen = (p.headLengthMm || p.lengthMm * 0.32) * s;
    const shaftEnd = sub(tip, scale(dir, headLen));
    g.add(cylinderBetween(THREE, base, shaftEnd, Math.max((p.stemRadiusMm || 4) * s, 0.002), mat, 12));
    const head = new THREE.Mesh(new THREE.ConeGeometry(Math.max((p.headRadiusMm || 12) * s, 0.004), Math.max(headLen, 0.004), 14), mat);
    const headCenter = sub(tip, scale(dir, headLen * 0.5));
    head.position.set(headCenter[0], headCenter[1], headCenter[2]);
    head.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(...dir));
    g.add(head);
    return attachMeta(g);
  }

  if (p.kind === 'coil') {
    const g = new THREE.Group();
    const center = new THREE.Vector3(...scale(p.centerMm, s));
    const axis = new THREE.Vector3(...normalize(p.axisDir || [0, 1, 0]));
    const ref = new THREE.Vector3(...normalize(orthogonal(p.axisDir || [0, 1, 0])));
    const bi = new THREE.Vector3().crossVectors(axis, ref).normalize();
    const len = (p.lengthMm || 80) * s;
    const rad = (p.coilRadiusMm || 24) * s;
    const turns = p.coilCount || 5;
    const pts = [];
    const steps = turns * 12;
    for (let i = 0; i <= steps; i += 1) {
      const t = i / steps;
      const theta = t * turns * Math.PI * 2;
      pts.push(
        center.clone()
          .addScaledVector(axis, (t - 0.5) * len)
          .addScaledVector(ref, Math.cos(theta) * rad)
          .addScaledVector(bi, Math.sin(theta) * rad)
      );
    }
    g.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), steps, Math.max((p.wireRadiusMm || 5) * s, 0.003), 8, false), mat));
    if (p.bracketStartMm && p.bracketEndMm) {
      g.add(cylinderBetween(THREE, scale(p.bracketStartMm, s), scale(p.bracketEndMm, s), Math.max((p.wireRadiusMm || 4) * s * 0.7, 0.002), mat, 10));
    }
    return attachMeta(g);
  }

  if (p.kind === 'warning_badge') {
    const size = Math.max((p.sizeMm || 45) * s, 0.05);
    const shape = new THREE.Shape();
    shape.moveTo(0, size * 0.65);
    shape.lineTo(-size * 0.55, -size * 0.45);
    shape.lineTo(size * 0.55, -size * 0.45);
    shape.closePath();
    const mesh = new THREE.Mesh(new THREE.ShapeGeometry(shape), mat);
    const c = scale(p.centerMm, s);
    mesh.position.set(c[0], c[1], c[2]);
    return attachMeta(mesh);
  }

  if (p.kind === 'axis_cue') {
    const a = new THREE.Vector3(...scale(p.startMm, s));
    const b = new THREE.Vector3(...scale(p.endMm, s));
    const geom = new THREE.BufferGeometry().setFromPoints([a, b]);
    const lineMat = new THREE.LineBasicMaterial({ color: THREE_COLOR_PALETTE[p.colorRole] ?? THREE_COLOR_PALETTE.warning });
    const line = new THREE.Line(geom, lineMat);
    return attachMeta(line);
  }

  return null;
}

function cylinderBetween(THREE, start, end, radius, mat, radialSegs) {
  const delta = sub(end, start);
  const len = Math.max(vecLength(delta), 0.001);
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, len, radialSegs, 1, false), mat);
  mesh.position.set(...midpoint(start, end));
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(...normalize(delta)));
  return mesh;
}

function applyTopEndShear(posAttr, topHalf, offX, offY) {
  for (let i = 0; i < posAttr.count; i += 1) {
    if (posAttr.getY(i) > topHalf - 1e-5) {
      posAttr.setX(i, posAttr.getX(i) + offX);
      posAttr.setZ(i, posAttr.getZ(i) + offY);
    }
  }
  posAttr.needsUpdate = true;
}

export { toVec3 };
