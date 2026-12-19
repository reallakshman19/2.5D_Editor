/**
 * uxml-axes.mjs: which way is up in a UXML file, and how supports hold the pipe.
 * Contract uxml-axes/1, for uxml-topology-v1 documents. Copy this file unchanged.
 *
 * Stored axes never change: X and Y level, Z up, mm. "up" below is always the SOURCE file's
 * vertical axis, '+Y' or '+Z'. Vectors are {x, y, z}. Nothing here guesses: what is not known is
 * refused with a UxmlAxesError that has a code. No dependencies; runs in Node and in the browser.
 */
export const AXES_VERSION = 'uxml-axes/1';
export const STORED = Object.freeze({ id: 'PSI116_XYZ_MM', up: '+Z', unit: 'mm' });
/** The stored X, Y, Z written in the source's axes. Both are rotations; a mirror image is not allowed. */
export const MAPS = Object.freeze({ '+Y': 'X,-Z,Y', '+Z': 'X,Y,Z' });
/** Provisional: a pipe this close to vertical has two level directions. To be confirmed in CAESAR II. */
export const VERTICAL_WITHIN_DEG = 1;
/** An InputXML numbers its restraint types differently from a CII. Only numbers proven on file pairs are listed. */
export const INPUTXML_TO_CII = Object.freeze({ 0: 1, 1: 2, 2: 3, 3: 4, 7: 8, 10: 9, 17: 14, 18: 15 });

const CII_AXIS = Object.freeze({ 2: 'X', 3: 'Y', 4: 'Z', 13: '+X', 14: '+Y', 15: '+Z', 16: '-X', 17: '-Y', 18: '-Z' });
const AXIS = Object.freeze({ X: { x: 1, y: 0, z: 0 }, Y: { x: 0, y: 1, z: 0 }, Z: { x: 0, y: 0, z: 1 } });
const CERTAIN = new Set(['EXPLICIT_ENGINEERING', 'EXACT_SOURCE']);

export class UxmlAxesError extends Error {
  constructor(code, detail) { super(`${code}: ${detail}`); this.name = 'UxmlAxesError'; this.code = code; }
}
const refuse = (code, detail) => { throw new UxmlAxesError(code, detail); };
const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
const scale = (a, k) => ({ x: a.x * k + 0, y: a.y * k + 0, z: a.z * k + 0 });
const cross = (a, b) => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });
const given = (v) => !!v && Number.isFinite(dot(v, v)) && dot(v, v) > 0;
const unit = (v) => scale(v, 1 / Math.sqrt(dot(v, v)));
/** 'X', 'Y' or 'Z' when the vector lies on that axis (either way round), else null. */
const letterOf = (v) => Object.keys(AXIS).find((k) => Math.abs(dot(unit(v), AXIS[k])) > 1 - 1e-6) ?? null;

// ---- coordinates -------------------------------------------------------------------------------

const checkUp = (up) => { if (up !== '+Y' && up !== '+Z') refuse('AXES_UP_UNKNOWN', `${up}: use '+Y' or '+Z'`); };

/** A point or direction as the source file has it -> stored axes. */
export function toStored(v, up) {
  checkUp(up);
  return up === '+Y' ? { x: v.x, y: 0 - v.z, z: v.y } : { x: v.x, y: v.y, z: v.z };
}

/** Stored axes -> a file with the given vertical axis. */
export function fromStored(v, up) {
  checkUp(up);
  return up === '+Y' ? { x: v.x, y: v.z, z: 0 - v.y } : { x: v.x, y: v.y, z: v.z };
}

// ---- header ------------------------------------------------------------------------------------

/** The block for doc.header.axes. A model drawn in the app itself: axesBlock('<app name>', '+Z'). */
export function axesBlock(format, up, plantNorth = null) {
  checkUp(up);
  return { version: AXES_VERSION, stored: { ...STORED }, source: { format, up, map: MAPS[up], plantNorth } };
}

