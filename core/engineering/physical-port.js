import {routeDependencies, routeNode, routeSegment} from './route-dependencies.js';
import {componentRecords, connectionRecords, routeRecords} from './network-record-index.js';
import {attachmentPortSize, branchPortRole, physicalAttachmentPorts} from './route-attachment-ports.js';
import {resolvePipeAttachment} from './pipe-attachments.js';
import {fittingRefs} from './legacy-fitting-ports.js';
import {nominalDn} from './nominal-size.js';

export const physicalPortKey = ({routeId, ownerId, role}) => JSON.stringify([routeId, ownerId, role]);
export const finitePortPoint = point => Boolean(point && [point.x, point.y, point.z].every(Number.isFinite));
export const portPoint = ({x, y, z}) => ({x, y, z});
const isPipe = segment => segment && (!segment.kind || segment.kind === 'PIPE');
const vector = (from, to) => {
  if (!finitePortPoint(from) || !finitePortPoint(to)) return null;
  const x = to.x - from.x, y = to.y - from.y, z = to.z - from.z;
  const length = Math.hypot(x, y, z);
  return length > 0 && Number.isFinite(length) ? {x: x / length, y: y / length, z: z / length} : null;
};
const ref = (route, ownerId, role) => ({routeId: route.id, ownerId, role});

function terminal(route, segment, role, index) {
  if (!isPipe(segment)) return null;
  const node = routeNode(route, segment[role], index);
  if (!node || index.incident.get(node.id)?.length !== 1 || index.byNode.has(node.id)) return null;
  const other = routeNode(route, segment[role === 'from' ? 'to' : 'from'], index);
  const axis = vector(node, other);
  return axis ? {node, other, axis} : null;
}

function fittingPortKind(record, role) {
  return branchPortRole(record) === role ? 'outlet' : 'fitting';
}

function normalizedEndForm(value) {
  const form = String(value ?? '').trim().toUpperCase();
  return form.replace(/[\s-]/g, '') === 'BUTTWELD' ? 'BW' : form || null;
}

// Compact spatial projection. Authority, specification and occupancy stay on
// the current model. A geometry-free link therefore sends no index update.
export function routePortPoints(route, scope = null) {
  const index = routeDependencies(route), points = [];
  const segments = scope ? scope.segments.map(id => routeSegment(route, id, index)).filter(Boolean) : route.segments;
  const attachments = scope ? scope.attachments.map(id => route.engineering?.[index.attachments.get(id)]).filter(Boolean) : route.engineering || [];
  for (const segment of segments) {
    for (const role of ['from', 'to']) {
      const end = terminal(route, segment, role, index);
      if (end) points.push({ref: ref(route, segment.id, role), kind: 'terminal', ...portPoint(end.node)});
    }
  }
  for (const record of attachments) {
    if (record.type === 'SUPPORT') continue;
    for (const {role, nodeId} of physicalAttachmentPorts(record)) {
      const node = routeNode(route, nodeId, index);
      if (finitePortPoint(node)) points.push({ref: ref(route, record.id, role), kind: fittingPortKind(record, role), ...portPoint(node)});
    }
  }
  return points;
}

export function physicalPortLinks(connections, routeId, nodeId) {
  const isEnd = end => end?.routeId === routeId && end.nodeId === nodeId;
  return (connectionRecords(connections).get(routeId) || []).filter(link => isEnd(link.a) || isEnd(link.b));
}

export function inlinePortOccupied(components, routeId, nodeId) {
  return components.some(component => fittingRefs(component).some(end => end.routeId === routeId && end.nodeId === nodeId));
}

export function resolvePhysicalPort(model, reference) {
  const route = routeRecords(model.routes).get(reference?.routeId);
  if (!route) return null;
  const {ownerId, role} = reference, index = routeDependencies(route);
  let end, kind, dn, endForm, record, segment, warning;
  if (role === 'from' || role === 'to') {
    segment = routeSegment(route, ownerId, index);
    end = terminal(route, segment, role, index);
    if (!end) return null;
    kind = 'terminal';
    dn = nominalDn(segment.properties?.size ?? route.spec?.size);
    endForm = segment.properties?.endType ?? route.spec?.endType;
  } else {
    record = route.engineering?.[index.attachments.get(ownerId)];
    if (!record || record.type === 'SUPPORT' || !physicalAttachmentPorts(record).some(port => port.role === role)) return null;
    const node = routeNode(route, record.ports[role], index);
    if (!finitePortPoint(node)) return null;
    kind = fittingPortKind(record, role);
    const geometry = resolvePipeAttachment(route, record.payload ? record : {...record,payload:{}}, {
      nodes: {get: id => routeNode(route, id, index)}, segments: {get: id => routeSegment(route, id, index)},
    });
    const center = routeNode(route, record.ports.branchCenter || record.ports.center, index);
    const inNode = routeNode(route, record.ports.runIn, index), outNode = routeNode(route, record.ports.runOut, index);
    const teeCenter = finitePortPoint(inNode) && finitePortPoint(outNode) ? center || geometry.cp || geometry.origin : null;
    const other = kind === 'outlet' ? (role === 'branch' ? teeCenter : geometry.ep1) : (role === 'runIn' ? geometry.ep2 : geometry.ep1);
    const host = record.anchor && routeSegment(route, record.anchor.segmentId, index);
    const unresolved = p => p?.elevationBasis === 'UNRESOLVED';
    if (kind === 'outlet' && ([inNode, outNode, center].some(unresolved) ||
        host && [routeNode(route, host.from, index), routeNode(route, host.to, index)].some(unresolved))) {
      warning = 'Resolve the fitting elevations first';
    }
    end = {node, other, axis: vector(other, node)};
    dn = attachmentPortSize(record, role);
    endForm = (kind === 'outlet' && (record.properties?.branchEndType || record.payload?.branchEndType)) || record.properties?.endType || record.payload?.endType;
    if ((index.byNode.get(node.id) || []).some(id => id !== record.id)) warning = 'Multiple fittings claim this face';
    else if (physicalAttachmentPorts(record).some(port => port.role !== role && port.nodeId === node.id)) warning = 'The fitting assigns multiple faces to this node';
    else if (index.incident.get(node.id)?.length) warning = 'A pipe already occupies this face';
  }
  const {node, other, axis} = end;
  const inline = componentRecords(model.components).bound.get(route.id) || [];
  if (!warning && (physicalPortLinks(model.connections, route.id, node.id).length || inlinePortOccupied(inline, route.id, node.id))) {
    warning = 'This face is already connected';
  }
  if (!warning && (!axis || node.elevationBasis === 'UNRESOLVED' || other?.elevationBasis === 'UNRESOLVED')) {
    warning = 'Resolve the face direction and elevation first';
  }
  return {
    ref: ref(route, ownerId, role), kind, node, point: portPoint(node), axis, dn, warning: warning || null,
    endForm: normalizedEndForm(endForm), fitting: record?.type || null,
    line: route.spec?.pipeline || route.spec?.pipelineRef || route.id,
    spec: route.specTemplateId ? {id: route.specTemplateId, revision: route.specTemplateRevision ?? null} : null,
    catalogue: record?.payload?.catalogueRecordId ? {id: record.payload.catalogueRecordId, revision: record.payload.revision ?? null} : null,
  };
}
