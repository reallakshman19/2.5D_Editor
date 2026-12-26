import {hostOutletProjection} from './catalogue-branch-outlet.js';
import {engineeringNodeKey} from './authored-port-index.js';
import {vectorDot, vectorNorm, vectorSub} from './equipment-joint-projection.js';

const pipeKey = (routeId, id) => JSON.stringify([routeId, id]);

export function collectOutletContacts(contacts, route, outlet, segment, index) {
  const projection = hostOutletProjection(route, segment, index).find(row => row.joint.nozzleId === outlet.id);
  if (!projection) return;
  const host = pipeKey(route.id, segment.id);
  if (!contacts.has(host)) contacts.set(host, new Map());
  contacts.get(host).set(engineeringNodeKey(route.id, outlet.ports.runOut), projection);
}

// A pinned radial outlet already accounts for the host-side transition. Only
// its own first span, leaving the verified face along the outlet axis, qualifies.
export function outletContact(contacts, direct, host, branch) {
  const faces = contacts.get(pipeKey(host.routeId, host.id));
  if (!faces) return null;
  for (const [key, end, other] of [[branch.ka, branch.a, branch.b], [branch.kb, branch.b, branch.a]]) {
    for (const candidate of [key, ...(direct.get(key) || [])]) {
      const projection = faces.get(candidate);
      if (!projection || vectorNorm(vectorSub(end, projection.face)) > 1e-6) continue;
      const pipe = vectorSub(other, end), length = vectorNorm(pipe);
      if (length > 0 && vectorDot(pipe, projection.joint.normal) / length >= 1 - 1e-8) return projection.joint.nozzleId;
    }
  }
  return null;
}
