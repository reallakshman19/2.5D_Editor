import {CommandTypes} from '../../editor/command-types.js';
import {captureRouteCommand, prepareRouteCommand} from '../../editor/scoped-route-command.js';
import {checkDraftPipePortPair, terminalRefAt} from './branch-port-connection.js';
import {componentRecords, connectionRecords, routeRecords} from './network-record-index.js';
import {physicalPortKey, resolvePhysicalPort} from './physical-port.js';

const createTypes = [CommandTypes.ROUTE_START, CommandTypes.ROUTE_POLYLINE_CREATE];
const pipeEditTypes = [...createTypes, CommandTypes.ROUTE_SEGMENT_ADD];
const portSummary = ({ref, point, dn, fitting, line, kind}) => ({ref, point, dn, fitting, line, kind});
const relationEnd = port => ({routeId: port.ref.routeId, nodeId: port.node.id});

export function capturePipeSnapConnection(state, command) {
  const {model} = state;
  const {id, routeId, ends, commands, toleranceMm} = command;
  if (!id || !routeId || !Array.isArray(ends) || ends.length < 1 || ends.length > 2 ||
      ends.some(end => !['start', 'end'].includes(end.at) || !end.ref || end.ref.routeId === routeId ||
        end.source && (commands?.length || end.source.routeId !== routeId)) ||
      new Set(ends.map(end => end.at)).size !== ends.length || new Set(ends.map(end => physicalPortKey(end.ref))).size !== ends.length) {
    throw Error('Choose distinct pipe ends and target faces on other lines');
  }
  if (!Number.isFinite(toleranceMm) || toleranceMm < 0 || toleranceMm > 25) throw Error('Connection tolerance must be 0–25 mm');
  if (!Array.isArray(commands) || commands.some(c => c.payload?.routeId !== routeId || !pipeEditTypes.includes(c.type))) {
    throw Error('Only a pipe drawing edit can be included in this connection');
  }
  const targets = ends.map(({at, ref, source}) => {
    const port = resolvePhysicalPort(model, ref);
    if (!port || !['outlet', 'terminal'].includes(port.kind)) throw Error('Selected outlet or pipe terminal no longer exists');
    if (port.warning) throw Error(port.warning);
    if (!(port.dn > 0)) throw Error('Resolve the target nominal size before connecting');
    return {at, source, port: {...port, node: {id: port.node.id}}};
  });
  const original = routeRecords(model.routes).get(routeId) || null;
  if (commands.length && createTypes.includes(commands[0].type) && !commands[0].payload.spec?.size && !model.projectDefaults?.size) {
    const [first, ...rest] = commands;
    const payload = {...first.payload, spec: {...first.payload.spec, size: String(targets[0].port.dn)}};
    return capture(state, routeId, targets, original, [{...first, payload}, ...rest]);
  }
  return capture(state, routeId, targets, original, commands);
}

function capture(state, routeId, targets, original, commands) {
  if (!commands.length && !original) throw Error('Draw a pipe before connecting it');
  return {
    targets,
    routeEdit: commands.length ? captureRouteCommand(state, commands) : null,
    original,
    localConnections: connectionRecords(state.model.connections).get(routeId) || [],
    boundComponents: componentRecords(state.model.components).bound.get(routeId) || [],
  };
}

export function preparePipeSnapConnection({command, pipeSnap, connections}) {
  const {targets, routeEdit, original, localConnections, boundComponents} = pipeSnap;
  const prepared = routeEdit ? prepareRouteCommand(routeEdit) : null;
  const route = prepared?.route ?? original;
  const model = {routes: [route], connections: localConnections, components: boundComponents};
  const warnings = new Set(prepared?.warnings || []), links = [];
  if (warnings.size) throw Error([...warnings].join('. '));
  if (prepared && !original && !(Number(route.spec?.odMm) > 0)) {
    warnings.add('New pipe outside diameter is unspecified. Clearance coverage excludes spans with missing diameters.');
  }
  const ends = targets.map(({at, port, source}) => {
    const node = at === 'start' ? route.nodes[0] : route.nodes.at(-1);
    const ref = source || node && terminalRefAt(route, node.id);
    const terminal = resolvePhysicalPort(model, ref);
    const {gap} = checkDraftPipePortPair(port, terminal, command.toleranceMm);
    if (!(terminal.dn > 0)) throw Error('Resolve the pipe nominal size before connecting');
    if (!port.endForm || !terminal.endForm) warnings.add('At least one end form is unspecified');
    if (gap > 0.001) warnings.add('The existing ' + gap.toFixed(3) + ' mm gap will be retained');
    links.push({id: command.id + '/' + at, a: relationEnd(port), b: relationEnd(terminal), gapAtLink: gap});
    return {at, target: portSummary(port), terminal: portSummary(terminal)};
  });
  const branch = {kind: 'pipe-snap', routeId: route.id, ends, links};
  if (command.expectedBranch && JSON.stringify(command.expectedBranch) !== JSON.stringify(branch)) {
    throw Error('Pipe connection preview changed. Review the current connection before applying.');
  }
  return {kind: 'network', routes: prepared ? [route] : [], components: prepared?.components || [], connections, branch, warnings: [...warnings]};
}
