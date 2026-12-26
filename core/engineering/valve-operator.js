import {derivePipeFrame, resolveOperatorDirection, WORLD_UP_PRESETS} from '../../vendor/graphic-mapping/math.js';
import {finitePoint} from './equipment-joint-projection.js';
import {createCommand, CommandTypes} from '../../editor/command-types.js';

const valveTypes = new Set(['VALVE', 'CHECK-VALVE', 'CONTROL-VALVE', 'SAFETY-VALVE']);
const worldUp = WORLD_UP_PRESETS.Z_UP;
const cross = ([ax, ay, az], [bx, by, bz]) => [ay*bz-az*by, az*bx-ax*bz, ax*by-ay*bx];
const dot = (a, b) => a.reduce((value, n, i) => value + n*b[i], 0);
const wrap = degrees => ((degrees % 360) + 360) % 360;

function frameOf(geometry) {
  const {ep1, ep2} = geometry;
  if (!finitePoint(ep1) || !finitePoint(ep2)) return null;
  const tangent = [ep2.x-ep1.x, ep2.y-ep1.y, ep2.z-ep1.z];
  if (Math.hypot(...tangent) < 1e-6) return null;
  const axis = derivePipeFrame(tangent, worldUp).tangent;
  const radial = resolveOperatorDirection(axis, worldUp).dir;
  return {axis, radial, side:cross(axis, radial)};
}

function specifiedDirection(geometry, {axis, radial}) {
  const explicit = geometry.fittingRadialReference ?? geometry.operatorDir;
  const resolved = resolveOperatorDirection(axis, worldUp, explicit);
  return resolved.source === 'EXPLICIT_COLLINEAR' ? radial : resolved.dir;
}

export function valveOperatorDirection(geometry) {
  const frame = frameOf(geometry);
  if (!frame) return null;
  const rotation = geometry.valveOperatorClockDeg;
  if (!Number.isFinite(rotation)) {
    const [x, y, z] = specifiedDirection(geometry, frame);
    return {x, y, z};
  }
  const angle = wrap(rotation) * Math.PI / 180, cosine = Math.cos(angle), sine = Math.sin(angle);
  const [x, y, z] = frame.radial.map((n,i) => n*cosine+frame.side[i]*sine);
  return {x, y, z};
}

export function valveOperatorClock(geometry) {
  if (Number.isFinite(geometry.valveOperatorClockDeg)) return wrap(geometry.valveOperatorClockDeg);
  const frame = frameOf(geometry);
  if (!frame) return 0;
  const dir = specifiedDirection(geometry, frame);
  return wrap(Math.atan2(dot(dir, frame.side), dot(dir, frame.radial)) * 180 / Math.PI);
}

export function canSetValveOperator(component) {
  return valveTypes.has(component?.type) && Boolean(component.attributes?.ENGINEERING_ATTACHMENT_ID
    && component.attributes.ROUTE_ID && frameOf(component.geometry || {}));
}

export function valveOperatorCommand(component, angle) {
  if (!canSetValveOperator(component)) throw Error('Select a hosted valve with two physical ends');
  if (angle !== null && !Number.isFinite(angle)) throw Error('Enter a finite operator angle');
  const {ROUTE_ID:routeId, ENGINEERING_ATTACHMENT_ID:id} = component.attributes;
  return createCommand(CommandTypes.SET_ENGINEERING_PROPERTY,
    {routeId, id, key:'valveOperatorClockDeg', value:angle === null ? null : wrap(angle)}, {source:'valve-operator'});
}
