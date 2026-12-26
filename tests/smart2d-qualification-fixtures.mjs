import {mixedFullApplicationModel} from './engineering-ir19-mixed-model.mjs';
import {EngineeringDiagnostics} from '../core/engineering/network-diagnostics.js';

const node = (id, x, y, z) => ({id, x, y, z});
const span = (id, from, to) => ({id, from, to, kind: 'PIPE'});
export const auditBranches = [
  {line: 'WT01-B1', outlet: {x: 6241, y: 6000, z: 8000}},
  {line: 'WT01-B2', outlet: {x: 5806, y: 12000, z: 8000}},
];

export const testQualification=(size='100',schedule='40')=>({schemaVersion:1,source:{document:'Synthetic browser witness',edition:'Test-only rev 1'},
 sections:[{id:'section-test',reference:'Fixture section row',component:'PIPE',size:'DN '+size,schedules:[schedule],endForms:['BW']}],
 service:[{id:'service-test',reference:'Fixture P1/T1 row',case:'OPERATING',pressureBasis:'GAUGE',minTemperatureC:0,maxTemperatureC:100,maxPressureKPa:500}]});

export function branchFixture({stacked = false, withMate = true} = {}) {
  const x = -4000, y = -4000, z = 600;
  const header = level => ({
    id: 'header-' + level, spec: {pipeline: 'H-' + level, size: '100', odMm: 114.3, schedule: '40', wallThicknessMm: 6.02},
    nodes: [node('a', x - 1500, y, level), node('in', x - 200, y, level),
      node('out', x + 200, y, level), node('b', x + 1500, y, level), node('face', x, y + 180, level)],
    segments: [span('before', 'a', 'in'), span('after', 'out', 'b')],
    engineering: [{
      id: 'tee', type: 'TEE', ports: {runIn: 'in', runOut: 'out', branch: 'face'}, lastPoint: {x, y, z: level},
      payload: {id: 'tee', component: 'TEE', size: '100', branchSize: '80', endType: 'BW', length: 400, branchLength: 180},
    }],
  });
  const mate = {
    id: 'existing-branch', spec: {pipeline: 'B-01', size: '80', odMm: 88.9, wallThicknessMm: 5.49, endType: 'BW'},
    nodes: [node('near', x, y + 180, z), node('far', x, y + 1300, z)], segments: [span('pipe', 'near', 'far')],
  };
  return {
    model: {routes: [header(z), ...(stacked ? [header(1200)] : []), ...(withMate ? [mate] : [])], components: [], guides: [], connections: []},
    outlet: {routeId: 'header-600', ownerId: 'tee', role: 'branch'},
    terminal: {routeId: mate.id, ownerId: 'pipe', role: 'from'},
    point: {x, y: y + 180, z},
  };
}

export function interferenceModel(count, branch = false) {
  const {model} = mixedFullApplicationModel(count);
  // Two analytic cylinders overlap by 60 mm across their full 1000 mm length.
  // Put them beyond the base extent so the default X sweep can miss the pair.
  for (const y of [200, 240]) {
    model.routes.push({
      id: 'witness-' + y, spec: {size: '100', odMm: 100, wallThicknessMm: 5},
      nodes: [node('a', 1100000, y, 0), node('b', 1101000, y, 0)], segments: [span('s', 'a', 'b')], engineering: [],
    });
  }
  if (branch) model.routes.unshift(...branchFixture().model.routes);
  return model;
}

export function p4ReducerFixture() {
  const id='P4-reducer',routeId='P4-reducer-line';
  const large={size:'200',schedule:'40',odMm:219.1,wallThicknessMm:8.18};
  const small={size:'100',schedule:'40',odMm:114.3,wallThicknessMm:6.02};
  const fields={component:'REDUCER',subtype:'CONCENTRIC',...large,branchSize:small.size,smallSchedule:small.schedule,
    reducerSmallOdMm:small.odMm,reducerSmallWallThicknessMm:small.wallThicknessMm};
  const route={id:routeId,spec:{pipeline:'P4-REDUCER-WITNESS',...large},
    nodes:[node('start',0,0,0),node('inlet',1000,0,0),node('outlet',1200,0,0),node('end',2400,0,0)],
    segments:[span('large','start','inlet'),{...span('small','outlet','end'),properties:small}],
    engineering:[{id,type:'REDUCER',ports:{runIn:'inlet',runOut:'outlet'},payload:{...fields,id,routeId,length:200}}]};
  const refs=['runIn','runOut'].map(role=>({kind:'FITTING_PORT',routeId,ownerId:id,role}));
  const replacement={type:'replaceReducer',routeId,payload:{id,component:'REDUCER',placementMode:'centre',fields:{...fields,length:250}}};
  return {model:{routes:[route],components:[],guides:[],connections:[]},id,refs,replacement};
}

export function observeDiagnostics(model, options) {
  const diagnostics = new EngineeringDiagnostics();
  for (const route of model.routes) diagnostics.updateRoute(route);
  diagnostics.updateConnections(model.connections || []);
  diagnostics.updateInline(model.components || []);
  return diagnostics.result(options);
}

export function auditSummary(result) {
  return {
    groups: result.networkCount, open: result.counts.OPEN_END || 0, pipes: result.pipeCount,
    missingOD: result.missingOD, overlaps: result.counts.PIPE_OVERLAP || 0,
    unresolved: result.counts.UNRESOLVED_ATTACHMENT || 0, partial: result.partial, comparisons: result.comparisons,
  };
}
