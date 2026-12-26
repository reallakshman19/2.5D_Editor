import {branchPortAt} from './route-attachment-ports.js';
import {routeDependencies, routeSegment} from './route-dependencies.js';
import {physicalPortLinks, resolvePhysicalPort} from './physical-port.js';
import {vectorDot} from './equipment-joint-projection.js';

export function branchPortOccupied(route, nodeId, connections, index = routeDependencies(route)) {
  return Boolean(index.incident.get(nodeId)?.length || physicalPortLinks(connections, route.id, nodeId).length);
}

export function outletRefAt(route, nodeId) {
  const outlet = branchPortAt(route, nodeId);
  return outlet ? {routeId: route.id, ownerId: outlet.record.id, role: outlet.role} : null;
}

export function terminalRefAt(route, nodeId) {
  const index = routeDependencies(route), incident = index.incident.get(nodeId) || [];
  if (incident.length !== 1) return null;
  const segment = routeSegment(route, incident[0], index);
  if (!segment || (segment.kind && segment.kind !== 'PIPE')) return null;
  return {routeId: route.id, ownerId: segment.id, role: segment.from === nodeId ? 'from' : 'to'};
}

export function checkBranchPortPair(outlet, terminal, toleranceMm) {
  if (outlet?.kind !== 'outlet') throw Error('Choose an authored fitting branch outlet');
  if (terminal?.kind !== 'terminal') throw Error('Choose an unconnected pipe terminal for the branch');
  if (outlet.ref.routeId === terminal.ref.routeId) throw Error('Choose endpoints on different routes');
  if (outlet.warning) throw Error('Branch outlet unavailable. ' + outlet.warning);
  if (terminal.warning) throw Error('Pipe terminal unavailable. ' + terminal.warning);
  const a = outlet.point, b = terminal.point, gap = Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
  if (gap > toleranceMm + 1e-6) throw Error('Branch face and pipe terminal are outside connection tolerance');
  if (vectorDot(outlet.axis, terminal.axis) < 1 - 1e-6) throw Error('Pipe terminal must extend along the branch outlet axis');
  if (outlet.dn !== null && terminal.dn !== null && outlet.dn !== terminal.dn) {
    throw Error('Branch and pipe nominal sizes differ; use a reducer');
  }
  if (outlet.endForm && terminal.endForm && outlet.endForm !== terminal.endForm) {
    throw Error('Branch and pipe end forms differ');
  }
  const warnings = [];
  if (outlet.dn === null || terminal.dn === null) warnings.push('Branch or pipe nominal size is unresolved');
  return {gap, warnings};
}

// Legacy explicit links and prepared viewport links use the same fit check.
export function validateBranchConnection(routeA, a, routeB, b, connections, components, toleranceMm) {
  const first = outletRefAt(routeA, a.id), second = outletRefAt(routeB, b.id);
  if (first && second) throw Error('Connect a branch outlet to a pipe terminal');
  const pipe = first ? terminalRefAt(routeB, b.id) : terminalRefAt(routeA, a.id);
  const model = {routes: [routeA, routeB], connections, components};
  return checkBranchPortPair(resolvePhysicalPort(model, first || second), resolvePhysicalPort(model, pipe), toleranceMm).warnings;
}
