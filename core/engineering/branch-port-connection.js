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

function checkPortPair(target, terminal, toleranceMm, branch) {
  if (terminal?.kind !== 'terminal') throw Error('Choose an unconnected pipe terminal for the branch');
  if (target.ref.routeId === terminal.ref.routeId) throw Error('Choose endpoints on different routes');
  if (target.warning) throw Error((branch ? 'Branch outlet unavailable. ' : 'Target pipe terminal unavailable. ') + target.warning);
  if (terminal.warning) throw Error('Pipe terminal unavailable. ' + terminal.warning);
  const a = target.point, b = terminal.point, gap = Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
  if (gap > toleranceMm + 1e-6) throw Error((branch ? 'Branch face and pipe terminal' : 'Pipe terminals') + ' are outside connection tolerance');
  if (vectorDot(target.axis, terminal.axis) * (branch ? 1 : -1) < 1 - 1e-6) {
    throw Error(branch ? 'Pipe terminal must extend along the branch outlet axis' : 'Pipe terminals must face each other on a common axis');
  }
  if (target.dn !== null && terminal.dn !== null && target.dn !== terminal.dn) {
    throw Error((branch ? 'Branch and pipe nominal sizes differ' : 'Pipe nominal sizes differ') + '; use a reducer');
  }
  if (target.endForm && terminal.endForm && target.endForm !== terminal.endForm) throw Error(branch ? 'Branch and pipe end forms differ' : 'Pipe end forms differ');
  const warnings = [];
  if (target.dn === null || terminal.dn === null) warnings.push('Branch or pipe nominal size is unresolved');
  return {gap, warnings};
}

export function checkBranchPortPair(outlet, terminal, toleranceMm) {
  if (outlet?.kind !== 'outlet') throw Error('Choose an authored fitting branch outlet');
  return checkPortPair(outlet, terminal, toleranceMm, true);
}

export function checkDraftPipePortPair(target, terminal, toleranceMm) {
  if (target?.kind === 'outlet') return checkBranchPortPair(target, terminal, toleranceMm);
  if (target?.kind !== 'terminal') throw Error('Choose an authored outlet or a free pipe terminal');
  return checkPortPair(target, terminal, toleranceMm, false);
}

// Legacy explicit links and prepared viewport links use the same fit check.
export function validateBranchConnection(routeA, a, routeB, b, connections, components, toleranceMm) {
  const first = outletRefAt(routeA, a.id), second = outletRefAt(routeB, b.id);
  if (first && second) throw Error('Connect a branch outlet to a pipe terminal');
  const pipe = first ? terminalRefAt(routeB, b.id) : terminalRefAt(routeA, a.id);
  const model = {routes: [routeA, routeB], connections, components};
  return checkBranchPortPair(resolvePhysicalPort(model, first || second), resolvePhysicalPort(model, pipe), toleranceMm).warnings;
}
