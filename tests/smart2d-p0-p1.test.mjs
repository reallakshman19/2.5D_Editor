import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {createRouteEngine} from '../editor/route-engine.js';
import {createCommand, CommandTypes} from '../editor/command-types.js';
import {findSourceEndpoints} from '../editor/source-endpoint-search.js';
import {physicalPortKey, resolvePhysicalPort, routePortPoints} from '../core/engineering/physical-port.js';
import {PhysicalPortSpatialIndex} from '../core/engineering/physical-port-spatial-index.js';
import {appendRouteCollections} from '../core/engineering/route-append-change.js';
import {RouteSpatialClient} from '../runtime/engineering/spatial-client.js';
import {estimateTransportBytes} from '../runtime/engineering/authority-transport-budget.js';
import {buildEngineeringExportGraph} from '../formats/engineering/export-graph.js';
import {createProject, parseProject, serializeProject} from '../core/engineering/project-format.js';
import {auditBranches, auditSummary, branchFixture, interferenceModel, observeDiagnostics} from './smart2d-qualification-fixtures.mjs';
import {liveWorker} from './engineering-live-worker-adapter.mjs';

function capturedWorker(module, traffic) {
  const worker = liveWorker(module), send = worker.postMessage;
  worker.postMessage = (packet, transfer) => {
    traffic.push({type: packet.type ?? packet.operation?.kind, bytes: estimateTransportBytes(packet), branchFaces:Boolean(packet.capture?.branchPorts),
      originalRoutes: packet.capture?.originals?.length, segments: packet.upserts?.length,
      ports: packet.ports?.upserts.length, seed: Boolean(packet.seed || packet.hydrateBatch)});
    send(packet, transfer);
  };
  return worker;
}

test('ordinary pipe snap prepares geometry and welds together and rejects invalid fits before publication', async () => {
  const {model, point, outlet} = branchFixture({withMate:false});
  const engine = createRouteEngine({
    liveAuthority:{workerFactory:()=>liveWorker('../runtime/engineering/live-authority-worker.js')},
    preparation:{workerFactory:()=>liveWorker('../runtime/engineering/route-preparation-worker.js')},
  });
  try {
    engine.replaceProject({model});
    const routeId = 'new-pipe', ends = [{at:'start', ref:outlet}];
    const path = (to, size='80') => ({routeId, ends, toleranceMm:0, commands:[
      createCommand(CommandTypes.ROUTE_POLYLINE_CREATE,{routeId,points:[point,to],spec:{pipeline:'P-80',size,endType:'BW'}}),
    ]});
    const end = {...point,y:point.y+1000}, input = path(end), before = engine.getState();
    await assert.rejects(engine.previewPipeSnapConnection(path({...end,x:end.x+50})), /outlet axis/);
    await assert.rejects(engine.previewPipeSnapConnection(path(end,'100')), /nominal sizes differ/);
    await assert.rejects(engine.executeNetwork({type:'connectPipeSnap',...input}), /prepared pipe connection preview/);
    const plan = await engine.previewPipeSnapConnection(input);
    assert.equal(engine.getState(), before);
    assert.equal(plan.change.links[0].gapAtLink,0);
    assert.deepEqual(plan.change.ends[0].terminal.point,point);
    assert.match(plan.warnings.join(' '),/outside diameter is unspecified/);
    assert.equal(await engine.warmActiveRoute(),true);
    const receipt=await engine.applyBranchConnection(plan);
    const committed=engine.getState();
    assert.equal(receipt.revision,plan.baseRevision+1);
    assert.equal(committed.history.undoStack.length,1);
    assert.equal(committed.model.routes[0],before.model.routes[0]);
    assert.deepEqual(committed.model.connections,plan.change.links);
    assert.deepEqual(committed.model.routes[1].nodes.map(({x,y,z})=>({x,y,z})),[point,end]);
    await assert.rejects(engine.applyBranchConnection(plan), /Refresh/);
    await assert.rejects(engine.previewPipeSnapConnection({...path(end),commands:[],ends:[{at:'start',ref:outlet}]}), /already connected/);
    assert.equal(await engine.undoAsync(),true);
    assert.equal(engine.getState().model.routes.length,1);
    assert.equal(engine.getState().model.connections.length,0);
    assert.equal(await engine.redoAsync(),true);
    const {project:saved}=parseProject(serializeProject(createProject(engine.getState(),'Ordinary pipe snap')));
    assert.deepEqual(saved.model.connections,plan.change.links);
  } finally {engine.dispose();}
});