/**
 * Reads doc.header.axes. Returns {stated, source, warning}; refuses a block that is wrong, and a file
 * made from an InputXML that has no block (its numbers may be Y up).
 */
export function readAxes(doc) {
  const axes = doc?.header?.axes;
  if (!axes) {
    const origin = [...(doc?.sources ?? []).map((s) => s?.format), ...(doc?.mappings ?? []).map((m) => m?.sourceFormat), doc?.header?.createdBy];
    if (origin.some((t) => /INPUT[_-]?XML/i.test(t ?? ''))) refuse('AXES_MISSING_INPUTXML', 'made from an InputXML and does not say which way is up');
    return { stated: false, source: null, warning: 'AXES_NOT_STATED: read as Z up' };
  }
  if (axes.version !== AXES_VERSION) refuse('AXES_VERSION_UNKNOWN', `${axes.version}`);
  if (Object.keys(STORED).some((k) => axes.stored?.[k] !== STORED[k])) refuse('AXES_STORED_NOT_Z_UP', JSON.stringify(axes.stored ?? null));
  checkUp(axes.source?.up);
  if (axes.source.map !== MAPS[axes.source.up]) refuse('AXES_MAP_WRONG', `${axes.source.map} for ${axes.source.up} (mirrored, or it disagrees with up)`);
  return { stated: true, source: axes.source, warning: null };
}

/** Vertical axis of an InputXML: from NORTH, else from its one-way rests. null: the file does not say, so ask the user. */
export function inputXmlUp(north, types = []) {
  if (Math.abs(north?.y ?? 0) > 0.99) return '+Z';
  if (Math.abs(north?.z ?? 0) > 0.99) return '+Y';
  const plusY = types.includes(17), plusZ = types.includes(18);
  return plusY === plusZ ? null : plusY ? '+Y' : '+Z';
}

// ---- restraint rows ----------------------------------------------------------------------------

const ANCHOR = () => ({ kind: 'ANCHOR', frame: 'GLOBAL', direction: null, unilateral: false });
const GUIDE = () => ({ kind: 'GUIDE', frame: 'PIPE', direction: 'LATERAL', unilateral: false });
const LINESTOP = () => ({ kind: 'LINESTOP', frame: 'PIPE', direction: 'AXIAL', unilateral: false });

/**
 * text: 'X' (two-way) or '+X' / '-X' (one-way: the way the support pushes the pipe), in the source's axes.
 * Two-way: the direction numbers decide when there are any. One-way: they must agree with the text.
 */
function rowFromAxis(text, cosines, up) {
  const sign = text.length === 2 ? text[0] : '', along = AXIS[text.at(-1)];
  const seen = given(cosines) ? letterOf(cosines) : text.at(-1); // null: the direction numbers are on no axis
  if (sign && !seen) refuse('RESTRAINT_SKEWED_ONE_WAY', `${text} with direction ${cosines.x},${cosines.y},${cosines.z}`);
  if (sign && (AXIS[seen] !== along || (sign === '+' && given(cosines) && dot(cosines, along) < 0))) refuse('RESTRAINT_DIRECTION_DISAGREES', `${text} with another direction`);
  if (!seen) return { kind: 'RESTRAINT', frame: 'GLOBAL', direction: 'CUSTOM', unilateral: false, vector: toStored(unit(cosines), up) };
  const v = toStored(scale(AXIS[seen], sign === '-' ? -1 : 1), up), letter = letterOf(v), plus = dot(v, AXIS[letter]) > 0;
  if (letter === 'Z' && (!sign || plus)) return { kind: 'REST', frame: 'GLOBAL', direction: 'Z', unilateral: !!sign };
  return { kind: 'RESTRAINT', frame: 'GLOBAL', direction: sign ? letter + (plus ? '+' : '-') : letter, unilateral: !!sign };
}

