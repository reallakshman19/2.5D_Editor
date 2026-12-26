import {externalContactBasis} from './diagnostic-topology.js';
import {assessPipePair, clearanceFindings, pipeBoundsOverlap} from './pipe-clearance-pair.js';

const blockSize = 64;
const maxRows = 2000;
const range = points => {
  const bounds = [[Infinity, -Infinity], [Infinity, -Infinity], [Infinity, -Infinity]];
  for (const point of points) for (let i = 0; i < 3; i++) {
    bounds[i][0] = Math.min(bounds[i][0], point.bounds[i][0]);
    bounds[i][1] = Math.max(bounds[i][1], point.bounds[i][1]);
  }
  return bounds;
};
function split(items, bounds) {
  let axis = 0;
  for (let i = 1; i < 3; i++) if (bounds[i][1] - bounds[i][0] > bounds[axis][1] - bounds[axis][0]) axis = i;
  items.sort((a, b) => a.bounds[axis][0] + a.bounds[axis][1] - b.bounds[axis][0] - b.bounds[axis][1]);
  const mid = items.length >> 1;
  return [items.slice(0, mid), items.slice(mid)];
}
function tree(items) {
  if (items.length === 0) return null;
  if (items.length === 1) return {bounds: items[0].bounds, block: items[0], last: items[0].order};
  const bounds = range(items), [a, b] = split(items, bounds), left = tree(a), right = tree(b);
  return {bounds, left, right, last: Math.max(left.last, right.last)};
}
function* neighbors(node, block) {
  if (!node || node.last < block.order || !pipeBoundsOverlap(node.bounds, block.bounds)) return;
  if (node.block) yield node.block;
  else {
    yield* neighbors(node.left, block);
    yield* neighbors(node.right, block);
  }
}

class PartitionResults {
  constructor() {
    this.cache = new Map();
    this.bytes = 0;
    this.basis = null;
  }
  start(basis, live, budget) {
    this.budget = budget;
    if (this.basis !== basis) { this.cache.clear(); this.bytes = 0; }
    this.basis = basis;
    for (const [key, entry] of this.cache) if (!live.has(entry.a) || !live.has(entry.b)) this.remove(key);
    this.trim();
  }
  get(key) {
    const entry = this.cache.get(key);
    if (!entry) return null;
    this.cache.delete(key);
    this.cache.set(key, entry);
    return entry.result;
  }
  remove(key) {
    this.bytes -= this.cache.get(key).bytes;
    this.cache.delete(key);
  }
  trim(bytes = 0) {
    while (this.bytes + bytes > this.budget && this.cache.size) this.remove(this.cache.keys().next().value);
  }
  put(key, a, b, result) {
    // Approximate retained objects and text, including the bounded witnesses.
    // It is a cache admission budget rather than a measurement of JS heap.
    const bytes = 512 + result.issues.rows.reduce((sum, row) => sum + 768 + row.detail.length * 2, 0);
    if (bytes > this.budget) return;
    this.trim(bytes);
    this.cache.set(key, {a, b, result, bytes});
    this.bytes += bytes;
  }
}

export class PipeClearanceIndex {
  constructor() {
    this.fragments = new WeakMap();
    this.cache = new PartitionResults();
    this.sequence = 0;
  }

  async createReview(snapshot, {cacheBytes = 16 * 1048576, yieldControl = async () => {}} = {}) {
    const blocks = [];
    function partition(pipes, output, create) {
      const bounds = range(pipes);
      if (pipes.length <= blockSize) {
        if (pipes.length) output.push(create(bounds, pipes));
        return;
      }
      for (const half of split(pipes, bounds)) partition(half, output, create);
    }
    let visited = 0;
    for (const fragment of [...snapshot.fragments.values()].sort((a, b) => a.routeId.localeCompare(b.routeId))) {
      if (!this.fragments.has(fragment)) {
        const local = [];
        partition(fragment.pipes.slice(), local, (bounds, pipes) => ({id: ++this.sequence, bounds, pipes}));
        this.fragments.set(fragment, local);
      }
      for (const block of this.fragments.get(fragment)) blocks.push({...block, order: blocks.length});
      if (++visited % 16 === 0) await yieldControl();
    }
    this.cache.start(externalContactBasis(snapshot), new Set(blocks.map(block => block.id)), cacheBytes);
    return new PipeClearanceReview(snapshot, blocks, tree(blocks.slice()), this.cache);
  }
}

// A single worker owns this cursor and advances it only when asked. Pausing
// requires no replay. Each self-pair uses one triangle of its Cartesian
// product, and each cross-partition pair has exactly one owner.
class PipeClearanceReview {
  constructor(snapshot, blocks, root, cache) {
    this.snapshot = snapshot;
    this.blocks = blocks;
    this.root = root;
    this.cache = cache;
    this.total = clearanceFindings(maxRows, 0);
    this.nextBlock = 0;
    this.coveredPipes = 0;
    this.iterator = null;
    this.pair = null;
    this.reused = 0;
    this.evaluated = 0;
  }

  advance({maxWork = 50000, sliceMs = 16} = {}) {
    const deadline = performance.now() + sliceMs;
    let work = 0;
    while (this.nextBlock < this.blocks.length && work < maxWork) {
      if (work && work % 128 === 0 && performance.now() >= deadline) break;
      work++;
      const a = this.blocks[this.nextBlock];
      if (!this.iterator) this.iterator = neighbors(this.root, a);
      if (!this.pair) {
        const next = this.iterator.next();
        if (next.done) {
          this.coveredPipes += a.pipes.length;
          this.nextBlock++;
          this.iterator = null;
          continue;
        }
        const b = next.value, key = a.id + '/' + b.id, cached = this.cache.get(key);
        if (cached) {
          this.reused++;
          this.total.add(cached);
          continue;
        }
        this.pair = {a, b, key, i: 0, j: a === b ? 1 : 0, result: clearanceFindings(maxRows, 0)};
      }
      const pair = this.pair;
      if (pair.i === a.pipes.length) {
        this.cache.put(pair.key, a.id, pair.b.id, pair.result);
        this.total.add(pair.result);
        this.evaluated++;
        this.pair = null;
        continue;
      }
      if (pair.j === pair.b.pipes.length) {
        pair.i++;
        pair.j = pair.b === a ? pair.i + 1 : 0;
        continue;
      }
      const first = a.pipes[pair.i], second = pair.b.pipes[pair.j++];
      pair.result.comparisons++;
      if (pipeBoundsOverlap(first.bounds, second.bounds)) assessPipePair(this.snapshot, pair.result, first, second, 0);
    }
    return this.status();
  }

  status() {
    const {topology, rebuiltRoutes, reusedRoutes} = this.snapshot;
    const pending = this.pair?.result;
    return {
      complete: this.nextBlock === this.blocks.length, coveredPipes: this.coveredPipes,
      completedPartitions: this.nextBlock, partitions: this.blocks.length,
      comparisons: this.total.comparisons + (pending?.comparisons || 0),
      overlapCount: this.total.issues.counts.PIPE_OVERLAP || 0, assessedDimensions: topology.pipeCount - topology.missingOD,
      cache: {reused: this.reused, evaluated: this.evaluated, bytes: this.cache.bytes, rebuiltRoutes, reusedRoutes},
    };
  }

  report({offset = 0, limit = 100, kind = 'clearance'} = {}) {
    const rows = kind === 'topology' ? this.snapshot.topology.rows : this.total.issues.rows;
    return {rows: rows.slice(offset, offset + limit), listed: rows.length,
      omitted: kind === 'topology' ? this.snapshot.topology.omittedRows : this.total.issues.omittedRows};
  }
}
