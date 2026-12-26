import {componentOutsideDiameter} from '../../core/engineering/physical-dimensions.js';
import {resolveRestraint, restraintSchemaProblem} from '../../core/engineering/support-restraints.js';
import {SUPPORT_HOST_STATUS, inactiveSupportHost} from '../../core/engineering/support-host-state.js';
import {LINE_DIAGRAM_SYMBOL_OD_MM} from '../../core/view/visual-profile.js';
import {supportPipeOdMm} from '../../geometry/support-label-placement.js';
import {classifyComponentProtocol, compileComponentGraphicIR} from '../../vendor/graphic-mapping/components.js';
import {SUPPORT_GRAPHIC_PROTOCOL_SCHEMA, compileSupportGraphicIR} from '../../vendor/graphic-mapping/supports.js';
import {WORLD_UP_PRESETS} from '../../vendor/graphic-mapping/math.js';
import {valveOperatorDirection} from '../../core/engineering/valve-operator.js';

const worldUp = WORLD_UP_PRESETS.Z_UP;
const isPoint = p => p && [p.x, p.y, p.z].every(Number.isFinite);
const hasAxis = p => isPoint(p) && Math.hypot(p.x, p.y, p.z) > 0;
const distance = (a, b) => Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
const inline = new Set(['VALVE', 'FLANGE', 'REDUCER', 'TEE', 'OLET']);
const localKinds = new Set(['GUIDE', 'LINESTOP', 'LINE_STOP', 'LIMITSTOP', 'LIMIT_STOP']);

export function compileEditorFitting(comp, detailTier) {
  const g = comp.geometry || {}, attrs = comp.attributes || {};
  if (!isPoint(g.ep1) || !isPoint(g.ep2) || distance(g.ep1, g.ep2) < 0.001) return null;
  const input = {
    id: comp.id, type: comp.type, rawType: attrs['RAW-TYPE'] ?? comp.type,
    ep1: g.ep1, ep2: g.ep2, odMm: componentOutsideDiameter(comp), boreMm: g.bore,
    props: {
      ...g,
      skey: attrs.SKEY,
      endPrep: attrs['END-PREPARATION'] ?? attrs['END-CONNECTION'],
      operatorDir: String(comp.type).includes('VALVE') ? valveOperatorDirection(g) : g.fittingRadialReference ?? g.operatorDir,
      cpPointMm: g.cp,
      branchPointMm: g.bp,
      branchOdMm: g.branchOdMm ?? g.branchBore,
      smallOdMm: g.reducerSmallOdMm ?? g.outletBore,
    },
  };
  const classification = classifyComponentProtocol(input);
  if (!inline.has(classification.componentClass)) return null;
  // The protocol proxy does not model an authored saddle, eccentric axis, or
  // an outlet with a separate through-run. Keep the existing exact builders.
  if (g.equipmentJoint || g.equipmentJoints ||
      classification.componentClass === 'REDUCER' && (/ECC/i.test(comp.type) || g.reducerAxis) ||
      classification.componentClass === 'OLET' && g.bp) return null;
  const ir = compileComponentGraphicIR(input, {worldUp, detailTier});
  return ir.spanContinuity.ok ? ir : null;
}

/** @param {{lineDiagram?:boolean, coverMm?:number}} options `coverMm` is the insulation the marks have to clear */
export function compileEditorSupport(comp, {lineDiagram = false, coverMm = 0} = {}) {
  const g = comp.geometry || {}, attrs = comp.attributes || {};
  const origin = g.origin ?? g.supportCoord ?? g.ep1;
  if (!isPoint(origin)) return [];
  const status = attrs[SUPPORT_HOST_STATUS];
  const tangent = !inactiveSupportHost(status) && hasAxis(g.pipeAxis) &&
    (status === 'HOSTED' || comp.metadata?.attachment) ? g.pipeAxis : null;
  const offset = comp.metadata?.attachment?.offsetMm;
  const point = tangent && isPoint(offset) ?
    {x: origin.x - offset.x, y: origin.y - offset.y, z: origin.z - offset.z} : origin;
  const bare = supportPipeOdMm(comp);
  const odMm = lineDiagram ? LINE_DIAGRAM_SYMBOL_OD_MM : bare ? bare + 2 * coverMm : undefined;
  const graphicContext = {point, tangent, odMm, worldUp, ...(lineDiagram ? {supportScale: 0.5} : {})};
  const rows = comp.metadata?.restraints;
  if (Array.isArray(rows) && !rows.length) {
    const radius = Math.max(10, (odMm ?? 100) / 8);
    const centerMm = [origin.x, origin.y, origin.z];
    return [{
      schema: SUPPORT_GRAPHIC_PROTOCOL_SCHEMA, kind: 'SUPPORT', id: comp.id, centerMm, odMm,
      family: 'NO_RESTRAINTS', primitives: centerMm.map((_, index) => ({
        kind: 'axis_cue', role: 'SUPPORT_POSITION', colorRole: 'fitting',
        startMm: centerMm.map((c, i) => i === index ? c - radius : c),
        endMm: centerMm.map((c, i) => i === index ? c + radius : c),
      })),
    }];
  }
  if (!Array.isArray(rows)) {
    const family = attrs['SUPPORT-KIND'] ?? attrs.SUPPORT_KIND ?? attrs.SUBTYPE;
    if (!family) return [];
    const directionIssue = localKinds.has(String(family).toUpperCase()) && !tangent ? 'HOST_UNRESOLVED' : null;
    return [compileSupportGraphicIR({id: comp.id, family, attrs, directionIssue}, graphicContext)];
  }
  const occupiedDirs = rows.some(row => row?.kind === 'REST' && !restraintSchemaProblem(row)) ? [[0, 0, -1]] : [];
  return rows.map((row, slotIndex) => {
    const resolved = resolveRestraint(row, tangent);
    const held = resolved.resolvedAxes ?? (resolved.resolvedAxis ? [resolved.resolvedAxis] : null);
    const kind = typeof row?.kind === 'string' ? row.kind.toUpperCase() : '';
    const mismatch = restraintSchemaProblem(row);
    const legacyGuide = kind === 'GUIDE' && row.frame === 'PIPE' && held;
    const directionIssue = row?.frame === 'PIPE' && !tangent ? 'HOST_UNRESOLVED' :
      (mismatch && !legacyGuide) || resolved.directionWarning ? 'DIRECTION_UNRESOLVED' : null;
    let family = kind === 'REST' && row.unilateral === false ? 'HOLDDOWN' : kind;
    if (['LIMITSTOP', 'LIMIT_STOP'].includes(kind) && held) {
      if (row.unilateral) family = 'RESTRAINT';
      else if (row.direction?.startsWith('LATERAL')) family = 'GUIDE';
    }
    return compileSupportGraphicIR({
      id: comp.id, family, gapMm: row?.gap, heldDirections: held,
      unilateral: row?.unilateral, springResolved: row?.springRateNPerMm > 0 || row?.stiffness > 0,
      directionIssue,
    }, {...graphicContext, slotIndex, occupiedDirs, hasHost: !!tangent});
  });
}
