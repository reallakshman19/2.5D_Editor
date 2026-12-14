import { CommandTypes, createCommand } from '../editor/command-types.js';
import { BM1_CENTERLINE_FIXTURE } from './bm1-centerline.fixture.js';
import {planBm1Removal} from './bm1-runtime-custody.js';

export const BM1_RUNTIME_LOADER_VERSION = 'bm1-runtime-loader/v1';
export const BM1_RUNTIME_ROUTE_IDS = Object.freeze({
  MAIN: 'BM1-MAIN-ROUTE',
  BRANCH: 'BM1-BRANCH-ROUTE',
});

export function loadBm1FixtureIntoRouteEngine(routeEngine, fixture = BM1_CENTERLINE_FIXTURE) {
  if (!routeEngine || typeof routeEngine.createPolyline !== 'function' || typeof routeEngine.getRoutes !== 'function') {
    throw new Error('loadBm1FixtureIntoRouteEngine requires a routeEngine with createPolyline() and getRoutes()');
  }

  const routeDefs = buildBm1RouteDefinitions(fixture);
  const beforeRoutes = routeEngine.getRoutes?.() || [];
  const existingMatches = routeDefs.every((routeDef) => routeMatchesDefinition(beforeRoutes.find((route) => route.id === routeDef.id), routeDef));

  if (existingMatches) {
    return loaderResult('existing', fixture, routeDefs, routeEngine, { removedRoutes: 0, removedComponents: 0 });
  }

  const {removedRoutes,removedComponents,warnings}=clearBm1FixtureFromRouteEngine(routeEngine,fixture);
  for (const routeDef of routeDefs) {
    if(routeEngine.getRoutes().some(r=>r.id===routeDef.id))continue;
    routeEngine.createPolyline(routeDef.points, routeDef.spec, {
      routeId: routeDef.id,
      source: 'bm1-runtime-loader',
      benchmarkId: fixture.id,
      routeRole: routeDef.role,
    });
  }
  return loaderResult(warnings.length?'retained-with-warning':removedRoutes||removedComponents?'recreated':'created',fixture,routeDefs,routeEngine,{removedRoutes,removedComponents,warnings});
}

export function buildBm1RouteDefinitions(fixture = BM1_CENTERLINE_FIXTURE) {
  const specs = Object.fromEntries((fixture.specs || []).map((spec) => [spec.id, spec]));
  return ['MAIN', 'BRANCH'].map((specId) => ({
    id: BM1_RUNTIME_ROUTE_IDS[specId],
    role: specId,
    spec: normalizeRouteSpec(specs[specId], specId, fixture),
    points: routePointsForSpec(fixture, specId),
    pointIds: routePointIdsForSpec(fixture, specId),
  }));
}

function loaderResult(mode, fixture, routeDefs, routeEngine, counts) {
  const routes = routeEngine.getRoutes?.() || [];
  const inlineComponents = routeEngine.getInlineComponents?.() || routeEngine.getState?.()?.model?.components || [];
  return {
    id: fixture.id,
    version: BM1_RUNTIME_LOADER_VERSION,
    runtimeLoaded: routeDefs.every(d=>routeMatchesDefinition(routes.find(r=>r.id===d.id),d)),
    warnings:counts.warnings||[],
    mode,
    fixtureId: fixture.id,
    routeIds: routeDefs.map((route) => route.id),
    routes: routeDefs.map((routeDef) => routeSnapshot(routes.find((route) => route.id === routeDef.id), routeDef)),
    componentCount: inlineComponents.length,
    removedRoutes: counts.removedRoutes,
    removedComponents: counts.removedComponents,
    fixture,
  };
}

function routeSnapshot(route, routeDef) {
  return {
    id: routeDef.id,
    role: routeDef.role,
    pointIds: [...routeDef.pointIds],
    points: (route?.nodes || []).map((node) => ({ x: node.x, y: node.y, z: node.z })),
    spec: { ...(route?.spec || routeDef.spec) },
    loaded: !!route,
  };
}

function routePointIdsForSpec(fixture, specId) {
  const ids = [];
  for (const segment of fixture.segments || []) {
    if (segment.spec !== specId) continue;
    if (!ids.length) ids.push(segment.from);
    for (const splitId of splitNodeIdsForSegment(fixture, segment)) ids.push(splitId);
    ids.push(segment.to);
  }
  return ids;
}

