import {STEEL_MEMBER} from './steel-member.js';
import {routeDependencies, routeSegment} from './route-dependencies.js';
import {attachmentPortSize, physicalAttachmentPorts} from './route-attachment-ports.js';
import {authoredPipeSpecificationValues} from './connected-pipe-specification.js';
import {explicitOutsideDiameter} from './physical-dimensions.js';
import {collectOutletContacts} from './pipe-outlet-contact.js';
import {nominalDn} from './nominal-size.js';
import {findings, nodeKey, nodePair} from './diagnostic-findings.js';

export const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const axes = ['x', 'y', 'z'];
const finite = point => point && axes.every(key => Number.isFinite(point[key]));
const isPipe = segment => !segment.kind || segment.kind === 'PIPE';

function radiusOf(route, segment) {
  const values = authoredPipeSpecificationValues(route.spec, segment.properties);
  const od = explicitOutsideDiameter(values);
  const insulation = Number(values.insulationThickness ?? values.custom.insulationThickness ?? 0);
  return Number.isFinite(od) && od > 0 && Number.isFinite(insulation) && insulation >= 0 ? od / 2 + insulation : null;
}

function root(node) {
  let p = node;
  while (p.root !== p) p = p.root;
  while (node !== p) {
    const next = node.root;
    node.root = p;
    node = next;
  }
  return p;
}
function union(a, b) {
  const x = root(a), y = root(b);
  if (x !== y) x.root = y;
}

export function diagnosticRouteFragment(route, includePipes, maxRows) {
  if ((route.segments || []).some(segment => segment.kind === STEEL_MEMBER)) return null;
  const nodes = new Map(), index = routeDependencies(route);
  const pipes = [], links = new Set(), outlets = new Map(), report = findings(maxRows);
  let pipeCount = 0, missingOD = 0, excludedPipes = 0;
  for (const point of route.nodes || []) {
    if (!finite(point)) {
      report.note('INVALID_NODE', route.id, point.id, 'Nonfinite coordinate');
      continue;
    }
    const node = {point, key: nodeKey(route.id, point.id), routeId: route.id, degree: 0, nonphysical: false};
    node.root = node;
    nodes.set(point.id, node);
  }
  for (const segment of route.segments || []) {
    const a = nodes.get(segment.from), b = nodes.get(segment.to);
    if (!a || !b) {
      report.note('MISSING_ENDPOINT', route.id, segment.id, 'Pipe endpoint reference missing');
      if (isPipe(segment)) excludedPipes++;
      continue;
    }
    union(a, b);
    a.degree++;
    b.degree++;
    if (distance(a.point, b.point) < 1e-7) {
      report.note('ZERO_LENGTH', route.id, segment.id, 'Zero length segment');
      if (isPipe(segment)) excludedPipes++;
      continue;
    }
    if (!isPipe(segment)) continue;
    pipeCount++;
    const radius = radiusOf(route, segment);
    if (radius === null) missingOD++;
    if (includePipes) {
      const rad = radius ?? 0;
      const bounds = axes.map(k => [Math.min(a.point[k], b.point[k]) - rad, Math.max(a.point[k], b.point[k]) + rad]);
      pipes.push({routeId: route.id, id: segment.id, a: a.point, b: b.point, ka: a.key, kb: b.key, radius, bounds});
    }
  }
  for (const record of route.engineering || []) {
    if (!record.ports) {
      const {anchor} = record;
      if (!anchor || !index.segments.has(anchor.segmentId) || !Number.isFinite(anchor.fraction) || anchor.fraction < 0 || anchor.fraction > 1) {
        report.note('UNRESOLVED_ATTACHMENT', route.id, record.id, record.warning || 'Pipe station unavailable');
      } else if (record.warning) report.note('ATTACHMENT_WARNING', route.id, record.id, record.warning);
      continue;
    }
    const ports = new Set();
    for (const {role, nodeId} of physicalAttachmentPorts(record)) {
      const node = nodes.get(nodeId);
      if (!node) {
        report.note('MISSING_FITTING_PORT', route.id, record.id, 'Missing ' + role + ' reference');
        continue;
      }
      ports.add(node);
      const size = record.type === 'SUPPORT' ? null : attachmentPortSize(record, role);
      if (size === null) continue;
      for (const id of index.incident.get(nodeId) || []) {
        const segment = routeSegment(route, id, index);
        if (!isPipe(segment)) continue;
        const mate = nominalDn(segment.properties?.size ?? route.spec?.size);
        if (mate !== null && mate !== size) {
          report.note('FITTING_PORT_SIZE_MISMATCH', route.id, record.id, role + ' DN ' + size + ' meets DN ' + mate + ' pipe ' + id);
        }
      }
    }
    for (const role of ['center', 'branchCenter']) {
      const node = nodes.get(record.ports[role]);
      if (node) node.nonphysical = true;
    }
    const distinct = [...ports], first = distinct[0];
    const host = record.type === 'OLET' && record.anchor && routeSegment(route, record.anchor.segmentId, index);
    const hostNode = host && nodes.get(host.from), anchoredOutlet = hostNode && distinct.length === 1;
    const anchorEnd = record.type === 'SUPPORT' && !record.ports.runOut && /ANCHOR/i.test(String(record.payload?.supportType ?? record.payload?.subtype ?? ''));
    if (distinct.length > 1 || distinct.length === 1 && (anchoredOutlet || anchorEnd || record.closure && record.geometryStatus === 'CLOSED_END')) {
      for (const port of distinct) {
        union(first, port);
        port.degree++;
      }
    }
    for (let i = 0; i < distinct.length; i++) {
      for (let j = i + 1; j < distinct.length; j++) links.add(nodePair(distinct[i].key, distinct[j].key));
    }
    if (anchoredOutlet) {
      union(hostNode, first);
      links.add(nodePair(hostNode.key, first.key));
      if (includePipes) collectOutletContacts(outlets, route, record, host, index);
    }
  }
  const activeRoots = new Set(), ends = [], isolated = [];
  for (const node of nodes.values()) {
    node.root = root(node);
    if (node.degree) {
      activeRoots.add(node.root);
      if (node.degree === 1) ends.push(node);
    } else if (!node.nonphysical) isolated.push(node);
  }
  return {routeId: route.id, nodes, activeRoots, ends, isolated, pipes, links, outlets, report, pipeCount, missingOD, excludedPipes};
}