test('port index matches the authored outlets from the legacy finder and distinguishes stacked faces', async () => {
  const {model, point, outlet, terminal} = branchFixture({stacked: true}), traffic = [];
  const client = new RouteSpatialClient({trackPhysicalPorts:true,workerFactory:()=>capturedWorker('../runtime/engineering/spatial-worker.js',traffic)});
  try {
    client.sync(model.routes);
    const exact = await client.queryPorts(point, {kind:'outlet',mode:'3d',tolerance:0});
    const legacy = findSourceEndpoints(model.routes, terminal.routeId, point, 0).filter(hit => hit.kind === 'branch');
    assert.deepEqual(exact.hits.map(hit => [hit.ref.routeId, resolvePhysicalPort(model, hit.ref).node.id]), legacy.map(hit => [hit.routeId, hit.nodeId]));
    const stacked = await client.queryPorts(point, {kind:'outlet',mode:'plan',tolerance:0});
    assert.deepEqual(stacked.hits.map(hit => hit.point.z), [1200, 600]);
    assert.deepEqual(exact.hits.map(hit => hit.id), [physicalPortKey(outlet)]);
    const moved = {...model.routes[0],nodes:model.routes[0].nodes.map(n => n.id === 'face' ? {...n, y:n.y+1} : n)};
    client.sync([moved, model.routes[2]]);
    assert.equal((await client.queryPorts(point, {kind:'outlet',mode:'plan',tolerance:0})).total,0);
    assert.equal((await client.queryPorts({...point,y:point.y+1}, {kind:'outlet',mode:'3d',tolerance:0})).total,1);
    assert.equal(traffic.filter(packet => packet.type === 'update').at(-1).ports,1);
    const mate=model.routes[2], far=mate.nodes[1], next={...far,id:'extension',y:far.y+300};
    assert.equal((await client.queryPorts(far,{mode:'3d',kind:'terminal',tolerance:0})).total,1);
    client.sync([moved,appendRouteCollections(mate,[next],[{id:'next',kind:'PIPE',from:far.id,to:next.id}])]);
    assert.equal((await client.queryPorts(far,{mode:'3d',kind:'terminal',tolerance:0})).total,0);
    assert.equal((await client.queryPorts(next,{mode:'3d',kind:'terminal',tolerance:0})).hits[0].ref.ownerId,'next');
    assert.ok(traffic.filter(packet => packet.type === 'queryPorts').every(packet => packet.bytes < 1024));
  } finally { client.dispose(); }
});

test('a prepared link commits once at the current revision through the live authority', async () => {
  const {model,outlet,terminal} = branchFixture(), traffic = [];
  const engine = createRouteEngine({
    liveAuthority:{workerFactory:()=>capturedWorker('../runtime/engineering/live-authority-worker.js',traffic)},
    preparation:{workerFactory:()=>capturedWorker('../runtime/engineering/route-preparation-worker.js',traffic)},
  });
  try {
    engine.replaceProject({model});
    const before = engine.getState(), revision = engine.getModelRevision();
    assert.equal(await engine.warmActiveRoute(),true);
    traffic.length = 0;
    const makePlan = () => engine.previewBranchConnection({outlet,terminal,toleranceMm:0});
    const plan = await makePlan(), second = await makePlan();
    assert.equal(engine.getState(),before);
    assert.equal(plan.baseRevision,revision);
    assert.equal(plan.change.connection.gapAtLink,0);
    assert.deepEqual(plan.change.invalidates,['port-occupancy','connectivity']);
    await assert.rejects(engine.applyBranchConnection(structuredClone(plan)), /Refresh/);
    await assert.rejects(engine.executeNetwork({type:'connectBranch'}), /prepared branch preview/);
    const results = await Promise.allSettled([engine.applyBranchConnection(plan),engine.applyBranchConnection(second)]);
    assert.equal(results[0].status,'fulfilled');
    assert.equal(results[0].value.revision,revision+1);
    assert.match(results[1].reason?.message,/Refresh/);
    const after = engine.getState();
    assert.equal(after.model.routes,before.model.routes);
    assert.equal(after.history.undoStack.length,1);
    assert.equal(results[0].value.undoRecordId,after.history.undoStack[0].id);
    assert.equal(after.history.undoStack[0].patch.model.connections.length,1);
    assert.equal(after.model.connections.length,1);
    assert.equal(engine.getLastProfile().authority,'worker');
    assert.equal(traffic.filter(m => m.seed).length,0);
    assert.equal(traffic.find(m => m.type === 'network').bytes < 8192,true);
    assert.match(resolvePhysicalPort(after.model,outlet).warning,/already connected/);
    assert.equal(await engine.undoAsync(),true);
    assert.equal(engine.getModelRevision(),revision+2);
    assert.equal(resolvePhysicalPort(engine.getState().model,outlet).warning,null);
    assert.equal(await engine.redoAsync(),true);
    assert.deepEqual(engine.getState().model,after.model);
    const file = parseProject(serializeProject(createProject(engine.getState(),'Branch plan'))).project;
    assert.deepEqual(file.model.connections,after.model.connections);
    const relation = buildEngineeringExportGraph({model:file.model}).topologyLinks.find(row => row.metadata?.connectionId === plan.commandId);
    assert.equal(relation?.anchorIds.length,2);
    engine.replaceProject(file);
    await assert.rejects(engine.applyBranchConnection(second), /Refresh/);
    assert.equal(await engine.undoAsync(),true);
    assert.equal(engine.getState().model.connections.length,0);
  } finally { engine.dispose(); }
});