function routePointsForSpec(fixture, specId) {
  return routePointIdsForSpec(fixture, specId).map((nodeId) => pointForNode(fixture, nodeId));
}

function splitNodeIdsForSegment(fixture, segment) {
  const from = pointForNode(fixture, segment.from);
  const to = pointForNode(fixture, segment.to);
  return (fixture.features || [])
    .filter((feature) => feature.type === 'BREAK' && feature.onSegment === segment.id && feature.at)
    .map((feature) => ({ id: feature.at, fraction: pointFraction(pointForNode(fixture, feature.at), from, to) }))
    .sort((a, b) => a.fraction - b.fraction)
    .map((entry) => entry.id);
}

function pointForNode(fixture, nodeId) {
  const node = (fixture.nodes || []).find((item) => item.id === nodeId);
  if (!node) throw new Error(`BM1 fixture node not found: ${nodeId}`);
  return { x: node.x, y: node.y, z: node.z };
}

function pointFraction(point, from, to) {
  const dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z;
  const lenSq = dx * dx + dy * dy + dz * dz;
  if (lenSq <= 0) return 0;
  return ((point.x - from.x) * dx + (point.y - from.y) * dy + (point.z - from.z) * dz) / lenSq;
}

function normalizeRouteSpec(spec, specId, fixture) {
  if (!spec) throw new Error(`BM1 fixture spec not found: ${specId}`);
  return withoutEmpty({
    source: fixture.id,
    sourceSpecId: spec.id,
    size: spec.size,
    nominalSize: spec.nominalSize || spec.size,
    sch: spec.sch,
    schedule: spec.schedule || spec.sch,
    class: spec.class,
    rating: spec.rating || spec.class,
    material: spec.material,
    standard: spec.standard,
  });
}

function routeMatchesDefinition(route, routeDef) {
  if (!route) return false;
  if (!sameSpec(route.spec || {}, routeDef.spec)) return false;
  const nodes = route.nodes || [];
  if (nodes.length !== routeDef.points.length) return false;
  return routeDef.points.every((point, index) => samePoint(nodes[index], point));
}

function sameSpec(actual, expected) {
  return Object.entries(expected).every(([key, value]) => String(actual[key] ?? '') === String(value));
}

// Use the existing command history and topology reconciliation, not direct
// model mutation. Each actual deletion has its own ordinary Undo record.
export function clearBm1FixtureFromRouteEngine(routeEngine,fixture=BM1_CENTERLINE_FIXTURE){
 if(!routeEngine?.getState||!routeEngine?.getRoutes||!routeEngine?.execute)throw Error('Clear BM1 requires an active engineering model');
 const defs=buildBm1RouteDefinitions(fixture),plan=planBm1Removal(routeEngine.getState().model,defs,fixture.id);
 let removedRoutes=0,removedComponents=0;
 for(const id of plan.componentIds){executeRouteEngineCommand(routeEngine,CommandTypes.DELETE_COMPONENT,{id});if(!(routeEngine.getState().model.components||[]).some(c=>c.id===id))removedComponents++;}
 for(const routeId of plan.routeIds){executeRouteEngineCommand(routeEngine,CommandTypes.ROUTE_DELETE,{routeId});if(!routeEngine.getRoutes().some(r=>r.id===routeId))removedRoutes++;}
 const retainedRouteIds=defs.map(d=>d.id).filter(id=>routeEngine.getRoutes().some(r=>r.id===id));
 return {cleared:retainedRouteIds.length===0,removedRoutes,removedComponents,retainedRouteIds,warnings:plan.warnings};
}

function executeRouteEngineCommand(routeEngine, type, payload) {
  if (typeof routeEngine.execute !== 'function') throw new Error(`BM1 runtime loader requires routeEngine.execute() for ${type}`);
  routeEngine.execute(createCommand(type, payload, { source: 'bm1-runtime-loader' }));
}

function samePoint(a, b) {
  return !!a && !!b && Math.abs(a.x - b.x) <= 0.001 && Math.abs(a.y - b.y) <= 0.001 && Math.abs(a.z - b.z) <= 0.001;
}

function withoutEmpty(values) {
  return Object.fromEntries(Object.entries(values).filter(([, value]) => value !== undefined && value !== null && value !== ''));
}
