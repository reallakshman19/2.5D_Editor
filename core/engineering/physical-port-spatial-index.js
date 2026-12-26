import {SpatialIndex2D} from '../spatial/spatial-index-2d.js';
import {finitePortPoint, physicalPortKey} from './physical-port.js';

// A face is stored once, regardless of the number of view pages it intersects.
// XY is only used to discover candidates. Exact matches use true XYZ distance.
export class PhysicalPortSpatialIndex {
  constructor() {
    this.tree = new SpatialIndex2D();
    this.records = new Map();
    this.routes = new Map();
  }

  remove(ref) {
    const id = physicalPortKey(ref), record = this.records.get(id);
    if (!record) return;
    this.tree.remove(id, record);
    this.records.delete(id);
    const ids = this.routes.get(ref.routeId);
    ids.delete(id);
    if (!ids.size) this.routes.delete(ref.routeId);
  }

  update(upserts, removals, routesRemoved) {
    for (const routeId of routesRemoved) {
      for (const id of this.routes.get(routeId) || []) this.remove(this.records.get(id).ref);
    }
    for (const ref of removals) this.remove(ref);
    const bulk = this.records.size === 0;
    const added = [];
    for (const point of upserts) {
      this.remove(point.ref);
      const {ref, x, y} = point, id = physicalPortKey(ref);
      const record = {...point, id, minX: x, maxX: x, minY: y, maxY: y};
      this.records.set(id, record);
      if (!this.routes.has(ref.routeId)) this.routes.set(ref.routeId, new Set());
      this.routes.get(ref.routeId).add(id);
      if (bulk) added.push(record);
      else this.tree.insert(record);
    }
    if (bulk) this.tree.load(added);
  }

  query(point, {mode = 'plan', tolerance, kind, kinds, excludeRouteId, limit = 32} = {}) {
    const xyz = mode === '3d';
    if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y) ||
        !Number.isFinite(tolerance) || tolerance < 0 || (xyz && !finitePortPoint(point))) {
      throw Error('Enter a finite port search point and tolerance');
    }
    const {x, y, z} = point;
    const candidates = this.tree.search({minX: x - tolerance, minY: y - tolerance, maxX: x + tolerance, maxY: y + tolerance});
    const hits = [];
    for (const face of candidates) {
      if ((kinds ? !kinds.includes(face.kind) : kind && face.kind !== kind) || face.ref.routeId === excludeRouteId) continue;
      const distance = Math.hypot(face.x - x, face.y - y, xyz ? face.z - z : 0);
      if (distance <= tolerance) hits.push({id: face.id, ref: face.ref, kind: face.kind, point: {x: face.x, y: face.y, z: face.z}, distance});
    }
    hits.sort((a, b) => a.distance - b.distance || a.id.localeCompare(b.id));
    return {hits: hits.slice(0, Math.max(1, Math.min(100, limit))), total: hits.length, examined: candidates.length};
  }
}
