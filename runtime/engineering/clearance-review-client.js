import {EngineeringInventoryClient} from './inventory-client.js';
import {routeRecordDelta} from '../../core/engineering/route-record-delta.js';
import {localRouteChange} from '../../core/engineering/route-dependencies.js';
import {trustedRouteAppend} from '../../core/engineering/route-append-change.js';
import {RUNTIME_SETTINGS} from '../../core/engineering/runtime-settings.js';

const empty = [];
export const clearanceBasis = model => [model.routes || empty, model.components || empty, model.connections || empty];
export const sameClearanceBasis = (a, b) => a && b && a.every((records, i) => records === b[i]);

// Keep one worker for the selected project. Each request releases its
// scheduler lease before the next slice. Closing the panel retains the
// acknowledged cursor so opening it again can resume the same review.
export class ClearanceReviewClient {
  constructor({scheduler, settings, workerFactory = () => new Worker(new URL('./diagnostics-worker.js', import.meta.url), {type:'module'})} = {}) {
    this.settings = settings;
    this.bridge = new EngineeringInventoryClient({scheduler, settings, workerFactory, service:'clearance review'});
    this.routes = new Map();
    this.inline = null;
    this.connections = null;
    this.revision = 0;
    this.sequence = 0;
    this.reviewId = 0;
    this.closed = false;
    this.tail = Promise.resolve();
  }

  order(job) {
    const next = this.tail.then(job);
    this.tail = next.catch(() => {});
    return next;
  }
  async send(kind, payload, increment = false) {
    if (this.closed) throw Error('Clearance review closed');
    const revision = this.revision + (increment ? 1 : 0);
    try {
      const reply = await this.bridge.dispatch({id: ++this.sequence, kind, baseRevision:this.revision, revision, ...payload});
      this.revision = revision;
      return reply;
    } catch (error) {
      this.bridge.reset();
      this.revision = 0;
      this.reviewId = 0;
      this.routes.clear();
      this.inline = this.connections = null;
      throw error;
    }
  }

  begin(basis, modelRevision) {
    return this.order(async () => {
      const [source, inline, connections] = basis, next = new Map(source.map(route => [route.id, route]));
      const removed = [...this.routes.keys()].filter(id => !next.has(id));
      const chunks = [];
      let routes = [], deltas = [], count = 0, fullRoutes = 0, deltaRoutes = 0;
      const flush = () => {
        chunks.push({routes, deltas});
        routes = [];
        deltas = [];
        count = 0;
      };
      const max = this.settings?.get().inventoryBatchRecords ?? RUNTIME_SETTINGS.inventoryBatchRecords.initial;
      for (const route of next.values()) {
        const old = this.routes.get(route.id);
        if (old === route) continue;
        const local = old && (localRouteChange(old, route) || trustedRouteAppend(old, route));
        const weight = local ? local.nodes.length + local.segments.length + local.attachments.length + 1 :
          route.nodes.length + route.segments.length + (route.engineering?.length || 0);
        if (count && count + weight > max) flush();
        if (local) {
          deltas.push(routeRecordDelta(old, route));
          deltaRoutes++;
        } else {
          routes.push(route);
          fullRoutes++;
        }
        count += weight;
      }
      if (count || !chunks.length && (removed.length || this.inline !== inline || this.connections !== connections)) flush();
      for (const [i, chunk] of chunks.entries()) {
        const last = i === chunks.length - 1;
        await this.send('clearanceSync', {...chunk, removed: i === 0 ? removed : [],
          inline: last && this.inline !== inline ? inline : undefined,
          connections: last && this.connections !== connections ? connections : undefined}, true);
      }
      this.routes = next;
      this.inline = inline;
      this.connections = connections;
      const reviewId = ++this.sequence;
      const cacheBytes = (this.settings?.get().clearanceCacheMiB ?? RUNTIME_SETTINGS.clearanceCacheMiB.initial) * 1048576;
      const summary = await this.send('clearanceBegin', {reviewId, cacheBytes});
      this.reviewId = reviewId;
      return {...summary, reviewId, modelRevision, transport:{fullRoutes, deltaRoutes, removedRoutes:removed.length, batches:chunks.length}};
    });
  }

  advance(reviewId) {
    return this.order(() => this.forReview('clearanceAdvance', reviewId, {
      sliceMs: this.settings?.get().clearanceSliceMs ?? RUNTIME_SETTINGS.clearanceSliceMs.initial,
    }));
  }
  page(reviewId, kind, offset, limit) {
    return this.order(() => this.forReview('clearancePage', reviewId, {page:{kind, offset, limit}}));
  }
  cancel(reviewId) {
    return this.order(async () => {
      if (this.reviewId !== reviewId) return;
      await this.forReview('clearanceCancel', reviewId);
      this.reviewId = 0;
    });
  }
  forReview(kind, reviewId, options) {
    if (reviewId !== this.reviewId || !reviewId) throw Error('Clearance review has expired');
    return this.send(kind, {reviewId, ...options});
  }
  dispose() { this.closed = true; this.bridge.dispose(); }
}
