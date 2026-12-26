import {finitePipeEnvelope, sharedNodeCorner} from './finite-pipe-envelope.js';
import {outletContact} from './pipe-outlet-contact.js';
import {findings, nodePair} from './diagnostic-findings.js';

export const PIPE_BOUNDS_TOLERANCE = 1e-7;
const axes = ['x', 'y', 'z'];
const sub = (a, b) => axes.map(k => a[k] - b[k]);
const dot = (a, b) => a.reduce((v, n, i) => v + n * b[i], 0);
const clamp = t => Math.max(0, Math.min(1, t));
export function segmentDistance(a, b, c, d) {
  const u = sub(b, a), v = sub(d, c), w = sub(a, c);
  const A = dot(u, u), B = dot(u, v), C = dot(v, v), D = dot(u, w), E = dot(v, w);
  const evalAt = (s, t) => Math.hypot(...w.map((n, i) => n + s * u[i] - t * v[i]));
  let best = Math.min(evalAt(0, C ? clamp(E / C) : 0), evalAt(1, C ? clamp((E + B) / C) : 0),
    evalAt(A ? clamp(-D / A) : 0, 0), evalAt(A ? clamp((B - D) / A) : 0, 1));
  const det = A * C - B * B;
  if (det > 1e-12 * A * C) {
    const s = (B * E - C * D) / det, t = (A * E - B * D) / det;
    if (s >= 0 && s <= 1 && t >= 0 && t <= 1) best = Math.min(best, evalAt(s, t));
  }
  return best;
}

export function pipeBoundsOverlap(a, b) {
  const slack = PIPE_BOUNDS_TOLERANCE;
  return a[0][0] <= b[0][1] + slack && b[0][0] <= a[0][1] + slack &&
    a[1][0] <= b[1][1] + slack && b[1][0] <= a[1][1] + slack &&
    a[2][0] <= b[2][1] + slack && b[2][0] <= a[2][1] + slack;
}

export function clearanceFindings(maxRows, maxEvidenceRows = maxRows) {
  const issues = findings(maxRows);
  const envelopes = findings(maxEvidenceRows);
  return {
    issues, envelopes, capsuleCandidates: 0, comparisons: 0,
    add(other) {
      issues.add(other.issues);
      envelopes.add(other.envelopes);
      this.capsuleCandidates += other.capsuleCandidates;
      this.comparisons += other.comparisons;
    },
  };
}

const routineContact = new Set(['SEPARATED_FLAT_ENVELOPES', 'FLAT_END_FACE_CONTACT', 'RADIAL_TANGENCY',
  'SHARED_NODE_BEND_CORNER', 'AUTHORED_OUTLET_TRANSITION']);

export function assessPipePair(snapshot, result, a, b, maxEvidenceRows) {
  const dist = segmentDistance(a.a, a.b, b.a, b.b);
  const known = a.radius !== null && b.radius !== null;
  const overlap = known ? -(dist - a.radius - b.radius) : 0;
  if (known ? overlap <= 1e-6 : dist >= 1e-6) return;
  const first = snapshot.fragments.get(a.routeId), second = snapshot.fragments.get(b.routeId);
  let linked = false, junctionId = null, shared = null;
  for (const k of [a.ka, a.kb]) for (const l of [b.ka, b.kb]) {
    const key = nodePair(k, l);
    if (k === l) shared = shared === null ? k : false;
    if (k === l || snapshot.externalLinks.has(key) || first === second && first.links.has(key)) linked = true;
    if (snapshot.junctions.has(key)) junctionId = snapshot.junctions.get(key);
  }
  const peer = {otherRouteId: b.routeId, otherEntityId: b.id};
  if (!known) {
    if (!linked) result.issues.note('CENTERLINE_INTERSECTION', a.routeId, a.id, 'Against ' + b.routeId + '/' + b.id + ' · OD unavailable', peer);
    return;
  }
  result.capsuleCandidates++;
  const outletId = outletContact(first.outlets, snapshot.direct, a, b) || outletContact(second.outlets, snapshot.direct, b, a);
  const envelope = outletId ? {classification: 'AUTHORED_OUTLET_TRANSITION', outletId} : finitePipeEnvelope(a, b);
  const witness = envelope.classification === 'UNRESOLVED_NONPARALLEL_ENVELOPE' && shared && sharedNodeCorner(a, b, shared) || envelope;
  const {classification} = witness;
  const connectionIntent = outletId ? 'AUTHORED_OUTLET' : linked ? 'DIRECT_LINK' : junctionId ? 'SOURCE_JUNCTION' : 'NO_EXPLICIT_LINK';
  result.envelopes.count(classification);
  if (result.envelopes.rows.length < maxEvidenceRows) {
    result.envelopes.rows.push({routeId: a.routeId, entityId: a.id, ...peer, capsuleOverlapMm: overlap, connectionIntent, junctionId, ...witness});
  }
  if (!routineContact.has(classification)) {
    result.issues.note('PIPE_OVERLAP', a.routeId, a.id, 'Against ' + b.routeId + '/' + b.id + ' · ' + classification +
      ' · detailed material contact not established', {...peer, classification, witness});
  }
}
