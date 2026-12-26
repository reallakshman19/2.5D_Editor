import {createEmptyRoute, createRouteNode, createRouteSegment} from '../../editor/route-contract.js';
import {classifySegmentOrientation} from '../../editor/route-metrics.js';
import {PCD_REVISION} from '../../data/catalogue/source-pin.js';
import {checkBranchPortPair} from './branch-port-connection.js';
import {finitePortPoint, resolvePhysicalPort} from './physical-port.js';
import {newRouteSpec} from './project-defaults.js';

function newBranch(command, outlet, defaults) {
  const {id, lengthMm, lineNumber} = command.newPipe;
  if (!id || !Number.isFinite(lengthMm) || lengthMm <= 1e-6) throw Error('Enter a positive branch length in mm');
  if (outlet.dn === null || outlet.dn <= 0) throw Error('Resolve the outlet nominal size before drawing a branch');
  const {point, axis} = outlet;
  const end = {x: point.x + axis.x * lengthMm, y: point.y + axis.y * lengthMm, z: point.z + axis.z * lengthMm};
  if (!finitePortPoint(end) || Math.hypot(end.x - point.x, end.y - point.y, end.z - point.z) <= 1e-6) {
    throw Error('The branch length is outside the available model precision');
  }
  const spec = newRouteSpec(defaults, {size: String(outlet.dn), ...(lineNumber ? {pipeline: lineNumber} : {})});
  const route = createEmptyRoute(id, spec);
  const a = createRouteNode(id + ':start', point.x, point.y, point.z), b = createRouteNode(id + ':end', end.x, end.y, end.z);
  route.nodes.push(a, b);
  route.segments.push(createRouteSegment(id + ':pipe', a.id, b.id, 'PIPE', classifySegmentOrientation(a, b)));
  return route;
}

const toRelationEnd = port => ({routeId: port.ref.routeId, nodeId: port.node.id});
const summary = ({ref, node, point, axis, dn, line, endForm, spec, catalogue}) =>
  ({ref, nodeId: node.id, point, axis, dn, line, endForm, spec, catalogue});
const bounds = points => ({
  min: Object.fromEntries(['x', 'y', 'z'].map(key => [key, Math.min(...points.map(p => p[key]))])),
  max: Object.fromEntries(['x', 'y', 'z'].map(key => [key, Math.max(...points.map(p => p[key]))])),
});

export function captureBranchPorts(model, command) {
  function face(ref) {
    const port = resolvePhysicalPort(model, ref);
    if (!port) return null;
    return {...port, node: {id: port.node.id}};
  }
  return {outlet:face(command.outlet), terminal:face(command.terminal)};
}

export function prepareBranchConnection({command, branchPorts, connections, projectDefaults}) {
  const {outlet} = branchPorts;
  if (outlet?.kind !== 'outlet') throw Error('Choose an authored fitting branch outlet');
  if (outlet.warning) throw Error('Branch outlet unavailable. ' + outlet.warning);
  const limit = command.toleranceMm;
  if (!Number.isFinite(limit) || limit < 0 || limit > 25) throw Error('Connection tolerance must be 0–25 mm');
  const route = command.newPipe ? newBranch(command, outlet, projectDefaults) : null;
  const pipeRef = route ? {routeId: route.id, ownerId: route.segments[0].id, role: 'from'} : command.terminal;
  const terminal = route ? resolvePhysicalPort({routes:[route]}, pipeRef) : branchPorts.terminal;
  const {gap, warnings} = checkBranchPortPair(outlet, terminal, limit);
  if (!(outlet.dn > 0 && terminal.dn > 0)) throw Error('Resolve both nominal sizes before connecting the branch');
  if (gap > 0.001) warnings.push('The existing ' + gap.toFixed(3) + ' mm gap will be retained');
  if (!outlet.endForm || !terminal.endForm) warnings.push('At least one end form is unspecified');
  if (route && !route.spec.odMm) warnings.push('Outside diameter is unspecified on the new pipe');
  const connection = {id: command.id, a: toRelationEnd(outlet), b: toRelationEnd(terminal), gapAtLink: gap};
  const previous = bounds([outlet.point, terminal.point]);
  const branch = {
    outlet: summary(outlet), terminal: summary(terminal), toleranceMm: limit, connection,
    catalogueRevision: PCD_REVISION, lengthMm: route ? command.newPipe.lengthMm : null,
    newEnd: route ? {x: route.nodes[1].x, y: route.nodes[1].y, z: route.nodes[1].z} : null,
    routeId: route?.id || null, spec: route?.spec || null,
    bounds: {before: route ? bounds([outlet.point]) : previous, after: route ? bounds(route.nodes) : previous},
    invalidates: route ? ['ports', 'connectivity', 'geometry', 'quantities'] : ['port-occupancy', 'connectivity'],
  };
  if (command.expectedBranch && JSON.stringify(command.expectedBranch) !== JSON.stringify(branch)) {
    throw Error('Branch preview changed; review the current connection before applying');
  }
  return {kind: 'network', routes: route ? [route] : [], components: [], connections, branch, warnings};
}