/** A CII restraint: its type number, its three direction numbers (or null) and the file's vertical axis. */
export function rowFromCii(code, cosines, up) {
  if (typeof code !== 'number') refuse('RESTRAINT_TYPE_UNKNOWN', `CII type ${JSON.stringify(code)} is not a number`);
  if (code === 1) return ANCHOR();
  if (code === 8) return GUIDE();
  if (code === 9) return LINESTOP();
  return CII_AXIS[code] ? rowFromAxis(CII_AXIS[code], cosines, up) : refuse('RESTRAINT_TYPE_UNKNOWN', `CII type ${code}`);
}

/** An InputXML restraint. Its numbers are not the CII's: 17 is +Y here and -Y in a CII. */
export function rowFromInputXml(type, cosines, up) {
  return typeof type === 'number' && INPUTXML_TO_CII[type] ? rowFromCii(INPUTXML_TO_CII[type], cosines, up) : refuse('RESTRAINT_TYPE_UNKNOWN', `InputXML type ${JSON.stringify(type)}`);
}

/**
 * A PSI116 XML restraint. Coordinates in that file are Z up, its letters are mixed: with a sign, or with
 * direction numbers, they are Y up; a bare letter alone is Z up. So +Y, Z, and Y with 0,1,0 all mean "up".
 */
export function rowFromPsi116(type, cosines = null) {
  const t = String(type ?? '').trim().toUpperCase();
  if (/^(A|ANC|ANCHOR|FIX|FIXED)$/.test(t)) return ANCHOR();
  if (/^(GUI|GUIDE)$/.test(t)) return GUIDE();
  if (/^(LIM|LIMIT)$/.test(t)) return LINESTOP();
  if (!/^[+-]?[XYZ]$/.test(t)) refuse('RESTRAINT_TYPE_UNKNOWN', `PSI116 type ${type}`);
  if (t.length === 2) return rowFromAxis(t, cosines, '+Y');
  return given(cosines) ? rowFromAxis(t, cosines, '+Y') : rowFromAxis(t, null, '+Z');
}

/** A core row as a signed or bare axis of a file with the given vertical axis: '+Y', 'Z', ... */
function axisOfRow(row, up) {
  const text = row.kind === 'REST' && row.unilateral ? 'Z+' : row.direction, sign = text.length === 2 ? text[1] : '';
  const v = fromStored(scale(AXIS[text[0]], sign === '-' ? -1 : 1), up), letter = letterOf(v);
  return (sign ? (dot(v, AXIS[letter]) > 0 ? '+' : '-') : '') + letter;
}
const needCore = (row) => {
  const problem = rowProblem(row);
  if (problem || !['ANCHOR', 'REST', 'GUIDE', 'LINESTOP', 'RESTRAINT'].includes(row.kind) || row.direction === 'CUSTOM') refuse('RESTRAINT_NOT_CONVERTED', problem ?? `${row.kind} ${row.direction ?? ''}`.trim());
};

/** Row -> CII type number for a file with the given vertical axis. Springs, skewed and unknown rows are refused by name. */
export function ciiFromRow(row, up) {
  needCore(row);
  const fixed = { ANCHOR: 1, GUIDE: 8, LINESTOP: 9 }[row.kind];
  return fixed ?? Number(Object.keys(CII_AXIS).find((k) => CII_AXIS[k] === axisOfRow(row, up)));
}

/** Row -> PSI116 XML type: one-way with a sign (Y up), two-way as a bare letter (Z up). */
export function psi116FromRow(row) {
  needCore(row);
  return { ANCHOR: 'ANC', GUIDE: 'GUI', LINESTOP: 'LIM' }[row.kind] ?? axisOfRow(row, row.unilateral ? '+Y' : '+Z');
}

