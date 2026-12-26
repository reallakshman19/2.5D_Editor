import {CommandTypes, createCommand} from '../../editor/command-types.js';
import {prepareRouteCommand} from '../../editor/scoped-route-command.js';
import {copyRouteForProperty} from '../../editor/route-copy-on-write.js';
import {isSteelRoute} from './steel-member-edit.js';
import {onLine, partsOfLines, withLineNumber} from './line-number.js';
import {setRouteSpecificationProperty} from './specification-registry.js';

export const linePropertyFields = [
  ['pipingClass', 'Piping class'],
  ['rating', 'Line rating'],
  ['material', 'Material'],
  ['insulation', 'Insulation specification'],
  ['insulationThickness', 'Insulation thickness (mm)', 'number'],
  ['fluid', 'Fluid'],
  ['temperature1C', 'Operating temperature T1 (°C)', 'number'],
  ['pressure1KPa', 'Operating pressure P1 (kPa)', 'number'],
  ['pressure1Basis', 'Operating pressure basis', 'basis'],
];

const valueTypes = new Map(linePropertyFields.map(([key,,type]) => [key, type === 'number' ? 'number' : 'string']));

export function editLineProperties({command, originals, components, connections, materials}) {
  const values = command.values || [], local = command.component?.values || [];
  const ids = new Set(command.routeIds || [command.routeId]);
  if (!ids.has(command.routeId) || originals.length !== ids.size
    || originals.some(r => !ids.has(r.id) || isSteelRoute(r))) throw Error('Select existing piping lines');
  for (const {key, value} of values) {
    if (!valueTypes.has(key) || value !== null && typeof value !== valueTypes.get(key)
      || key === 'insulationThickness' && value < 0) throw Error('Invalid line property: ' + key);
  }
  const routes = [], byId = new Map();
  const renumber = Object.hasOwn(command, 'lineNumber');
  for (const original of originals) {
    let route = values.length ? copyRouteForProperty(original) : original;
    for (const {key, value} of values) {
      setRouteSpecificationProperty(route, key, value);
      if (key === 'material') {
        const material = (materials || []).find(row => row.id === value);
        if (material) {
          setRouteSpecificationProperty(route, 'materialDensityKgM3', material.densityKgM3 ?? null);
          setRouteSpecificationProperty(route, 'materialSource', material.source || null);
        }
      }
    }
    if (renumber) route = withLineNumber(route, command.lineNumber);
    if (original.id === command.routeId && local.length) {
      const {id, segmentId} = command.component;
      if (Boolean(id) === Boolean(segmentId)) throw Error('Choose one component for local properties');
      if (local.some(({key}) => key !== 'isonote' && (key !== 'supportName' || !route.engineering?.some(e => e.id === id && e.type === 'SUPPORT')))) {
        throw Error('Invalid local property for this component');
      }
      route = prepareRouteCommand({id:route.id, original:route, commands:local.map(({key, value}) =>
        createCommand(CommandTypes.SET_ENGINEERING_PROPERTY, {routeId:route.id, id, segmentId, key, value}, {source:'line-properties'}))}).route;
    }
    if (route !== original) routes.push(route);
    byId.set(route.id, route);
  }
  const inline = renumber ? partsOfLines(components, [...ids]).flatMap(component => {
    const owner = byId.get(component.attributes?.ROUTE_ID || component.metadata?.source?.routeId);
    return owner && component.attributes ? [onLine(component, owner)] : [];
  }) : [];
  return {kind:'network', routes, components:inline, connections, warnings:[]};
}
