import {vectorDot, vectorNorm, vectorSub} from './equipment-joint-projection.js';

const lengthToleranceMm = 1e-4;
const matchesLength = (actual, nominal) => nominal > 0 && Math.abs(actual - nominal) <= lengthToleranceMm;

function elbowPlacement(payload, geometry) {
  const angleRad = Number(payload.angle) * Math.PI / 180, radius = Number(payload.radiusMm);
  const nominal = Number(payload.centerToEnd ?? payload.tangentLength
    ?? (radius>0&&angleRad>0&&angleRad<Math.PI ? radius*Math.tan(angleRad/2) : payload.length));
  const {ep1, ep2, cp} = geometry;
  if (!ep1 || !ep2 || !cp) return {basis: 'CENTRE_TO_END', installed: null, nominal, matches: false};
  const inLeg = vectorSub(ep1, cp), outLeg = vectorSub(ep2, cp);
  const lengths = [vectorNorm(inLeg), vectorNorm(outLeg)];
  const cosine = vectorDot(inLeg, outLeg) / (lengths[0] * lengths[1]);
  const angle = Math.acos(Math.max(-1, Math.min(1, -cosine))) * 180 / Math.PI;
  const expectedAngle = Number(payload.angle);
  const angleMatches = Number.isFinite(angle) && (!(expectedAngle > 0) || Math.abs(angle - expectedAngle) <= 0.01);
  return {
    basis: 'CENTRE_TO_END', installed: lengths[0], nominal, legLengthsMm: lengths,
    matches: angleMatches && lengths.every(length => matchesLength(length, nominal)),
  };
}

export function fittingPlacementDimensions(record, geometry) {
  if (!record.geometryStatus) return null;
  const payload = record.payload || {};
  let measured;
  if (record.type === 'ELBOW') measured = elbowPlacement(payload, geometry);
  else {
    const {ep1, ep2, reducerAxis} = geometry;
    const delta = ep1 && ep2 ? vectorSub(ep2, ep1) : null;
    const installed = delta && (reducerAxis
      ? Math.abs(vectorDot(delta, reducerAxis)) / vectorNorm(reducerAxis) : vectorNorm(delta));
    const nominal = Number(payload.length ?? payload.faceToFaceMm);
    measured = {basis: 'FACE_TO_FACE', installed, nominal, matches: installed !== null && matchesLength(installed, nominal)};
  }
  const status = record.type === 'OLET' && payload.outletProfile
    ? (geometry.equipmentJoint ? 'SADDLE_PROFILE_AUTHORED' : 'UNRESOLVED')
    : !geometry.warning && measured.matches ? record.geometryStatus : 'UNRESOLVED';
  return {
    ...record.placement, lengthBasis: measured.basis, installedLengthMm: measured.installed,
    nominalLengthMm: measured.nominal > 0 ? measured.nominal : null,
    ...(measured.legLengthsMm ? {installedLegLengthsMm: measured.legLengthsMm} : {}), status,
  };
}