test('a new straight branch, port link and undo share one scoped commit', async () => {
  const {model,outlet,point} = branchFixture({withMate:false}), traffic = [];
  const header=model.routes[0], end=header.nodes.at(-2);
  let previous=end.id;
  for(let i=1;i<=4000;i++){
    const id='extension-'+i;
    header.nodes.push({...end,id,x:end.x+1000*i});
    header.segments.push({id:'span-'+i,from:previous,to:id,kind:'PIPE'});
    previous=id;
  }
  const engine = createRouteEngine({
    liveAuthority:{workerFactory:()=>capturedWorker('../runtime/engineering/live-authority-worker.js',traffic)},
    preparation:{workerFactory:()=>capturedWorker('../runtime/engineering/route-preparation-worker.js',traffic)},
  });
  try {
    engine.replaceProject({model});
    const before = engine.getState();
    const plan = await engine.previewBranchConnection({outlet,toleranceMm:1,newPipe:{lengthMm:900,lineNumber:'NEW-80'}});
    assert.deepEqual(plan.change.newEnd,{...point,y:point.y+900});
    assert.equal(plan.change.spec.size,'80');
    assert.equal(plan.change.spec.odMm,undefined);
    assert.ok(plan.warnings.includes('Outside diameter is unspecified on the new pipe'));
    assert.equal(engine.getState(),before);
    assert.ok(await engine.applyBranchConnection(plan));
    const after = engine.getState();
    assert.equal(after.history.undoStack.length,1);
    assert.equal(after.model.routes[0],before.model.routes[0]);
    assert.equal(after.model.routes[1].spec.pipeline,'NEW-80');
    assert.equal(after.model.connections.length,1);
    const scoped=traffic.filter(m=>m.branchFaces);
    assert.equal(scoped.length,2);
    assert.ok(scoped.every(m=>m.originalRoutes===undefined && m.bytes<8192));
    assert.equal(traffic.filter(m => m.seed).length,0);
    const report = await observeDiagnostics(after.model);
    assert.deepEqual([report.networkCount,report.counts.OPEN_END,report.missingOD],[1,3,1]);
    assert.equal(await engine.undoAsync(),true);
    assert.deepEqual(engine.getState().model,before.model);
    assert.equal(await engine.redoAsync(),true);
    assert.equal(traffic.filter(m => m.seed).length,0);
  } finally { engine.dispose(); }
});

