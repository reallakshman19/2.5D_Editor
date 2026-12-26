import {findings, nodePair} from './diagnostic-findings.js';
import {diagnosticRouteFragment, distance} from './diagnostic-route-fragment.js';

const junctionTypes = new Set(['OLET', 'TEE', 'EQUAL-TEE', 'REDUCING-TEE']);
const openDetail = 'Open end — may be intentional';
const isolatedDetail = 'No connected segment or fitting';
const nodeCode = (degree, nonphysical) => {
  if (degree === 1) return 'OPEN_END';
  if (degree === 0 && !nonphysical) return 'ISOLATED_NODE';
  return null;
};

// The immutable fragments own local connectivity. Each report builds a small
// overlay across their connected components, so removing a bridge can split
// the result without rebuilding the unchanged pipe and fitting graphs.
export class DiagnosticTopology {
  constructor() { this.cache = new WeakMap(); }

  async prepare(routes, connections, inline, {maxRows, includePipes = true, yieldControl = async () => {}}) {
    const fragments = new Map();
    let rebuiltRoutes = 0, reusedRoutes = 0;
    for (const route of routes) {
      let cached = this.cache.get(route);
      if (!cached || cached.includePipes !== includePipes || cached.maxRows !== maxRows) {
        cached = {includePipes, maxRows, value: diagnosticRouteFragment(route, includePipes, maxRows)};
        this.cache.set(route, cached);
        rebuiltRoutes++;
      } else reusedRoutes++;
      if (cached.value) fragments.set(route.id, cached.value);
      if ((rebuiltRoutes + reusedRoutes) % 16 === 0) await yieldControl();
    }
    return {...joinFragments(fragments, connections, inline, maxRows), fragments, rebuiltRoutes, reusedRoutes};
  }
}

function joinFragments(fragments, connections, inline, maxRows) {
  const report = findings(maxRows), touched = new Map(), groups = new Map();
  const direct = new Map(), externalLinks = new Set(), junctions = new Map();
  let networkCount = 0, pipeCount = 0, missingOD = 0, excludedPipes = 0;
  const nodeAt = ref => fragments.get(ref?.routeId)?.nodes.get(ref.nodeId);
  for (const fragment of fragments.values()) {
    networkCount += fragment.activeRoots.size;
    pipeCount += fragment.pipeCount;
    missingOD += fragment.missingOD;
    excludedPipes += fragment.excludedPipes;
    report.add(fragment.report);
  }

  function group(node) {
    const id = node.root;
    if (!groups.has(id)) {
      const entry = {active: fragments.get(id.routeId).activeRoots.has(id), rank: 0};
      entry.parent = entry;
      groups.set(id, entry);
    }
    let root = groups.get(id);
    while (root.parent !== root) root = root.parent;
    return root;
  }
  function union(a, b) {
    let x = group(a), y = group(b);
    if (x === y) return;
    if (x.rank < y.rank) [x, y] = [y, x];
    if (x.active && y.active) networkCount--;
    x.active ||= y.active;
    y.parent = x;
    if (x.rank === y.rank) x.rank++;
  }
  function edit(node) {
    if (!touched.has(node)) touched.set(node, {degree: node.degree, nonphysical: node.nonphysical});
    return touched.get(node);
  }
  function countEnd(node) {
    edit(node).degree++;
    const root = group(node);
    if (!root.active) {
      root.active = true;
      networkCount++;
    }
  }
  function directLink(a, b) {
    if (!direct.has(a)) direct.set(a, new Set());
    direct.get(a).add(b);
  }
  for (const link of connections) {
    const a = nodeAt(link.a), b = nodeAt(link.b);
    if (!a || !b) {
      report.note('BROKEN_LINK', link.a.routeId, link.id, 'Linked endpoint missing');
      continue;
    }
    union(a, b);
    countEnd(a);
    countEnd(b);
    externalLinks.add(nodePair(a.key, b.key));
    directLink(a.key, b.key);
    directLink(b.key, a.key);
    const gap = distance(a.point, b.point);
    if (gap > .001) report.note('CONNECTION_GAP', link.a.routeId, link.id, gap.toFixed(3) + ' mm existing gap');
  }
  for (const component of inline) {
    if (!component.metadata?.stagedPortOwnership) continue;
    const refs = component.metadata.portRefs || {};
    const physical = new Map();
    for (const ref of [refs.ep1, refs.ep2, refs.bp]) {
      if (ref) physical.set(JSON.stringify([ref.routeId, ref.nodeId]), nodeAt(ref));
    }
    const present = [...physical.values()].filter(Boolean), first = present[0];
    if (junctionTypes.has(component.type)) {
      const a = nodeAt(refs.ep1), b = nodeAt(refs.ep2);
      if (a && b && distance(a.point, b.point) <= 1e-6) {
        for (const x of direct.get(a.key) || []) {
          for (const y of direct.get(b.key) || []) {
            if (x !== y) junctions.set(nodePair(x, y), component.id);
          }
        }
      }
    }
    if (present.length !== physical.size) report.note('MISSING_FITTING_PORT', null, component.id, 'Inline source port reference missing');
    if (present.length > 1) {
      for (const port of present) {
        union(first, port);
        countEnd(port);
        if (port !== first) externalLinks.add(nodePair(first.key, port.key));
      }
    }
    for (const ref of [refs.center, refs.branchCenter]) {
      const center = nodeAt(ref);
      if (center && first) {
        edit(center).nonphysical = true;
        union(center, first);
      }
    }
  }

  // Update the local tallies with only the endpoints touched by inter-route
  // relations, while retaining a bounded list of representative findings.
  for (const fragment of fragments.values()) {
    report.count('OPEN_END', fragment.ends.length);
    report.count('ISOLATED_NODE', fragment.isolated.length);
    for (const [group, code, detail] of [[fragment.ends, 'OPEN_END', openDetail], [fragment.isolated, 'ISOLATED_NODE', isolatedDetail]]) {
      for (const node of group) {
        if (report.rows.length >= maxRows) break;
        const changed = touched.get(node);
        if (!changed || nodeCode(changed.degree, changed.nonphysical) === code) {
          report.rows.push({code, routeId: node.routeId, entityId: node.point.id, detail});
        }
      }
    }
  }
  for (const [node, change] of touched) {
    const previous = nodeCode(node.degree, node.nonphysical), next = nodeCode(change.degree, change.nonphysical);
    if (next === previous) continue;
    if (previous) {
      report.count(previous, -1);
      if (report.counts[previous] === 0) delete report.counts[previous];
    }
    if (next) report.note(next, node.routeId, node.point.id, next === 'OPEN_END' ? openDetail : isolatedDetail);
  }
  const topology = {rows: report.rows, counts: report.counts, omittedRows: report.omittedRows,
    networkCount, pipeCount, missingOD, excludedPipes, legacyInlineCount: inline.length};
  return {topology, direct, externalLinks, junctions};
}

// Enough evidence to invalidate all cached pair results when a cross-route
// contact exception could change. Local exceptions travel with their fragment.
export function externalContactBasis({direct, externalLinks, junctions}) {
  const directPairs = new Set();
  for (const [a, neighbors] of direct) for (const b of neighbors) directPairs.add(nodePair(a, b));
  return JSON.stringify([[...directPairs].sort(), [...externalLinks].sort(), [...junctions].sort()]);
}
