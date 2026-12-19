const aids = {
  ORTHO: { mode: 'aid-ortho', toggle: 'toggleOrtho', set: 'setOrthoEnabled' },
  POLAR: { mode: 'aid-polar', toggle: 'togglePolar', set: 'setPolarEnabled' },
  OSNAP: { mode: 'aid-snap', toggle: 'toggleSnap', set: 'setSnapEnabled' },
  SNAP: { mode: 'aid-grid', toggle: 'toggleGridSnap', set: 'setGridSnapEnabled' },
};
aids.GRID = aids.SNAP;

export function runDraftingAidCommand(coordinator, command, tokens) {
  const aid = aids[command];
  if (!aid || tokens.length > 2) return undefined;
  if (tokens.length === 1) {
    return { ok: true, mode: aid.mode, enabled: Boolean(coordinator[aid.toggle]?.()) };
  }

  const value = tokens[1].toUpperCase();
  if (command === 'POLAR') {
    const angleDeg = Number(value);
    if (Number.isFinite(angleDeg) && angleDeg > 0 && angleDeg <= 90) {
      const enabled = coordinator.setPolarEnabled?.(true, angleDeg);
      return { ok: true, mode: aid.mode, enabled: Boolean(enabled), angleDeg };
    }
  }
  if (!['ON', 'OFF', '1', '0'].includes(value)) return null;
  const enabled = coordinator[aid.set]?.(value === 'ON' || value === '1');
  return { ok: true, mode: aid.mode, enabled: Boolean(enabled) };
}