test('invalid branch axes, elevations, sizes and end forms leave the revision and history intact', async () => {
  for (const [mutate, expected] of [
    [mate => {mate.nodes[1].y = -8000;}, /axis/],
    [mate => {mate.nodes[1].elevationBasis = 'UNRESOLVED';}, /elevation/],
    [mate => {mate.spec.size = '100';}, /sizes differ/],
    [mate => {mate.spec.endType = 'THD';}, /end forms differ/],
    [mate => {mate.nodes[0].z += 2;}, /outside connection tolerance/],
  ]) {
    const {model,outlet,terminal} = branchFixture();
    mutate(model.routes[1]);
    const engine = createRouteEngine();
    try {
      engine.replaceProject({model});
      const before = engine.getState();
      await assert.rejects(engine.previewBranchConnection({outlet,terminal,toleranceMm:1}),expected);
      assert.equal(engine.getState(),before);
    } finally { engine.dispose(); }
  }
  const {model,outlet,terminal}=branchFixture();
  const tee=model.routes[0].engineering[0];
  tee.ports.branch=tee.ports.runIn;
  const engine=createRouteEngine();
  try {
    engine.replaceProject({model});
    await assert.rejects(engine.previewBranchConnection({outlet,terminal,toleranceMm:1}),/multiple faces/);
  } finally { engine.dispose(); }
});

test('P0 reproduces the missing offscreen witness with the default clearance cap', async () => {
  for (const count of [50000,100000]) {
    const model = interferenceModel(count), partial = await observeDiagnostics(model);
    assert.equal(partial.partial,true);
    assert.equal(partial.comparisons,2000000);
    assert.equal(partial.counts.PIPE_OVERLAP || 0,0);
    const complete = await observeDiagnostics(model,{maxComparisons:30000000});
    assert.equal(complete.partial,false);
    assert.equal(complete.counts.PIPE_OVERLAP,1);
    const witnessOnly = await observeDiagnostics({...model,routes:model.routes.slice(-2),connections:[]});
    const overlap = witnessOnly.pipeEnvelopeAssessment.rows.find(row => row.routeId === 'witness-200');
    assert.equal(overlap?.otherRouteId,'witness-240');
  }
});

const knownAuditFiles = [process.env.SMART2D_WT01_FILE,process.env.SMART2D_SKETCH_FILE];
test('P0 replays both supplied audit projects and preserves WT01 line identities', {skip:knownAuditFiles.some(path => !path)}, async t => {
  const sources = await Promise.all(knownAuditFiles.map(path => readFile(path)));
  const [wt,sketch] = sources.map(data => parseProject(data.toString('utf8')).project);
  const initial = auditSummary(await observeDiagnostics(wt.model)), sketchSummary = auditSummary(await observeDiagnostics(sketch.model));
  assert.deepEqual([initial.groups,initial.open,initial.pipes,initial.missingOD,initial.overlaps],[3,9,12,8,0]);
  assert.deepEqual([sketchSummary.groups,sketchSummary.open,sketchSummary.pipes,sketchSummary.missingOD,sketchSummary.overlaps,sketchSummary.unresolved],[7,16,35,0,3,1]);
  const engine = createRouteEngine();
  const ports = new PhysicalPortSpatialIndex();
  try {
    // Use the deployed worker projection rather than calling an old endpoint search.
    engine.replaceProject(wt);
    ports.update(wt.model.routes.flatMap(route=>routePortPoints(route)),[],[]);
    const routes = engine.getRoutes();
    for (const {line,outlet} of auditBranches) {
      const match = ports.query(outlet,{mode:'3d',kind:'outlet',tolerance:0});
      assert.equal(match.total,1);
      const end = ports.query(outlet,{mode:'3d',kind:'terminal',tolerance:0});
      assert.equal(end.total,1);
      assert.equal(resolvePhysicalPort(engine.getState().model,end.hits[0].ref).line,line);
      await engine.applyBranchConnection(await engine.previewBranchConnection({outlet:match.hits[0].ref,terminal:end.hits[0].ref,toleranceMm:0}));
    }
    assert.equal(engine.getRoutes(),routes);
    assert.deepEqual(routes.map(r=>r.spec.pipeline),['WT01-A','WT01-B1','WT01-B2']);
    assert.ok(Math.abs(engine.getMetrics().totalLength/1000-45.2134)<0.0001);
    const summary = auditSummary(await observeDiagnostics(engine.getState().model));
    assert.deepEqual([summary.groups,summary.open,summary.pipes,summary.missingOD,summary.overlaps],[1,5,12,8,0]);
    t.diagnostic(JSON.stringify({hashes:sources.map(source=>createHash('sha256').update(source).digest('hex')),initial,linked:summary,sketch:sketchSummary}));
  } finally { engine.dispose(); }
});
