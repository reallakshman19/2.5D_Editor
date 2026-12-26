import {STEEL_MEMBER,steelProjection} from '../core/engineering/steel-member.js';
import {samplePathGuide} from '../geometry/engineering-path-guide.js';
import {sampleClosedPlanarGuide} from '../geometry/engineering-planar-guide.js';
import {sampleConicGuide} from '../geometry/engineering-conic-guide.js';
import {projectEquipmentJoints} from '../core/engineering/equipment-joint-projection.js';
import {projectDimensionGuides} from '../core/engineering/associative-dimension.js';
import {hostOutletProjection} from '../core/engineering/catalogue-branch-outlet.js';
import {routeInputPoint,elevationUnresolved,elevationSummary} from './route-elevation.js';
import {circularBend,bendDimensions} from '../core/engineering/circular-bend.js';
import {physicalGeometryFields} from '../core/engineering/physical-dimensions.js';
import {recordPosition} from './fixed-collection-change.js';
import {cachedRouteMetrics} from './incremental-route-metrics.js';
import {resolvePipeAttachment,createAttachmentLookup} from '../core/engineering/pipe-attachments.js';
import {SUPPORT_HOST_STATUS,supportHostStatus} from '../core/engineering/support-host-state.js';
import {engineeringAttributes,inheritOccurrenceRating,occurrenceCustom} from '../core/engineering/engineering-properties.js';
import {fittingPlacementDimensions} from '../core/engineering/fitting-placement-dimensions.js';
import {authoredPipeSpecificationValues} from '../core/engineering/connected-pipe-specification.js';
import { createRouteNode, createRouteSegment } from './route-contract.js';
import { applyDelta, clonePoint, normalizeAxisDelta, normalizePoint, pointsEqual } from './coordinate-normalizer.js';
import { classifySegmentOrientation, routeNodeIndex, routeMetrics } from './route-metrics.js';

