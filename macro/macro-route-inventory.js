import { parseMacroKeyValues, requireRouteEngine } from './macro-utils.js';
import { getMacroActiveRouteId } from './macro-route-session.js';

function finiteNumber(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function clonePoint(point) {
  return {
    x: finiteNumber(point?.x, 0),
    y: finiteNumber(point?.y, 0),
    z: finiteNumber(point?.z, 0),
  };
}

export const parseRouteInventoryArgs = parseMacroKeyValues;

export const routeInventoryEngineOrThrow = requireRouteEngine;

export function resolveInventoryRouteId(args = {}, routeEngine = null, ctx = {}) {
  const opts = args.opts || {};
  const values = args.values || [];

  if (opts.ROUTE || opts.ROUTE_ID || opts.ROUTEID) {
    return opts.ROUTE || opts.ROUTE_ID || opts.ROUTEID;
  }

  if (values[0]) return String(values[0]);

  return getMacroActiveRouteId(ctx) || routeEngine?.getState?.()?.selection?.activeRouteId || null;
}

export function routeToInventorySummary(route = {}) {
  return {
    id: route.id || '',
    nodeCount: route.nodes?.length || 0,
    segmentCount: route.segments?.length || 0,
    componentCount: route.components?.length || 0,
    spec: route.spec || {},
  };
}

export function routeToInventoryDetail(route = {}) {
  return {
    ...routeToInventorySummary(route),
    nodes: (route.nodes || []).map((node) => ({
      id: node.id,
      x: finiteNumber(node.x, 0),
      y: finiteNumber(node.y, 0),
      z: finiteNumber(node.z, 0),
      point: clonePoint(node),
    })),
    segments: (route.segments || []).map((segment) => ({
      id: segment.id,
      from: segment.from || '',
      to: segment.to || '',
      kind: segment.kind || 'PIPE',
      orientation: segment.orientation || '',
    })),
    components: (route.components || []).map((component) => ({
      id: component.id,
      type: component.type || component.component || '',
    })),
  };
}

export function listRouteInventory(routeEngine) {
  return (routeEngine.getRoutes?.() || []).map(routeToInventorySummary);
}

export function getRouteInventoryDetail(routeEngine, routeId) {
  const routes = routeEngine.getRoutes?.() || [];
  const route = routes.find((item) => item.id === routeId) || null;

  if (!route) {
    throw new Error(`Route not found: ${routeId || 'unknown'}`);
  }

  return routeToInventoryDetail(route);
}

function routeIdFromDerivedComponent(comp = {}) {
  const attrs = comp.attributes || {};
  return (
    attrs.ROUTE_ID ||
    attrs['ROUTE_ID'] ||
    comp.metadata?.source?.routeId ||
    comp.routeId ||
    ''
  );
}

export function listDerivedRouteComponents(routeEngine, routeId = null) {
  const all = routeEngine.getDerivedComponents?.() || [];

  return all
    .filter((comp) => {
      if (!routeId) return true;
      return routeIdFromDerivedComponent(comp) === routeId;
    })
    .map((comp) => ({
      id: comp.id || '',
      type: comp.type || '',
      routeId: routeIdFromDerivedComponent(comp),
      segmentId: comp.attributes?.SEGMENT_ID || comp.metadata?.source?.segmentId || '',
      label: comp.label || '',
    }));
}

export function formatRouteInventoryMessage(rows = []) {
  if (!rows.length) return 'ROUTES: none';

  return `ROUTES: ${rows.length} route(s) — ${rows
    .map((row) => `${row.id} [nodes=${row.nodeCount}, segments=${row.segmentCount}]`)
    .join('; ')}`;
}

export function formatRouteDetailMessage(detail = {}) {
  return `ROUTE_INFO ${detail.id}: ${detail.nodeCount} node(s), ${detail.segmentCount} segment(s)`;
}

export function formatDerivedMessage(components = [], routeId = null) {
  const scope = routeId ? ` ${routeId}` : '';
  return `ROUTE_DERIVED${scope}: ${components.length} component(s)`;
}