/** The direction(s) a row holds, in stored axes. pipe: the run of the support's certain host, EP1 to EP2. */
export function directionsHeld(row, pipe) {
  if (row.kind === 'ANCHOR') return [AXIS.X, AXIS.Y, AXIS.Z];
  if (row.frame === 'GLOBAL') {
    if (row.direction === 'CUSTOM' && given(row.vector)) return [unit(row.vector)];
    const m = /^([XYZ])([+-]?)$/.exec(row.direction ?? '');
    return m ? [scale(AXIS[m[1]], m[2] === '-' ? -1 : 1)] : refuse('RESTRAINT_DIRECTION_UNKNOWN', `${row.kind} ${row.direction}`);
  }
  if (!given(pipe)) refuse('RESTRAINT_PIPE_NOT_NAMED', `${row.kind} takes its direction from a pipe`);
  if (row.direction === 'AXIAL') return [unit(pipe)];
  if (row.direction !== 'LATERAL' || row.reference) refuse('RESTRAINT_DIRECTION_UNKNOWN', `${row.kind} ${row.direction}`);
  const level = cross(AXIS.Z, unit(pipe));
  return dot(level, level) < Math.sin((VERTICAL_WITHIN_DEG * Math.PI) / 180) ** 2 ? [AXIS.X, AXIS.Y] : [unit(level)];
}

// ---- checks ------------------------------------------------------------------------------------

const SHAPES = Object.freeze({
  ANCHOR: (r) => (r.direction == null || r.direction === '') && r.unilateral === false,
  REST: (r) => r.frame === 'GLOBAL' && r.direction === 'Z',
  SPRING: (r) => r.frame === 'GLOBAL' && r.direction === 'Z',
  GUIDE: (r) => r.frame === 'PIPE' && r.direction === 'LATERAL' && r.unilateral === false && !r.reference,
  LINESTOP: (r) => r.frame === 'PIPE' && r.direction === 'AXIAL' && r.unilateral === false,
  RESTRAINT: (r) => r.frame === 'GLOBAL' && (r.direction === 'CUSTOM' ? given(r.vector) : r.unilateral ? ['X+', 'X-', 'Y+', 'Y-', 'Z-'].includes(r.direction) : ['X', 'Y'].includes(r.direction)),
});
const DIRECTION = /^([XYZ]|AXIAL|LATERAL|LATERAL_2)[+-]?$|^CUSTOM$/;

/** What is wrong with one restraint row, or null. Kinds outside the six above pass when they are well formed. */
export function rowProblem(r) {
  if (!r || typeof r.kind !== 'string' || !r.kind) return 'no kind';
  if (!['GLOBAL', 'PIPE'].includes(r.frame)) return `${r.kind}: frame must be GLOBAL or PIPE`;
  if (typeof r.unilateral !== 'boolean') return `${r.kind}: say one-way or two-way (unilateral true or false)`;
  if (r.direction != null && r.direction !== '' && !DIRECTION.test(r.direction)) return `${r.kind}: unknown direction ${r.direction}`;
  return SHAPES[r.kind] && !SHAPES[r.kind](r) ? `${r.kind}: ${r.frame} ${r.direction} ${r.unilateral ? 'one-way' : 'two-way'} is not allowed` : null;
}

/** The one host that is certain. Its pipe gives AXIAL and LATERAL. */
export function certainHost(support) {
  const sure = (support?.hostCandidates ?? []).filter((h) => CERTAIN.has(h?.confidence));
  if (sure.length > 1) refuse('SUPPORT_HOST_NOT_UNIQUE', `${support.id}: ${sure.length} hosts are marked as certain`);
  return sure[0] ?? null;
}

/** Every problem in a document: an empty list means it follows the contract. Header faults throw, as in readAxes. */
export function problems(doc) {
  const list = readAxes(doc).stated ? [] : ['header.axes is missing'];
  for (const s of doc.supports ?? []) {
    const rows = [s.restraint, ...(s.restraint?.additionalRestraints ?? [])];
    for (const r of rows) { const p = rowProblem(r); if (p) list.push(`${s.id}: ${p}`); }
    try { if (!certainHost(s) && rows.some((r) => r?.frame === 'PIPE')) list.push(`${s.id}: no certain host, so its direction is unknown`); } catch (e) { list.push(e.message); }
  }
  return list;
}
