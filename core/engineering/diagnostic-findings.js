export function findings(maxRows) {
  const rows = [], counts = {};
  return {
    rows, counts,
    count(code, n = 1) { if (n) counts[code] = (counts[code] || 0) + n; },
    note(code, routeId, entityId, detail, extra) {
      this.count(code);
      if (rows.length < maxRows) rows.push({code, routeId, entityId, detail, ...extra});
    },
    add(report) {
      for (const [code, n] of Object.entries(report.counts)) this.count(code, n);
      for (const row of report.rows.slice(0, Math.max(0, maxRows - rows.length))) rows.push(row);
    },
    get omittedRows() { return Object.values(counts).reduce((total, n) => total + n, 0) - rows.length; },
  };
}

export const nodeKey = (routeId, nodeId) => JSON.stringify([routeId, nodeId]);
export const nodePair = (a, b) => JSON.stringify(a < b ? [a, b] : [b, a]);
