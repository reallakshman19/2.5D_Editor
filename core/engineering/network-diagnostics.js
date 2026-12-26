import {DiagnosticTopology} from './diagnostic-topology.js';
import {findings} from './diagnostic-findings.js';
import {assessPipePair, clearanceFindings, PIPE_BOUNDS_TOLERANCE, pipeBoundsOverlap} from './pipe-clearance-pair.js';
export {segmentDistance} from './pipe-clearance-pair.js';

export class EngineeringDiagnostics {
  constructor() {
    this.routes = new Map();
    this.connections = [];
    this.inline = [];
    this.topology = new DiagnosticTopology();
  }
  updateRoute(route) { this.routes.set(route.id, route); }
  removeRoute(id) { this.routes.delete(id); }
  updateInline(components) { this.inline = components; }
  updateConnections(connections) { this.connections = connections; }
  prepare({topologyOnly = false, maxRows = 2000, yieldControl} = {}) {
    return this.topology.prepare(this.routes.values(), this.connections, this.inline, {maxRows, includePipes: !topologyOnly, yieldControl});
  }

  // The bounded one-shot API also serves as a full reference sweep in tests.
  // The interactive clearance workflow owns a separate resumable traversal.
  async result({maxComparisons = 2000000, maxRows = 2000, topologyOnly = false, yieldControl = async () => {}} = {}) {
    const snapshot = await this.prepare({topologyOnly, maxRows, yieldControl});
    if (topologyOnly) return snapshot.topology;
    const pipes = [...snapshot.fragments.values()].flatMap(fragment => fragment.pipes);
    const result = clearanceFindings(maxRows);
    const extent = [0, 1, 2].map(i => {
      let lo = Infinity, hi = -Infinity;
      for (const pipe of pipes) {
        lo = Math.min(lo, pipe.bounds[i][0]);
        hi = Math.max(hi, pipe.bounds[i][1]);
      }
      return hi - lo;
    });
    const axis = extent.indexOf(Math.max(...extent));
    pipes.sort((a, b) => a.bounds[axis][0] - b.bounds[axis][0]);
    let partial = false;
    outer: for (let i = 0; i < pipes.length; i++) {
      const a = pipes[i];
      for (let j = i + 1; j < pipes.length; j++) {
        const b = pipes[j];
        if (b.bounds[axis][0] > a.bounds[axis][1] + PIPE_BOUNDS_TOLERANCE) break;
        if (result.comparisons >= maxComparisons) { partial = true; break outer; }
        result.comparisons++;
        if (result.comparisons % 4096 === 0) await yieldControl();
        if (pipeBoundsOverlap(a.bounds, b.bounds)) assessPipePair(snapshot, result, a, b, maxRows);
      }
      if (i % 512 === 0) await yieldControl();
    }
    const report = findings(maxRows);
    report.add(snapshot.topology);
    report.add(result.issues);
    return {...snapshot.topology, rows: report.rows, counts: report.counts, omittedRows: report.omittedRows,
      pipeEnvelopeAssessment: {capsuleCandidates: result.capsuleCandidates, counts: result.envelopes.counts,
        rows: result.envelopes.rows, omittedRows: result.envelopes.omittedRows, partial}, comparisons: result.comparisons, partial};
  }
}