export const uid = (prefix) => globalThis.crypto?.randomUUID?.() || `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
export const clone = (value) => (typeof structuredClone === 'function' ? structuredClone(value) : JSON.parse(JSON.stringify(value)));
export {npsToDn,nominalSizeToDn} from '../core/engineering/nominal-size.js';
import {nominalDn,nominalSizeToDn,nominalOutsideDiameterMm} from '../core/engineering/nominal-size.js';
export function parseBore(spec = {}) {
  const candidate = spec.bore ?? spec.size ?? spec.nominalSize ?? 100;
  const nominal = nominalSizeToDn(candidate);
  if (nominal !== null) return nominal;
  const match = String(candidate).match(/-?\d+(?:\.\d+)?/);
  const num = match ? Number(match[0]) : Number(candidate);
  return Number.isFinite(num) ? Math.max(num, 25) : 100;
}
export const getRouteIndex = (state, routeId) => recordPosition(state.model?.routes || [],routeId);
export function getRouteOrThrow(state, routeId) {
  const index = getRouteIndex(state, routeId || state.selection?.activeRouteId);
  if (index < 0) throw new Error(`Route not found: ${routeId || state.selection?.activeRouteId || 'unknown'}`);
  return { index, route: state.model.routes[index] };
}
export function buildDiagnostics(state, routeId, commandType) {
  if(state.diagnostics?.deferMetrics)return {...state.diagnostics,metrics:{...state.diagnostics.metrics,lastRouteId:routeId||null,lastCommandType:commandType}};
  const perRoute = (state.model.routes || []).map(cachedRouteMetrics);
  const metrics = {routeCount:perRoute.length,totalLength:0,verticalLength:0,horizontalLength:0,spatialLength:0,perRoute};
  for(const m of perRoute) for(const k of ['totalLength','verticalLength','horizontalLength','spatialLength']) metrics[k]+=m[k];
  return { traces: [...(state.diagnostics?.traces || [])], metrics: { ...(state.diagnostics?.metrics || {}), routes: metrics, lastRouteId: routeId || null, lastCommandType: commandType } };
}
export function patchStateWithRoute(state, nextRoutes, routeId, commandType, extra = {}) {
  return {
    model: { ...(state.model || {}), routes: nextRoutes, components: extra.modelComponents ?? state.model?.components ?? [] },
    selection: { ...(state.selection || {}), activeRouteId: routeId || state.selection?.activeRouteId || null, ids: routeId ? [routeId] : (state.selection?.ids || []) },
    diagnostics: buildDiagnostics({ ...state, model: { ...(state.model || {}), routes: nextRoutes } }, routeId, commandType),
  };
}
export function resolveTargetPoint(route, payload = {}, fromNode = null) {
  const lastNode = fromNode||route.nodes[route.nodes.length - 1];
  if (!lastNode) throw new Error('Route has no nodes');
  if (payload.to && typeof payload.to === 'object') return routeInputPoint(payload.to,lastNode);
  if (payload.absolute && typeof payload.absolute === 'object') return routeInputPoint(payload.absolute,lastNode);
  if (['x', 'y', 'z'].some((key) => payload[key] != null) && payload.useAbsolute === true) return routeInputPoint({ x: payload.x, y: payload.y, z: payload.z },lastNode);
  return {...applyDelta(lastNode, normalizeAxisDelta({ dx: payload.dx, dy: payload.dy, dz: payload.dz })),...(elevationUnresolved(lastNode)?{elevationBasis:'UNRESOLVED'}:{})};
}
const midpoint = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2 });
const directionVector = (a, b) => ({ x: b.x - a.x, y: b.y - a.y, z: b.z - a.z });
const crossMagnitude = (u, v) => Math.sqrt((u.y * v.z - u.z * v.y) ** 2 + (u.z * v.x - u.x * v.z) ** 2 + (u.x * v.y - u.y * v.x) ** 2);
function calculateBendAngle(a, b, c) {
  const u = directionVector(a, b), v = directionVector(b, c);
  const magU = Math.sqrt(u.x * u.x + u.y * u.y + u.z * u.z), magV = Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z);
  if (magU <= 0.001 || magV <= 0.001) return 0;
  const cosTheta = Math.max(-1, Math.min(1, (u.x * v.x + u.y * v.y + u.z * v.z) / (magU * magV)));
  let angleDeg = Math.acos(cosTheta) * (180 / Math.PI);
  if (Math.abs(angleDeg - 90) < 1) angleDeg = 90;
  else if (Math.abs(angleDeg - 45) < 1) angleDeg = 45;
  return angleDeg;
}
const calculateBendTrim = (length, angleDeg) => (angleDeg <= 0 || angleDeg >= 180 ? length : length * Math.tan((angleDeg * Math.PI / 180) / 2));
function orthogonalElbowControl(prevNode, cornerNode, nextNode, length = null, centerToEnd = null) {
  const inVec = directionVector(prevNode, cornerNode), outVec = directionVector(cornerNode, nextNode);
  const inMag = Math.sqrt(inVec.x ** 2 + inVec.y ** 2 + inVec.z ** 2) || 1, outMag = Math.sqrt(outVec.x ** 2 + outVec.y ** 2 + outVec.z ** 2) || 1;
  const requested=Number(centerToEnd)>0?Number(centerToEnd):calculateBendTrim(Number.isFinite(Number(length)) && Number(length) > 0 ? Number(length) : 250, calculateBendAngle(prevNode, cornerNode, nextNode));
  const trim=Math.min(inMag,outMag,requested);
  return {
    ep1: { x: cornerNode.x - (inVec.x / inMag) * trim, y: cornerNode.y - (inVec.y / inMag) * trim, z: cornerNode.z - (inVec.z / inMag) * trim },
    cp: clonePoint(cornerNode),
    ep2: { x: cornerNode.x + (outVec.x / outMag) * trim, y: cornerNode.y + (outVec.y / outMag) * trim, z: cornerNode.z + (outVec.z / outMag) * trim },
  };
}
export const ensureRouteFlags = (route) => { route.convertedBendNodes ||= []; route.convertedTeeNodes ||= []; return route; };
export const isSamePoint = (a, b, eps = 0.001) => !!a && !!b && Math.abs(a.x - b.x) <= eps && Math.abs(a.y - b.y) <= eps && Math.abs(a.z - b.z) <= eps;
export function isTurnBetween(nodeIndex, prevSeg, nextSeg, eps = 0.001) {
  if (!prevSeg || !nextSeg || prevSeg.kind === STEEL_MEMBER || nextSeg.kind === STEEL_MEMBER) return false; // steel never forms a pipe elbow
  const a = nodeIndex[prevSeg.from], b = nodeIndex[prevSeg.to], c = nodeIndex[nextSeg.to];
  if (!a || !b || !c) return false;
  const u = directionVector(a, b), v = directionVector(b, c);
  const magU = Math.sqrt(u.x * u.x + u.y * u.y + u.z * u.z), magV = Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z);
  return magU > eps && magV > eps && crossMagnitude(u, v) > eps;
}
const findPrevNextSegments = (route, nodeId) => ({ prevSeg: (route.segments || []).find((seg) => seg.to === nodeId) || null, nextSeg: (route.segments || []).find((seg) => seg.from === nodeId) || null });
export function routeBendCandidate(route, preferredNodeId = null) {
  const nodeIndex = routeNodeIndex(route);
  const candidates = preferredNodeId ? (route.nodes || []).filter((node) => node.id === preferredNodeId) : (route.nodes || []).slice(1, -1);
  for (const node of candidates) {
    if ((route.convertedBendNodes || []).includes(node.id)) continue;
    const { prevSeg, nextSeg } = findPrevNextSegments(route, node.id);
    if (!prevSeg || !nextSeg || !isTurnBetween(nodeIndex, prevSeg, nextSeg)) continue;
    return { routeId: route.id, nodeId: node.id, cornerPoint: clonePoint(node), prevSegId: prevSeg.id, nextSegId: nextSeg.id, prevSeg, nextSeg, size: route.spec?.size || route.spec?.nominalSize || '', rating: route.spec?.rating || '', angle: calculateBendAngle(nodeIndex[prevSeg.from], nodeIndex[prevSeg.to], nodeIndex[nextSeg.to]) };
  }
  return null;
}
export function isPointOnSegment(p, a, b, eps = 0.001) {
  const u = directionVector(a, b), v = directionVector(a, p), length = Math.sqrt(u.x * u.x + u.y * u.y + u.z * u.z);
  if (length <= eps) return isSamePoint(p, a, eps);
  const along = (u.x * v.x + u.y * v.y + u.z * v.z) / length;
  return crossMagnitude(u, v) / length <= eps && along >= -eps && along <= length + eps;
}
export const isSteel = (route) => (route?.segments || []).some((seg) => seg.kind === STEEL_MEMBER);
/** What a tee needs to know where a pipe of another run meets this one: at one of its points, or within the pipe `split`. */
export function teeCandidate(route, other, branchSeg, { node = null, point, prevSeg = null, nextSeg = null, split = null, nodeIndex }) {
  const size = (r, s) => s?.properties?.size ?? r.spec?.size ?? '', runSize = size(route, prevSeg || nextSeg || split), branchSize = size(other, branchSeg) || runSize;
  const same = String(branchSize) === String(runSize) || nominalDn(runSize) !== null && nominalDn(runSize) === nominalDn(branchSize);
  return { routeId: route.id, nodeId: node?.id ?? null, ...(split ? { intersectedSegment: split } : {}), branchRouteId: other.id, point: clonePoint(point), runSize, branchSize, rating: route.spec?.rating || other.spec?.rating || '', subtype: same ? 'EQUAL' : 'REDUCING', prevSeg, nextSeg, branchSeg, nodeIndex, isMidSegmentSplit: Boolean(split) };
}
export function routeTeeCandidate(routes, targetRoute, preferredNodeId = null) {
  const nodes = preferredNodeId ? (targetRoute.nodes || []).filter((node) => node.id === preferredNodeId) : (targetRoute.nodes || []);
  // A pipe tee joins pipes: steel is neither the run nor the branch.
  if (isSteel(targetRoute)) return null;
  routes = (routes || []).filter((route) => !isSteel(route));
  const targetNodeIndex = routeNodeIndex(targetRoute);
  for (const node of nodes) {
    if ((targetRoute.convertedTeeNodes || []).includes(node.id)) continue;
    const { prevSeg, nextSeg } = findPrevNextSegments(targetRoute, node.id);
    for (const otherRoute of routes || []) {
      if (!otherRoute || otherRoute.id === targetRoute.id) continue;
      const otherNode = (otherRoute.nodes || []).find((item) => isSamePoint(item, node));
      if (!otherNode) continue;
      const otherSeg = (otherRoute.segments || []).find((seg) => seg.from === otherNode.id || seg.to === otherNode.id) || null;
      if (!otherSeg || (!prevSeg && !nextSeg)) continue;
      return teeCandidate(targetRoute, otherRoute, otherSeg, { node, point: node, prevSeg, nextSeg, nodeIndex: targetNodeIndex });
    }
  }
  for (const seg of targetRoute.segments || []) {
    const a = targetNodeIndex[seg.from], b = targetNodeIndex[seg.to];
    if (!a || !b) continue;
    for (const otherRoute of routes || []) for (const otherNode of otherRoute?.nodes || []) {
      if (!otherRoute || otherRoute.id === targetRoute.id || !isPointOnSegment(otherNode, a, b)) continue;
      const otherSeg = (otherRoute.segments || []).find((s) => s.from === otherNode.id || s.to === otherNode.id) || null;
      if (otherSeg) return teeCandidate(targetRoute, otherRoute, otherSeg, { point: otherNode, split: seg, nodeIndex: targetNodeIndex });
    }
  }
  return null;
}
export function buildAutoBendPayload(route, candidate, resolved = {}, payload = {}) {
  const nodeIndex = routeNodeIndex(route), prevSeg = (route.segments || []).find((seg) => seg.id === candidate.prevSegId) || candidate.prevSeg, nextSeg = (route.segments || []).find((seg) => seg.id === candidate.nextSegId) || candidate.nextSeg;
  const prevNode = clonePoint(nodeIndex[prevSeg.from]), cornerNode = clonePoint(nodeIndex[prevSeg.to]), nextNode = clonePoint(nodeIndex[nextSeg.to]);
  const elbow = circularBend(prevNode,cornerNode,nextNode,bendDimensions(resolved,payload));if(elbow.warning)throw Error(elbow.warning);
  return { id: `route:${route.id}:auto-bend:${candidate.nodeId}`, routeId: route.id, component: 'ELBOW', ...physicalGeometryFields({...resolved,...payload}), point: cornerNode, origin: cornerNode, ep1: elbow.ep1, ep2: elbow.ep2, cp: elbow.cp, subtype: resolved.subtype || payload.subtype || payload.radiusType || 'LR', size: resolved.size || payload.size || route.spec?.size || '', rating: resolved.rating || payload.rating || route.spec?.rating || '', angle:elbow.angle,length:elbow.centerToEnd,radiusMm:elbow.radiusMm,arcLengthMm:elbow.arcLengthMm, weight: resolved.weight || payload.weight || '', provenance: payload.provenance || 'manual', matchKey: payload.matchKey || '', catalogueRecordId:resolved.id||null,catalogueSource:resolved.source||null,datasetVersion:resolved.datasetVersion||null,pipelineRef: route.spec?.pipelineRef || route.spec?.pipeline || 'ROUTE-AUTHORED' };
}
export function buildAutoTeePayload(routes, route, candidate, resolved = {}, payload = {}) {
  const nodeIndex = routeNodeIndex(route), point = clonePoint(nodeIndex[candidate.nodeId]), runLen = Number(resolved.runCenterToEnd || payload.runCenterToEnd || resolved.length || payload.length || 0), branchLen = Number(resolved.branchCenterToEnd || payload.branchCenterToEnd || payload.branchLength || resolved.branchLength || runLen);
  let runFrom = clonePoint(point), runTo = clonePoint(point), bp = clonePoint(point);
  if (candidate.prevSeg) {
    const origFrom = clonePoint(nodeIndex[candidate.prevSeg.from]);
    const inVec = directionVector(origFrom, point), inMag = Math.sqrt(inVec.x ** 2 + inVec.y ** 2 + inVec.z ** 2) || 1, trim = Math.min(inMag, runLen);
    runFrom = { x: point.x - (inVec.x / inMag) * trim, y: point.y - (inVec.y / inMag) * trim, z: point.z - (inVec.z / inMag) * trim };
  }
  if (candidate.nextSeg) {
    const origTo = clonePoint(nodeIndex[candidate.nextSeg.to]);
    const outVec = directionVector(point, origTo), outMag = Math.sqrt(outVec.x ** 2 + outVec.y ** 2 + outVec.z ** 2) || 1, trim = Math.min(outMag, runLen);
    runTo = { x: point.x + (outVec.x / outMag) * trim, y: point.y + (outVec.y / outMag) * trim, z: point.z + (outVec.z / outMag) * trim };
  }
  const branchRoute = (routes || []).find((item) => item.id === candidate.branchRouteId) || null;
  const otherNode = branchRoute ? (branchRoute.nodes || []).find((item) => isSamePoint(item, point)) : null;
  const otherSeg = candidate.branchSeg || (branchRoute?.segments || []).find((seg) => seg.from === otherNode?.id || seg.to === otherNode?.id);
  if (otherSeg && otherNode) {
    const branchNodeIndex = routeNodeIndex(branchRoute), otherEndId = otherSeg.from === otherNode.id ? otherSeg.to : otherSeg.from, otherEndNode = clonePoint(branchNodeIndex[otherEndId]);
    const brVec = directionVector(point, otherEndNode), brMag = Math.sqrt(brVec.x ** 2 + brVec.y ** 2 + brVec.z ** 2) || 1, brTrim = Math.min(brMag, branchLen);
    bp = { x: point.x + (brVec.x / brMag) * brTrim, y: point.y + (brVec.y / brMag) * brTrim, z: point.z + (brVec.z / brMag) * brTrim };
  }
  // The catalogue gives no diameter for the branch of a tee. On an equal tee it is that of the run, else the pipe at its
  // end has it, or the table of nominal sizes.
  let branchEnd = {};
  if (resolved.id && !(resolved.branchOdMm > 0) && otherSeg) {
    const { odMm, wallThicknessMm } = segmentSpecificationProjection(branchRoute.spec, otherSeg.properties).physical;
    const [branchOdSource, branchOdMm] = [['RUN_OF_EQUAL_TEE', candidate.subtype === 'EQUAL' && resolved.odMm], ['BRANCH_PIPE', odMm], ['NPS_TABLE', nominalOutsideDiameterMm('DN ' + nominalDn(candidate.branchSize))]].find((row) => row[1] > 0) || [];
    if (branchOdMm) branchEnd = { branchOdMm, branchOdSource, ...(wallThicknessMm > 0 ? { branchWallThicknessMm: wallThicknessMm } : {}) };
  }
  return { id: `route:${route.id}:auto-tee:${candidate.nodeId}`, routeId: route.id, component: 'TEE', ...physicalGeometryFields({...resolved,...branchEnd,...payload}), branchOdSource: branchEnd.branchOdSource, point, origin: point, ep1: runFrom, ep2: runTo, cp:point, bp, subtype: resolved.subtype || payload.subtype || candidate.subtype || 'EQUAL', size: resolved.size || payload.size || candidate.runSize || route.spec?.size || '', branchSize: resolved.branchSize || payload.branchSize || candidate.branchSize || '', rating: resolved.rating || payload.rating || candidate.rating || route.spec?.rating || '', length: resolved.runCenterToEnd || resolved.length || payload.length || '', branchLength: resolved.branchCenterToEnd || payload.branchLength || '', weight: resolved.weight || payload.weight || '', provenance: payload.provenance || 'manual', matchKey: payload.matchKey || '', catalogueRecordId:resolved.id||null,catalogueSource:resolved.source||null,datasetVersion:resolved.datasetVersion||null,pipelineRef: route.spec?.pipelineRef || route.spec?.pipeline || 'ROUTE-AUTHORED', branchRouteId: candidate.branchRouteId || '' };
}
const firstValue = (...values) => values.find((value) => value !== undefined && value !== null && value !== '') ?? '';
function normalizeInlineAttributes(payload, routeId, spec) {
  const componentKind = payload.component || payload.type || 'COMPONENT';
  const type = firstValue(payload.flangeType, payload.supportType, payload.kind, payload.type, payload.subtype);
  const rating = firstValue(payload.rating, payload.class, payload.className);
  const routeRef = firstValue(payload.route, routeId);
  const name = firstValue(payload.name, payload.supportName, payload.id);
  const supportKind = firstValue(payload.kind, payload.supportType);
  const segment = firstValue(payload.segment, payload.segmentId);
  return {
    SOURCE: 'route-engine-inline',
    ROUTE_ID: routeId || '',
    ROUTE: routeRef,
    SUBTYPE: payload.subtype || type || '',
    TYPE: type || componentKind,
    CLASS: rating,
    RATING: rating,
    SIZE: payload.size || '',
    FACING: payload.facing || '',
    ENDTYPE: payload.endType || '',
    LENGTH: payload.length || '',
    BRANCH_LENGTH: payload.branchLength || '',
    WEIGHT: payload.weight || '',
    PROVENANCE: payload.provenance || 'manual',
    ANGLE: payload.angle || '',
    MATCHKEY: payload.matchKey || '',
    'CATALOGUE-RECORD-ID':payload.catalogueRecordId||'', 'CATALOGUE-SOURCE':payload.catalogueSource||'', 'CATALOGUE-VERSION':payload.datasetVersion||'', 'CATALOGUE-REVISION':payload.revision||'', 'CATALOGUE-OVERRIDES':Object.keys(payload.catalogueOverrides||{}).length?JSON.stringify(payload.catalogueOverrides):'', 'CATALOGUE-FIELD-SOURCES':Object.keys(payload.catalogueFieldSources||{}).length?JSON.stringify(payload.catalogueFieldSources):'',
    BRANCH_SIZE: payload.branchSize || '',
    BRANCH_ROUTE_ID: payload.branchRouteId || '',
    NAME: name,
    KIND: supportKind,
    SEGMENT: segment,
    ATTACH: firstValue(payload.attach, payload.attachment),
    'PIPELINE-REFERENCE': payload.pipeline || payload.pipelineRef || spec?.pipeline || spec?.pipelineRef || 'ROUTE-AUTHORED',
  };
}
export function normalizeInlineComponent(payload = {}, state) {
  const routeId = payload.routeId || state.selection?.activeRouteId || null;
  let point = normalizePoint(payload.point || payload.origin || { x: 0, y: 0, z: 0 });
  const route = routeId ? (state.model?.routes || []).find((item) => item.id === routeId) : null;
  if (route?.nodes?.length && (!payload.point && !payload.origin)) point = clonePoint(route.nodes[route.nodes.length - 1]);
  const componentKind = payload.component || payload.type || 'COMPONENT';
  return {
    id: payload.id || uid('inline-comp'),
    type: componentKind,
    label: `${componentKind} ${payload.id || ''}`.trim(),
    geometry: {
      origin: point,
      ep1: payload.ep1 ? normalizePoint(payload.ep1) : null,
      ep2: payload.ep2 ? normalizePoint(payload.ep2) : null,
      cp: payload.cp ? normalizePoint(payload.cp) : null,
      bp: payload.bp ? normalizePoint(payload.bp) : null,
      bore: parseBore(payload),...physicalGeometryFields({...route?.spec,...payload,custom:{...route?.spec?.custom,...payload.custom}}),
      size: null,
    },
    attributes: {...normalizeInlineAttributes(payload, routeId, route?.spec),...engineeringAttributes({},payload)},
    metadata: { source: payload, squareText: null, squarePos: null, circleText: null, circleCoord: null, warnings: [] },
  };
}
export function segmentSpecificationProjection(spec,properties){
 const values=authoredPipeSpecificationValues(spec,properties),attributes=engineeringAttributes(spec,properties);
 if(values.odMm===null)for(const key of ['odMm','OD_MM','OUTSIDE-DIAMETER'])delete attributes[key];
 return {bore:parseBore(values),physical:physicalGeometryFields(values),attributes};
}
export function routeSegmentToComponent(route, segment, nodeIndex,immutable=null) {
  const ep1 = immutable?.point(nodeIndex[segment.from])||clonePoint(nodeIndex[segment.from]), ep2 = immutable?.point(nodeIndex[segment.to])||clonePoint(nodeIndex[segment.to]), projected=immutable?.specification?.(route.spec,segment.properties)||segmentSpecificationProjection(route.spec,segment.properties),{bore:projectedBore,physical,attributes}=projected,currentSize=segment.properties?.size??route.spec?.size??null,sourceSizeChanged=segment.uxmlSourceSize!==undefined&&(currentSize!==segment.uxmlSourceSize||(physical.odMm??null)!==segment.uxmlSourceOdMm),steel=segment.kind===STEEL_MEMBER?steelProjection(attributes):null,bore=steel?null:segment.uxmlImported?(sourceSizeChanged?physical.odMm??null:segment.properties?.bore??null):projectedBore;
  const outlets=hostOutletProjection(route,segment),joints=outlets.map(x=>x.joint),penetration=joints.length?{equipmentJoints:joints}:{};
  return { id: `route:${route.id}:seg:${segment.id}`, type: segment.kind || 'PIPE', label: `${segment.kind || 'PIPE'} ${segment.id}`, geometry: { origin: midpoint(ep1, ep2), ep1, ep2, cp: null, bp: null, bore, ...physical,...penetration,...(physical.reducerAxis?{reducerAxis:{...physical.reducerAxis}}:{}),...(physical.fittingRadialReference?{fittingRadialReference:{...physical.fittingRadialReference}}:{}),...(physical.supportPlateNormal?{supportPlateNormal:{...physical.supportPlateNormal}}:{}),...(physical.supportPlateLengthDirection?{supportPlateLengthDirection:{...physical.supportPlateLengthDirection}}:{}),size: null }, attributes: { ...attributes, ...steel?.attributes, ...(elevationSummary(nodeIndex[segment.from],nodeIndex[segment.to])?{'ENGINEERING-ELEVATION-STATUS':'UNRESOLVED'}:{}), SOURCE: 'route-engine', ROUTE_ID: route.id, SEGMENT_ID: segment.id, ORIENTATION: segment.orientation || classifySegmentOrientation(ep1, ep2), 'PIPELINE-REFERENCE': route.spec?.pipeline || route.spec?.pipelineRef || 'ROUTE-AUTHORED' }, metadata: { source: { routeId: route.id, segmentId: segment.id,...(segment.nativeSource?{nativeSource:segment.nativeSource}:{}) }, squareText: null, squarePos: null, circleText: null, circleCoord: null, warnings: steel?.warnings.length?steel.warnings:immutable?.warnings||[] } };
}
// Physical export only when radius is explicitly authored and every trim is
// compatible with current spans. The renderer's 250 mm preview is not data.
function elbowTangentTrims(route,nodeIndex,protectedNodes=new Set()){
  const start=new Map(),end=new Map(),bends=new Map(),segs=route.segments||[],converted=new Set([...(route.convertedBendNodes||[]),...(route.convertedTeeNodes||[])]),occupied=new Set(),degree=new Map();
  for(const s of segs)for(const n of [s.from,s.to])degree.set(n,(degree.get(n)||0)+1);
  for(const e of route.engineering||[]){if(e.anchor?.segmentId)occupied.add(e.anchor.segmentId);for(const n of Object.values(e.ports||{}))protectedNodes.add(n);}
  const radius=Number(route.spec?.bendRadiusMm);if(!(radius>0&&Number.isFinite(radius)))return {start,end,bends};
  const candidates=[];
  for(let i=1;i<segs.length;i++){
    const prev=segs[i-1],next=segs[i],node=prev.to;
    if(prev.kind!=='PIPE'||next.kind!=='PIPE'||node!==next.from||converted.has(node)||degree.get(node)!==2||protectedNodes.has(node)||nodeIndex[node]?.fixed||nodeIndex[node]?.locked||occupied.has(prev.id)||occupied.has(next.id)||!isTurnBetween(nodeIndex,prev,next))continue;
    const [a,b]=[prev,next].map(s=>segmentSpecificationProjection(route.spec,s.properties)),x=a.physical,y=b.physical;
    if(a.bore!==b.bore||!(x.odMm>0&&x.wallThicknessMm>0&&x.odMm>2*x.wallThicknessMm)||x.odMm!==y.odMm||x.wallThicknessMm!==y.wallThicknessMm)continue;
    const points=[nodeIndex[prev.from],nodeIndex[node],nodeIndex[next.to]];
    if(points.some(elevationUnresolved))continue;
    const bend=circularBend(...points,{radiusMm:radius,odMm:x.odMm});if(!bend.warning)candidates.push({prev,next,node,bend});
  }
  const starts=new Map(candidates.map(c=>[c.next.id,c])),ends=new Map(candidates.map(c=>[c.prev.id,c])),bad=new Set();
  for(const s of segs){const a=starts.get(s.id),b=ends.get(s.id);if(a&&b){const p=nodeIndex[s.from],q=nodeIndex[s.to],length=Math.hypot(q.x-p.x,q.y-p.y,q.z-p.z);if(a.bend.centerToEnd+b.bend.centerToEnd>=length-1e-6){bad.add(a.node);bad.add(b.node);}}}
  for(const c of candidates)if(!bad.has(c.node)){end.set(c.prev.id,c.bend.ep1);start.set(c.next.id,c.bend.ep2);bends.set(c.node,c.bend);}
  return {start,end,bends};
}
function trimmedAtElbows(c,ep1,ep2){
  if(!ep1&&!ep2||!c?.geometry)return c;
  const a=ep1?clonePoint(ep1):c.geometry.ep1,b=ep2?clonePoint(ep2):c.geometry.ep2;
  return {...c,geometry:{...c.geometry,ep1:a,ep2:b,origin:midpoint(a,b)},attributes:{...c.attributes,'TRIMMED-AT-ELBOW':[ep1?'START':null,ep2?'END':null].filter(Boolean).join(',')}};
}
export function routeCornerToElbow(route, prevSeg, nextSeg, nodeIndex, {withSection=false,authoredBend=null}={}) {
  const prevNode = clonePoint(nodeIndex[prevSeg.from]), cornerNode = clonePoint(nodeIndex[prevSeg.to]), nextNode = clonePoint(nodeIndex[nextSeg.to]), elbow = authoredBend||orthogonalElbowControl(prevNode, cornerNode, nextNode);
  // WT-01 SP-01: the elbow carries its bend radius and angle and run ports at its corner
  // node, so the export can wire it between the two pipes. Its section (OD, wall) is set
  // only for the export, where the pipes stop at the tangent points: in the live model the
  // pipes run to the corner and a schematic corner must carry no physical diameter, or
  // quantities would count the bend steel twice.
  const angleDeg=authoredBend?.angle??calculateBendAngle(prevNode,cornerNode,nextNode),half=Math.tan(angleDeg*Math.PI/360),trim=Math.hypot(elbow.ep1.x-cornerNode.x,elbow.ep1.y-cornerNode.y,elbow.ep1.z-cornerNode.z);
  // WT-01 SP-04: the elbow takes the size of the spans around it (the smaller if they differ),
  // not the route size, which after a reducer is the large end.
  const spans=[segmentSpecificationProjection(route.spec,prevSeg.properties),segmentSpecificationProjection(route.spec,nextSeg.properties)],local=spans[1].bore<spans[0].bore?spans[1]:spans[0],sizeWarnings=spans[0].bore!==spans[1].bore?['Elbow between different sizes ('+spans[0].bore+' / '+spans[1].bore+')']:[];
  const {physical,attributes:spanAttributes}=local,bendRadiusMm=authoredBend?.radiusMm??(half>0&&angleDeg<180?Math.round(trim/half*1000)/1000:null);
  return { id: `route:${route.id}:elbow:${prevSeg.id}:${nextSeg.id}`, type: 'ELBOW', label: `ELBOW ${route.id}`, geometry: { origin: clonePoint(cornerNode), ep1: elbow.ep1, ep2: elbow.ep2, cp: elbow.cp, bp: null, bore: local.bore, ...(withSection&&physical.odMm>0?{odMm:physical.odMm}:{}), ...(withSection&&physical.wallThicknessMm>0?{wallThicknessMm:physical.wallThicknessMm}:{}), ...(bendRadiusMm?{bendRadiusMm}:{}), size: null }, attributes: { ...engineeringAttributes(route.spec), ...(spanAttributes?.SIZE?{SIZE:spanAttributes.SIZE}:{}), ...(angleDeg>0?{ANGLE:String(Math.round(angleDeg*1000)/1000)}:{}), ...(bendRadiusMm?{'BEND-RADIUS-MM':String(bendRadiusMm)}:{}),'ENGINEERING-BEND-BASIS':withSection?'EXPLICIT_ROUTE_RADIUS':'VISUAL_CORNER_ONLY', ...([nodeIndex[prevSeg.from],nodeIndex[prevSeg.to],nodeIndex[nextSeg.to]].some(elevationUnresolved)?{'ENGINEERING-ELEVATION-STATUS':'UNRESOLVED'}:{}), SOURCE: 'route-engine', ROUTE_ID: route.id, PREV_SEGMENT_ID: prevSeg.id, NEXT_SEGMENT_ID: nextSeg.id, 'PIPELINE-REFERENCE': route.spec?.pipeline || route.spec?.pipelineRef || 'ROUTE-AUTHORED' }, metadata: { source: { routeId: route.id, nodeId: prevSeg.to, ...(Number(route.spec?.bendRadiusMm)>0?{bendRadiusMm:Number(route.spec.bendRadiusMm)}:{}) }, ...(withSection?{ports:{runIn:prevSeg.to,runOut:nextSeg.from},cornerOf:{routeId:route.id,nodeId:prevSeg.to,prev:prevSeg.id,next:nextSeg.id}}:{}), squareText: null, squarePos: null, circleText: null, circleCoord: null, warnings: sizeWarnings } };
}
function teeRunSpec(route,record){
  if(!/TEE/.test(record?.type)||record.payload?.size||record.properties?.size)return null;
  const ports=record.ports||{},host=(route.segments||[]).find(s=>s.to===ports.runIn)||(route.segments||[]).find(s=>s.from===ports.runOut);
  if(!host?.properties?.size||parseBore({...route.spec,...host.properties})===parseBore(route.spec))return null;
  return {...route.spec,...host.properties,custom:{...route.spec?.custom,...host.properties?.custom}};
}
// WT-01 SP-03: a tee with a branch size but no catalogue record still has a known branch
// OD (ASME B36.10M by NPS), so TopoFix can mate its branch port and the export carries a
// branch bore. Typed or catalogue values always win. The run size is left alone: it
// depends on the host span after any reducer (SP-04).
function teeNominalSections(comp,values){
  const g=comp.geometry||={},branchSize=values.branchSize??values.custom?.branchSize;
  if(!(g.branchOdMm>0)&&branchSize){const od=nominalOutsideDiameterMm(branchSize);if(od){g.branchOdMm=od;comp.attributes['BRANCH-OD-SOURCE']='NPS_TABLE';}}
  if(!(g.branchBore>0)&&branchSize){const dn=nominalSizeToDn(branchSize);if(dn)g.branchBore=dn;}
}
export function routeAttachmentToComponent(route,record,attachmentLookup){
  // WT-01 SP-04: a tee without its own size takes its run size (and section) from the span
  // it sits in, not from the route: after a reducer the route size is the large end.
  const spec=teeRunSpec(route,record)||route.spec;
  const lookup=attachmentLookup||createAttachmentLookup(route),g=resolvePipeAttachment(route,record,lookup),host=record.anchor&&lookup.segments.get(record.anchor.segmentId),datumNodes=record.ports?Object.values(record.ports).map(id=>lookup.nodes.get(id)):host?[lookup.nodes.get(host.from),lookup.nodes.get(host.to)]:[record.lastPoint],p={...spec,...record.payload,...record.properties,custom:occurrenceCustom(spec,{...record.payload,...record.properties,custom:{...record.payload?.custom,...record.properties?.custom}},false),point:g.origin,ep1:g.ep1,ep2:g.ep2,cp:g.cp,bp:g.bp,routeId:route.id};
  if(!Object.hasOwn(record.payload||{},'dryMassKg')&&!Object.hasOwn(record.properties||{},'dryMassKg'))delete p.dryMassKg;
  const comp=normalizeInlineComponent(p,{model:{routes:[route]},selection:{activeRouteId:route.id}});
  comp.attributes={...comp.attributes,...engineeringAttributes(spec,{...record.payload,...record.properties,custom:{...record.payload?.custom,...record.properties?.custom}},{inheritCatalogue:false}),ENGINEERING_ATTACHMENT_ID:record.id,...(datumNodes.some(elevationUnresolved)?{'ENGINEERING-ELEVATION-STATUS':'UNRESOLVED'}:{})};
  comp.geometry.pipeAxis=g.axis||null;
  if(record.uxmlImported){const replaced=record.payload?.catalogueRecordId&&record.payload?.provenance!=='UXML',physical=comp.geometry;const pick=(value,prior,source)=>replaced||prior!==undefined&&(value??null)!==prior?value??null:source??null;physical.bore=pick(physical.odMm,record.uxmlSourceOdMm,record.uxmlSourceBore);physical.branchBore=pick(physical.branchOdMm,record.uxmlSourceBranchOdMm,record.uxmlSourceBranchBore);physical.outletBore=pick(physical.reducerSmallOdMm,record.uxmlSourceOutletOdMm,record.uxmlSourceOutletBore);}
  if(record.type==='OLET'&&record.payload?.outletProfile){if(g.equipmentJoint)comp.geometry.equipmentJoint=g.equipmentJoint;else delete comp.geometry.equipmentJoint;comp.attributes['ENGINEERING-HOST-SEGMENT']=record.anchor?.segmentId??'';comp.attributes['ENGINEERING-HOST-STATION-FRACTION']=record.anchor?.fraction??'';comp.attributes['ENGINEERING-OUTLET-PROFILE']=record.payload.outletProfile;}
  if(/TEE/.test(record.type))teeNominalSections(comp,{...route.spec,...record.payload,...record.properties});
  comp.metadata.attachment=record.anchor;comp.metadata.ports=record.ports||null;comp.metadata.restraints=record.restraints||[];
  if(record.type==='TEE'&&record.teeCatalogueReference?.status==='REFERENCE_ONLY')comp.metadata.teeCatalogueReference={...record.teeCatalogueReference};
  if(record.payload.assemblyId){comp.attributes['ASSEMBLY-ID']=record.payload.assemblyId;comp.attributes['ASSEMBLY-ROLE']=record.payload.assemblyRole;comp.metadata.assemblyId=record.payload.assemblyId;if(record.payload.assemblyKind)comp.attributes['ASSEMBLY-KIND']=record.payload.assemblyKind;}
  if(record.payload.lineBlankMode){comp.attributes['LINE-BLANK-MODE']=record.payload.lineBlankMode;comp.attributes['ENGINEERING-FLOW-STATE']=record.payload.lineBlankMode==='CLOSED'?'ISOLATED':'OPEN';}
  if(record.payload.flangeMatingFace)comp.geometry.flangeMatingFace=record.payload.flangeMatingFace;
  if(record.type==='SUPPORT'){
    const status=supportHostStatus(record,g);
    comp.attributes[SUPPORT_HOST_STATUS]=status;
    comp.attributes['SUPPORT-KIND']=record.payload.supportType||record.payload.subtype||'REST';
    comp.attributes['SUPPORT-NAME']=record.properties?.supportName||record.payload.supportName||record.payload.id;
    if(status==='HOSTED'&&host){
      const {attributes,physical}=segmentSpecificationProjection(route.spec,host.properties);
      for(const key of ['SIZE','SCHEDULE'])comp.attributes[key]=attributes[key]??'';
      comp.metadata.inventoryHostPipe={odMm:physical.odMm,wallMm:physical.wallThicknessMm};
    }
  }
  if(['BLIND_INLET','ASSEMBLY_BLIND','END_CAP'].includes(record.closure?.kind)){comp.attributes['ENGINEERING-CLOSURE']=record.closure.kind;comp.attributes['ENGINEERING-FLOW-STATE']='ISOLATED';comp.metadata.closure=record.closure;}
   const placement=fittingPlacementDimensions(record,{...g,reducerAxis:comp.geometry.reducerAxis});
   if(placement){comp.metadata.placement=placement;comp.attributes['ENGINEERING-PLACEMENT-STATUS']=placement.status;}
   if(g.warning){comp.metadata.warnings=[g.warning];comp.attributes['ENGINEERING-WARNING']=g.warning;}
   comp.attributes=inheritOccurrenceRating(comp.attributes,spec);
  return comp;
}
const renderedGuides=new WeakMap();
export function guideToComponent(g){
  if(renderedGuides.has(g))return renderedGuides.get(g);
  const component={id:g.id,type:'GUIDE',label:g.association?'Associated dimension':`${g.type||'LINE'} GUIDE`,
    geometry:{points:g.conic?sampleConicGuide(g.conic):g.planar?sampleClosedPlanarGuide(g.planar):g.path?samplePathGuide(g.path):g.points,
      origin:g.conic?.center||g.points?.[0]||g.annotation?.labelPoint||{x:0,y:0,z:0},
      ...(g.conic?{conic:structuredClone(g.conic),closed:g.conic.kind!=='ARC'}:{}),...(g.planar?{planar:structuredClone(g.planar),closed:true}:{}),
      ...(g.path?{path:structuredClone(g.path),closed:g.path.closed}:{}),...(g.annotation?{annotation:structuredClone(g.annotation)}:{})},
    attributes:{...g.attributes,guideType:g.type},metadata:{source:{guideId:g.id},squareText:null,squarePos:null,circleText:null,circleCoord:null,warnings:[],
      ...(g.association?{dimensionAssociation:g.association}:{})}};
  renderedGuides.set(g,component);return component;
}

export function routeModelToComponents(routes = [], inlineComponents = [], guides = [], memo=null, options={}) {
  const components = [];
  for (const route of routes || []) {
    const nodeIndex = routeNodeIndex(route);
    // WT-01 SP-01 (export only): a pipe ends at the tangent point of a derived elbow, not at
    // the corner, so the bend length is not counted twice.
    const trims=options.trimAtElbows?elbowTangentTrims(route,nodeIndex,new Set(options.protectedNodes?.get(route.id)||[])):null;
    for (const seg of route.segments || []) {
      const c=memo?memo.segment(seg,()=>routeSegmentToComponent(route,seg,nodeIndex)):routeSegmentToComponent(route,seg,nodeIndex);
      components.push(trims?trimmedAtElbows(c,trims.start.get(seg.id),trims.end.get(seg.id)):c);
    }
    const attachmentLookup=route.engineering?.length?createAttachmentLookup(route):null;
    for(const record of route.engineering||[]){
      components.push(routeAttachmentToComponent(route,record,attachmentLookup));
    }
    const converted=new Set(route.convertedBendNodes||[]);
    for (let i = 1; i < (route.segments || []).length; i++) {
      const prevSeg = route.segments[i - 1], nextSeg = route.segments[i];
      if (prevSeg.to === nextSeg.from && !converted.has(prevSeg.to) && isTurnBetween(nodeIndex, prevSeg, nextSeg)) components.push(memo&&!trims?memo.corner(prevSeg,nextSeg,()=>routeCornerToElbow(route,prevSeg,nextSeg,nodeIndex)):routeCornerToElbow(route,prevSeg,nextSeg,nodeIndex,{withSection:!!trims?.bends.has(prevSeg.to),authoredBend:trims?.bends.get(prevSeg.to)}));
    }
  }
  for(const g of projectDimensionGuides(routes||[],inlineComponents||[],guides||[]))components.push(guideToComponent(g));
  return [...components, ...projectEquipmentJoints(inlineComponents || [])];
}
export { normalizeAxisDelta, normalizePoint, pointsEqual, classifySegmentOrientation, routeNodeIndex, createRouteNode, createRouteSegment };
