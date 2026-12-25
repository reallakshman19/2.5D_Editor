// Shared macro parsing, route-engine guard, and filename sanitization helpers.

export function parseMacroKeyValues(tokens = []) {
  const opts = {};
  const values = [];

  for (const token of tokens || []) {
    const text = String(token || '');
    const idx = text.indexOf('=');
    if (idx > 0) {
      opts[text.slice(0, idx).trim().toUpperCase()] = text.slice(idx + 1).trim();
    } else {
      values.push(text);
    }
  }

  return { opts, values };
}

export function requireRouteEngine(ctx = {}) {
  const routeEngine = ctx.getRouteEngine?.();
  if (!routeEngine) {
    throw new Error('ROUTE engine not initialized');
  }
  return routeEngine;
}

export function sanitizeFilenamePart(value = '') {
  return String(value || '')
    .trim()
    .replace(/[:/\\?%*"<>|]/g, '-')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

export function parsePointComponents(token) {
  const text = String(token || '').trim();
  const isRelative = text.startsWith('@');
  const raw = isRelative ? text.slice(1) : text;
  if (!raw) return null;
  const rawParts = raw.split(',');
  if (rawParts.length < 2 || rawParts.length > 3) return null;
  if (rawParts.some((p) => p.trim() === '')) return null;
  const parts = rawParts.map((v) => Number(v.trim()));
  if (parts.some((v) => !Number.isFinite(v))) return null;
  return { isRelative, x: parts[0], y: parts[1], z: parts.length === 3 ? parts[2] : 0 };
}

export const MACRO_COMMAND_ALIASES = Object.freeze({
  L: 'LINE', PL: 'POLYLINE', SPL: 'SPLINE', REC: 'RECTANGLE', RECTANG: 'RECTANGLE',
  PG: 'POLYGON', POL: 'POLYGON', C: 'CIRCLE', CI: 'CIRCLE', A: 'ARC', EL: 'ELLIPSE',
  M: 'MOVE', CO: 'COPY', CP: 'COPY', AR: 'ARRAY', ST: 'STRETCH', RO: 'ROTATE',
  SC: 'SCALE', MI: 'MIRROR', BR: 'BREAK', J: 'JOIN', X: 'EXPLODE', MA: 'MATCHPROP',
  DI: 'DIST', MEASURE: 'DIST', AA: 'AREA', TR: 'TRIM', EX: 'EXTEND',
  O: 'OFFSET', OF: 'OFFSET', F: 'FILLET', FL: 'FILLET', CH: 'CHAMFER', CHA: 'CHAMFER',
  D: 'DELETE', ERASE: 'DELETE', DEL: 'DELETE', AB: 'AUTO_BEND', AT: 'AUTO_TEE',
  OCR: 'OCR_CONVERT', OCRNATIVE: 'OCR_CONVERT', OCRCONVERT: 'OCR_CONVERT',
  DL: 'DIM_LINEAR', DIMLIN: 'DIM_LINEAR', DIMLINEAR: 'DIM_LINEAR',
  DA: 'DIM_ALIGNED', DIMALIGNED: 'DIM_ALIGNED', DR: 'DIM_RADIUS', DIMRAD: 'DIM_RADIUS', DIMRADIUS: 'DIM_RADIUS',
  MT: 'MTEXT', LE: 'LEADER', QL: 'LEADER', H: 'HATCH', BH: 'HATCH',
  ZE: 'FIT', CLS: 'CLEAR', '?': 'HELP', SELECTALL: 'SELALL', LAYERS: 'LA',
  PIPEATTACHMENT: 'PIPE_ATTACHMENT', PIPESUPPORT: 'PIPE_SUPPORT', TEEBRANCH: 'TEE_BRANCH',
  MOVEBRANCH: 'MOVE_BRANCH', SUPPORTRESTRAINT: 'SUPPORT_RESTRAINT',
  REPLACEFITTING: 'REPLACE_FITTING', PROPAGATEPIPESPEC: 'PROPAGATE_PIPE_SPEC',
});

const HELP_TOPICS = {
  BASIC: [
    'Nav: HELP [topic|ALL] (?) | CLEAR (CLS) | UNDO | REDO | FIT (ZE) | LIST [TYPE] | INSPECT <id> | DIST p1 p2 | VALIDATE',
    'Keys: ↑↓ history, Ctrl+Z undo, Ctrl+Y/Ctrl+Shift+Z redo, Ctrl+L clear, F1 help | 2D x,y defaults z=0 in both CAD & 3D',
  ],
  PIPE: [
    'Piping: PIPE, ELBOW, TEE, FLANGE, VALVE, REDUCER, SUPPORT, LABEL, CIRCLE cx,cy[,z] R=|n, ARC c p1 p2, ORIGIN, ALIGN',
  ],
  ROUTE: [
    'Route: ROUTE -> START -> RUN -> ELBOW|TEE -> END | USE_ROUTE <id|LAST> | CURRENT_ROUTE | CLEAR_ROUTE | ROUTES | ROUTE_INFO | ROUTE_DERIVED',
    'Draft: LINE (L), POLYLINE (PL/PLINE), SPLINE (SPL)/SPLINE_GUIDE | START=x,y,z X1000 Y-750 R500 D250 @dx,dy[,dz] @len<ang',
  ],
  ATTACH: [
    'Attach/Edit: PIPE_ATTACHMENT, PIPE_SUPPORT, TEE_BRANCH, FLANGE_PAIR, BREAK_PIPE, SUPPORT_ATTACH, SUPPORT_RESTRAINT, REPLACE_FITTING, MOVE_BRANCH, PROPAGATE_PIPE_SPEC',
    'Fit/Edits: AUTO_BEND (AB), AUTO_TEE (AT), MOVE (M), STRETCH (ST), ROTATE (RO), BREAK (BR), DELETE (ERASE/DEL), ARRAY, MIRROR',
  ],
  ATOMIC: [
    'Atomic Batch: SET_DRY_MASS ROUTE= ID= KG= | ENGINEERING_DIM_LINEAR p1 p2 p3 ID= HEIGHT= | ENGINEERING_DIM_ALIGNED | MOVE | STRETCH | MOVE_BRANCH',
  ],
  CAD: [
    '2D CAD: CAD_NEW, RECTANGLE (REC), POLYGON (POL), ELLIPSE (EL), CIRCLE (C), ARC (A), RAY, XLINE, OCR_CONVERT (OCR)',
    'CAD Edit/Layers: COPY (CO), SCALE (SC), FILLET (F), CHAMFER (CH), OFFSET (O), TRIM (TR), EXTEND (EX), JOIN (J), EXPLODE (X), MATCHPROP (MA), MTEXT (MT), LEADER (LE), HATCH (H), DIM_LINEAR (DL), DIM_ALIGNED (DA), DIM_RADIUS (DR)',
    'Layers/Utils: LAYER_NEW, LAYER_USE, LAYISO, LAYOFF, LAYON, LAYCUR, LA, BLOCK, INSERT, AREA (AA), SECTIONPROPS/CSV/JSON, EXPORTCSV/JSON, SCHEDULE, BOM, SELALL, CUT, EXPORT_DXF',
  ],
};

export function buildMacroHelpLines(topic = '', ctx = {}) {
  const isCad = Boolean(!ctx?.routeState?.active && (ctx?.getCadCoordinator?.()?.hasDocument?.() || ctx?.cadSession?.hasDocument?.()));
  const mode = isCad ? '2D CAD' : (ctx?.routeState?.active ? '3D Route' : (ctx?.getRouteEngine?.() ? '3D Eng' : 'Standalone'));
  const raw = String(topic || '').trim().toUpperCase();
  const key = MACRO_COMMAND_ALIASES[raw] || raw;
  const header = `HELP [${mode}] (HELP ALL or HELP <CAD|ROUTE|ATTACH|PIPE|ATOMIC|cmd>):`;
  if (!key) return [header, ...(isCad ? [...HELP_TOPICS.CAD, ...HELP_TOPICS.BASIC] : [...HELP_TOPICS.ROUTE, ...HELP_TOPICS.PIPE, ...HELP_TOPICS.ATTACH, ...HELP_TOPICS.ATOMIC, ...HELP_TOPICS.BASIC])];
  if (key === 'ALL') return [header, ...HELP_TOPICS.ROUTE, ...HELP_TOPICS.PIPE, ...HELP_TOPICS.ATTACH, ...HELP_TOPICS.ATOMIC, ...HELP_TOPICS.CAD, ...HELP_TOPICS.BASIC];
  if (HELP_TOPICS[key]) return [header, ...HELP_TOPICS[key]];
  if (key === 'MODIFY') return [header, ...HELP_TOPICS.CAD.slice(1, 2), HELP_TOPICS.ATTACH[1]];
  if (key === 'LAYERS' || key === 'LAYER') return [header, HELP_TOPICS.CAD[2]];
  const matches = Object.values(HELP_TOPICS).flat().filter((l) => l.toUpperCase().includes(key));
  return matches.length ? [header, ...matches] : [header, ...Object.values(HELP_TOPICS).flat()];
}
