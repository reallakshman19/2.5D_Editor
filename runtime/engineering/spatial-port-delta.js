import {physicalPortKey, routePortPoints} from '../../core/engineering/physical-port.js';
import {localRouteChange, routeDependencies, routeSegment} from '../../core/engineering/route-dependencies.js';
import {trustedRouteAppend} from '../../core/engineering/route-append-change.js';

function changedPortOwners(before,after) {
  const local = localRouteChange(before,after);
  if (local) return local;
  const append = trustedRouteAppend(before,after);
  if (!append) return null;
  const oldIndex = routeDependencies(before), nextIndex = routeDependencies(after);
  const segments = new Set(append.segments);
  for (const id of append.segments) {
    const segment = routeSegment(after,id,nextIndex);
    for (const nodeId of [segment.from,segment.to]) {
      for (const incident of oldIndex.incident.get(nodeId) || []) segments.add(incident);
    }
  }
  return {segments:[...segments],attachments:[]};
}

export function diffSpatialPorts(before, after) {
  const upserts = [], removals = [];
  if (before?.nodes === after.nodes && before?.segments === after.segments && before?.engineering === after.engineering) {
    return {upserts, removals};
  }
  const scope = before ? changedPortOwners(before,after) : null;
  const previous = new Map((before ? routePortPoints(before,scope) : []).map(point => [physicalPortKey(point.ref), point]));
  for (const point of routePortPoints(after,scope)) {
    const id = physicalPortKey(point.ref), old = previous.get(id);
    if (!old || old.kind !== point.kind || old.x !== point.x || old.y !== point.y || old.z !== point.z) upserts.push(point);
    previous.delete(id);
  }
  for (const point of previous.values()) removals.push(point.ref);
  return {upserts, removals};
}
