import {routeLineNumber} from '../core/engineering/line-number.js';
import {routeRecords} from '../core/engineering/network-record-index.js';
import {routeSegment} from '../core/engineering/route-dependencies.js';
import {portSnapPixels} from '../js/renderer/engineering-port-pick.js';

const mm = value => Number(value.toFixed(3));

// The worker gives projected stations. Picking a run owner is separate from
// checking whether that run can accept a particular catalogue tee.
export async function findBareSpanRuns(query, region, model) {
  const result = await query(region.point, {mode:'plan', tolerance:region.tolerance, limit:32});
  if (result?.total > result.hits.length) return {overflow:true, choices:[]};
  const routes = routeRecords(model.routes), choices = [];
  for (const hit of result?.hits || []) {
    if (region.distance(hit.point) > portSnapPixels) continue;
    if (!hit.vertical && (hit.station <= 1e-6 || hit.length-hit.station <= 1e-6)) continue;
    const route = routes.get(hit.routeId), segment = route && routeSegment(route, hit.segmentId);
    if (!segment || segment.kind && segment.kind !== 'PIPE') continue;
    const elevation = hit.vertical ? `${mm(hit.elevationMin)} to ${mm(hit.elevationMax)}` : mm(hit.point.z);
    const station = hit.vertical ? 'choose exact station' : `station ${mm(hit.station)} mm`;
    choices.push({
      key:JSON.stringify([hit.routeId, hit.segmentId]),
      label:`${routeLineNumber(route) || route.id} / ${segment.id} · EL ${elevation} mm · ${station}`,
      target:{routeId:hit.routeId, segmentId:hit.segmentId, station:hit.station, vertical:hit.vertical},
      point:hit.point,
    });
  }
  return {choices};
}
