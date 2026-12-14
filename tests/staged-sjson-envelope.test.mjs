import test from 'node:test';
import assert from 'node:assert/strict';
import { readStagedSjson } from '../formats/sjson/staged-sjson-import.js';
import { createRouteEngine } from '../editor/route-engine.js';
import {createCommand,CommandTypes} from '../editor/command-types.js';
import {captureNetworkTransaction,prepareNetworkTransaction,mergeNetworkTransaction} from '../core/engineering/network-transaction.js';
import {reconcileAdvisorySupports,resolveAdvisoryHost} from '../core/engineering/advisory-support-association.js';
import {createProject,serializeProject,parseProject} from '../core/engineering/project-format.js';
import {schematicValveSpan} from '../geometry/valve-schematic-span.js';

function makeManagedStageEnvelope() {
  const longBranch = 'PIPE AUTO /ASIM-TEST-6"-S8811951-91261M7-HC-01/B2-LONG-PIPELINE-NAME';
  return {
    schema: 'inputxml-managed-stage/v1',
    objects: [
      {
        type: 'BRANCH',
        name: longBranch,
        attributes: {
          REF: '=1000/B2',
          NAME: longBranch,
          HPOS: { x: 0, y: 0, z: 0 },
          TPOS: { x: 2200, y: 0, z: 0 },
          ABORE: '100mm',
          LBORE: '100mm',
        },
        children: [
          {
            type: 'PIPE',
            name: 'PIPE-1',
            attributes: {
              REF: '=1000/P1',
              APOS: { x: 0, y: 0, z: 0 },
              LPOS: { x: 1000, y: 0, z: 0 },
              ABORE: '100mm',
              LBORE: '100mm',
            },
            enrichedAttributes: { nominalBoreMm: 100, pipeOdMm: 114.3, wallThicknessMm: 6.02 },
          },
          {
            type: 'VALV',
            name: 'VALV-1',
            attributes: {
              REF: '=1000/V1',
              APOS: { x: 1000, y: 0, z: 0 },
              LPOS: { x: 1200, y: 0, z: 0 },
              ABORE: '100mm',
              LBORE: '100mm',
            },
          },
          {
            type: 'PIPE',
            name: 'PIPE-2',
            attributes: {
              REF: '=1000/P2',
              APOS: { x: 1200, y: 0, z: 0 },
              LPOS: { x: 2200, y: 0, z: 0 },
              ABORE: '100mm',
              LBORE: '100mm',
            },
            enrichedAttributes: { nominalBoreMm: 100, pipeOdMm: 114.3, wallThicknessMm: 6.02 },
          },
          {
            type: 'SUPPORT',
            name: 'SUP-HOSTED/SREF',
            attributes: {
              REF: '=1000/SUP-HOSTED',
              NAME: 'SUP-HOSTED/SREF',
              POS: { x: 1700, y: 0, z: 0 },
            },
          },
          {
            type: 'SUPPORT',
            name: 'SUP-UNHOSTED/SREF',
            attributes: {
              REF: '=1000/SUP-UNHOSTED',
              NAME: 'SUP-UNHOSTED/SREF',
              POS: { x: 5000, y: 5000, z: 0 },
            },
          },
        ],
      },
    ],
  };
}

function findComp(engine, sourceId) {
  return engine.getState().model.components.find(
    (c) => c.id === sourceId || c.attributes?.['SOURCE-ID'] === sourceId,
  );
}

test('readStagedSjson unwraps managed-stage envelope and annotates only unique-station support', () => {
  assert.throws(() => readStagedSjson({ schema: 'inputxml-managed-stage/v1', objects: [] }), /Expected staged SJSON branch array/);
  const hydrated = readStagedSjson(makeManagedStageEnvelope(), 'envelope.json');
  const inv = hydrated.project.model.uxmlSource.graph.document.sjsonInventory;
  assert.equal(inv.branches.length, 1);
  assert.equal(inv.counts.PIPE, 2);
  assert.equal(inv.counts.SUPPORT, 2);

  const hosted = hydrated.project.model.components.find((c) => c.id === '=1000/SUP-HOSTED');
  const unhosted = hydrated.project.model.components.find((c) => c.id === '=1000/SUP-UNHOSTED');
  assert.ok(hosted?.metadata?.advisoryHostRouteId, 'unique-station support gets advisoryHostRouteId');
  assert.ok(hosted.metadata.advisoryHostSegmentId);
  assert.equal(hosted.metadata.advisoryHostSourceId,'=1000/P2');
  assert.equal(hosted.metadata.advisoryHostFraction,0.5);
  assert.equal(hosted.attributes?.ROUTE_ID, undefined, 'strict custody: do not invent ROUTE_ID');
  assert.equal(hosted.metadata?.source?.routeId, undefined, 'strict custody: do not invent metadata.source.routeId');
  assert.equal(unhosted?.metadata?.advisoryHostRouteId, undefined, 'out-of-range support remains unhosted');
});

test('advisory-hosted SJSON support tracks translate, rotateNetwork, copyNetwork, moveBranch and allows fitSpan', async () => {
  const hydrated = readStagedSjson(makeManagedStageEnvelope(), 'envelope.json');
  const engine = createRouteEngine();
  try {
    engine.replaceProject(hydrated.project, { takeFreshUxmlModelOwnership: true });
    const hostedInit = findComp(engine, '=1000/SUP-HOSTED');
    const hostRouteId = hostedInit.metadata.advisoryHostRouteId;
    const routes = engine.getRoutes();
    const pipe1Route = routes.find((r) => r.id !== hostRouteId);
    const pipe2Route = routes.find((r) => r.id === hostRouteId);
    assert.ok(pipe1Route && pipe2Route && pipe1Route.id !== pipe2Route.id);

    // 1. translate (+500 Y)
    await engine.executeNetwork({ type: 'translate', routeId: pipe1Route.id, dx: 0, dy: 500, dz: 0 });
    assert.deepEqual(findComp(engine, '=1000/SUP-HOSTED').geometry.origin, { x: 1700, y: 500, z: 0 });
    assert.deepEqual(findComp(engine, '=1000/SUP-UNHOSTED').geometry.origin, { x: 5000, y: 5000, z: 0 });
    assert.equal(await engine.undoAsync(), true);
    assert.deepEqual(findComp(engine, '=1000/SUP-HOSTED').geometry.origin, { x: 1700, y: 0, z: 0 });

    // 2. rotateNetwork (+90 deg about Z around origin)
    await engine.executeNetwork({
      type: 'rotateNetwork',
      routeId: pipe1Route.id,
      pivot: { x: 0, y: 0, z: 0 },
      axis: 'Z',
      angle: 90,
    });
    const rotPos = findComp(engine, '=1000/SUP-HOSTED').geometry.origin;
    assert.ok(Math.hypot(rotPos.x - 0, rotPos.y - 1700, rotPos.z - 0) < 1e-6);
    assert.deepEqual(findComp(engine, '=1000/SUP-UNHOSTED').geometry.origin, { x: 5000, y: 5000, z: 0 });
    assert.equal(await engine.undoAsync(), true);

    // 3. copyNetwork (+1000 Z)
    const copyRes = await engine.executeNetwork({
      type: 'copyNetwork',
      routeId: pipe2Route.id,
      copyId: 'cp1',
      dx: 0,
      dy: 0,
      dz: 1000,
    });
    const copiedSup = copyRes.components.find((c) => c.type === 'SUPPORT');
    assert.ok(copiedSup, 'copyNetwork copies advisory-hosted support');
    assert.deepEqual(copiedSup.geometry.origin, { x: 1700, y: 0, z: 1000 });
    assert.equal(copiedSup.metadata?.advisoryHostRouteId, copyRes.activeRouteId);
    assert.notEqual(copiedSup.metadata.advisoryHostSegmentId,hostedInit.metadata.advisoryHostSegmentId);
    assert.ok(resolveAdvisoryHost(copiedSup,copyRes.routes));
    assert.equal(copiedSup.attributes?.ROUTE_ID, undefined);
    assert.equal(copiedSup.metadata?.source?.routeId, undefined, 'copy must not promote inferred host to authoritative source custody');
    assert.deepEqual(copiedSup.metadata?.portRefs||{}, hostedInit.metadata?.portRefs||{});
    assert.equal(findComp(engine, '=1000/SUP-HOSTED').metadata.advisoryHostRouteId, hostRouteId);
    assert.equal(copyRes.components.filter((c) => c.type === 'SUPPORT').length, 1, 'unhosted support is not copied');
    assert.equal(await engine.undoAsync(), true);

    // 4. moveBranch rigidly moves downstream route hosting SUP-HOSTED (+250 Y)
    await engine.executeNetwork({
      type: 'moveBranch',
      routeId: pipe1Route.id,
      segmentId: pipe1Route.segments[0].id,
      nodeId: pipe1Route.nodes[1].id,
      dx: 0,
      dy: 250,
      dz: 0,
    });
    assert.deepEqual(findComp(engine, '=1000/SUP-HOSTED').geometry.origin, { x: 1700, y: 250, z: 0 });
    assert.deepEqual(findComp(engine, '=1000/SUP-UNHOSTED').geometry.origin, { x: 5000, y: 5000, z: 0 });
    assert.equal(await engine.undoAsync(), true);

    // 5. fitSpan (endpoint extension) must NOT fail with 'Unbound engineering component'
    const lastSeg = pipe2Route.segments.at(-1);
    const endNode = pipe2Route.nodes.find((n) => n.id === lastSeg.to);
    const fitRes = await engine.executeNetwork({
      type: 'fitSpan',
      routeId: pipe2Route.id,
      segmentId: lastSeg.id,
      operation: 'endpoint',
      nodeId: endNode.id,
      point: { x: endNode.x + 300, y: endNode.y, z: endNode.z },
    });
    assert.ok(fitRes.routes.length > 0);
    assert.equal(
      fitRes.warnings.some((w) => /Unbound engineering component/i.test(w)),
      false,
    );
    const movedEnd = engine.getRoutes().find((r) => r.id === pipe2Route.id).nodes.find((n) => n.id === endNode.id);
    assert.equal(movedEnd.x, endNode.x + 300);
    assert.equal(await engine.undoAsync(), true);
  } finally {
    engine.dispose();
  }
});

const point=(x,y=0,z=0)=>({x,y,z});
const node=(id,x,y=0,z=0)=>({id,x,y,z});
function lifecycleModel(){
 const route={id:'rA',nodes:[node('n0',0),node('n1',1000),node('n2',2000)],segments:[{id:'s0',from:'n0',to:'n1',kind:'PIPE',uxmlSourceId:'source0'},{id:'s1',from:'n1',to:'n2',kind:'PIPE',uxmlSourceId:'source1'}],engineering:[]};
 const support={id:'support',type:'SUPPORT',geometry:{origin:point(1500)},attributes:{},metadata:{advisoryHostRouteId:'rA',advisoryHostSegmentId:'s1',advisoryHostSourceId:'source1',advisoryHostFraction:.5,advisoryHostStatus:'UNIQUE_GEOMETRIC_CANDIDATE'}};
 return {model:{routes:[route],components:[support],connections:[],guides:[]},selection:{activeRouteId:'rA',ids:['rA']},diagnostics:{}};
}
function apply(state,command){
 const capture=captureNetworkTransaction(state,command),result=prepareNetworkTransaction(capture);
 return {result,state:{...state,...mergeNetworkTransaction(state,capture,result)}};
}
test('F-C01 actual split and join retain segment provenance, station and support identity',()=>{
 const start=lifecycleModel(),split=apply(start,{type:'splitRoute',routeId:'rA',nodeId:'n1',segmentId:'s1',newRouteId:'rB',newNodeId:'nB',connectionId:'join'});
 assert.equal(split.state.model.routes.length,2);
 const c=split.state.model.components[0];
 assert.equal(c.metadata.advisoryHostRouteId,'rB');
 assert.equal(c.metadata.advisoryHostSegmentId,'s1');
 assert.equal(c.metadata.advisoryHostFraction,.5);
 assert.deepEqual(c.geometry.origin,point(1500));
 assert.equal(c.attributes.ROUTE_ID,undefined);
 assert.equal(start.model.components[0].metadata.advisoryHostRouteId,'rA');
 const joined=apply(split.state,{type:'joinRoutes',a:{routeId:'rA',nodeId:'n1'},b:{routeId:'rB',nodeId:'nB'},toleranceMm:0});
 assert.equal(joined.state.model.routes.length,1);
 assert.equal(joined.state.model.components[0].metadata.advisoryHostRouteId,'rA');
 assert.ok(resolveAdvisoryHost(joined.state.model.components[0],joined.state.model.routes));
});
test('F-C02 actual host deletion leaves support at source position, no later phantom movement',()=>{
 const start=lifecycleModel(),cut=apply(start,{type:'deletePipeScope',routeId:'rA',segmentId:'s1'});
 const c=cut.state.model.components[0];
 assert.deepEqual(c.geometry.origin,point(1500));
 assert.equal(c.metadata.advisoryHostRouteId,undefined);
 assert.equal(c.metadata.advisoryHostStatus,'UNRESOLVED');
 assert.ok(cut.result.warnings.some(w=>w.includes('advisory host unresolved')));
 const moved=apply(cut.state,{type:'translate',routeId:'rA',dx:0,dy:500,dz:0});
 assert.deepEqual(moved.state.model.components[0].geometry.origin,point(1500));
});
test('F-C03 legacy and explicit fixed support never silently follow invalid host',()=>{
 const start=lifecycleModel();
 const c=start.model.components[0];delete c.metadata.advisoryHostSegmentId;delete c.metadata.advisoryHostSourceId;
 const moved=apply(start,{type:'translate',routeId:'rA',dx:0,dy:500,dz:0});
 assert.deepEqual(moved.state.model.components[0].geometry.origin,point(1500,500));
 assert.equal(moved.state.model.components[0].metadata.advisoryHostSegmentId,'s1');
 c.fixed=true;
 const fixed=apply(start,{type:'translate',routeId:'rA',dx:0,dy:500,dz:0});
 assert.deepEqual(fixed.state.model.components[0].geometry.origin,point(1500));
 assert.equal(fixed.state.model.components[0].metadata.advisoryHostRouteId,undefined);
 assert.ok(fixed.result.warnings.some(w=>w.includes('physical position retained')));
});
test('F-C04 nonrigid route edits keep geometry, update valid station and never adopt another source',()=>{
 const start=lifecycleModel(),r=start.model.routes[0],c=start.model.components[0];
 const edit=next=>reconcileAdvisorySupports({command:{type:'scopedRoute'},originals:[r],components:[c]},{routes:[next],components:[],warnings:[]});
 const extended={...r,nodes:r.nodes.map(n=>n.id==='n2'?{...n,x:3000}:n)};
 const a=edit(extended).components[0];
 assert.equal(a.metadata.advisoryHostFraction,.25);assert.deepEqual(a.geometry.origin,point(1500));
 const shifted={...r,nodes:r.nodes.map(n=>n.id==='n2'?{...n,y:500}:n)};
 const b=edit(shifted).components[0];assert.equal(b.metadata.advisoryHostStatus,'UNRESOLVED');assert.deepEqual(b.geometry.origin,point(1500));
 const substitute={...r,segments:r.segments.map(s=>s.id==='s1'?{...s,uxmlSourceId:'unrelated'}:s)};
 assert.equal(edit(substitute).components[0].metadata.advisoryHostRouteId,undefined);
});
test('F-C05 valve port separation overrides catalogue mismatch in 18 axis/dimension combinations',()=>{
 for(const axis of ['x','y','z'])for(const sign of [-1,1])for(const faceToFaceMm of [400,500,600]){
  const g={ep1:point(100,200,300),ep2:point(100,200,300),faceToFaceMm};g.ep2[axis]+=sign*500;
  const span=schematicValveSpan(g);assert.equal(span.lengthMm,500);
  assert.equal(Boolean(span.warning),faceToFaceMm!==500);assert.equal(g.faceToFaceMm,faceToFaceMm);
 }
 assert.equal(schematicValveSpan({ep1:point(0),ep2:point(0),faceToFaceMm:500}).lengthMm,null);
 assert.equal(schematicValveSpan({faceToFaceMm:500}).lengthMm,500);
});
test('F-G01 native project compact save/reopen retains advisory identity and unresolved state',()=>{
 const start=lifecycleModel(),split=apply(start,{type:'splitRoute',routeId:'rA',nodeId:'n1',segmentId:'s1',newRouteId:'rB',newNodeId:'nB',connectionId:'join'});
 const reopen=parseProject(serializeProject(createProject(split.state),{compact:true})).project;
 assert.deepEqual(reopen.model.components[0],split.state.model.components[0]);
 assert.ok(resolveAdvisoryHost(reopen.model.components[0],reopen.model.routes));
 const cut=apply(split.state,{type:'deletePipeScope',routeId:'rB',segmentId:'s1'});
 assert.equal(parseProject(serializeProject(createProject(cut.state))).project.model.components[0].metadata.advisoryHostStatus,'UNRESOLVED');
});
test('F-G02 real engine delete preview/apply/undo/redo publishes support change atomically',async()=>{
 const h=readStagedSjson(makeManagedStageEnvelope(),'envelope.json'),engine=createRouteEngine();
 try{
  engine.replaceProject(h.project,{takeFreshUxmlModelOwnership:true});
  const c=findComp(engine,'=1000/SUP-HOSTED'),command={type:'deletePipeScope',routeId:c.metadata.advisoryHostRouteId,segmentId:c.metadata.advisoryHostSegmentId};
  const preview=await engine.previewNetwork(command);
  assert.equal(preview.components.find(x=>x.id===c.id).metadata.advisoryHostStatus,'UNRESOLVED');
  assert.equal(findComp(engine,c.id).metadata.advisoryHostStatus,'UNIQUE_GEOMETRIC_CANDIDATE');
  await engine.executeNetwork(command);
  assert.equal(findComp(engine,c.id).metadata.advisoryHostStatus,'UNRESOLVED');
  assert.equal(await engine.undoAsync(),true);
  assert.deepEqual(findComp(engine,c.id).metadata,c.metadata);
  assert.equal(await engine.redoAsync(),true);
  assert.equal(findComp(engine,c.id).metadata.advisoryHostStatus,'UNRESOLVED');
 }finally{engine.dispose();}
});

test('F-C06 direct and prepared route deletion invalidate host atomically without losing support',async()=>{
 for(const mode of ['sync','async'])for(const scope of ['segment','node','route']){
  const engine=createRouteEngine();
  try{
   engine.replaceProject(createProject(lifecycleModel()));
   const payload={routeId:'rA',...(scope==='segment'?{segmentId:'s1'}:scope==='node'?{nodeId:'n2'}:{})};
   const cmd=createCommand(CommandTypes.ROUTE_DELETE,payload);
   if(mode==='sync')engine.execute(cmd);else await engine.executeAsync(cmd);
   const after=findComp(engine,'support');
   assert.equal(after.metadata.advisoryHostStatus,'UNRESOLVED');assert.equal(after.metadata.advisoryHostRouteId,undefined);assert.deepEqual(after.geometry.origin,point(1500));
   assert.ok(engine.getState().diagnostics.networkWarnings.some(w=>w.includes('advisory host unresolved')));
   assert.equal(await engine.undoAsync(),true);assert.equal(findComp(engine,'support').metadata.advisoryHostSegmentId,'s1');
   assert.equal(await engine.redoAsync(),true);assert.equal(findComp(engine,'support').metadata.advisoryHostStatus,'UNRESOLVED');
  }finally{engine.dispose();}
 }
});
test('F-C07 independent support move updates its station or invalidates host, both command paths',async()=>{
 for(const mode of ['sync','async']){
  const engine=createRouteEngine();try{
   engine.replaceProject(createProject(lifecycleModel()));
   const run=delta=>{const cmd=createCommand(CommandTypes.EDIT_INLINE_COMPONENT,{id:'support',operation:'translate',delta});return mode==='sync'?engine.execute(cmd):engine.executeAsync(cmd);};
   await run(point(250));assert.equal(findComp(engine,'support').metadata.advisoryHostFraction,.75);
   await run(point(0,100));const c=findComp(engine,'support');assert.deepEqual(c.geometry.origin,point(1750,100));assert.equal(c.metadata.advisoryHostRouteId,undefined);assert.equal(c.metadata.advisoryHostStatus,'UNRESOLVED');
   assert.ok(engine.getState().diagnostics.networkWarnings.some(w=>w.includes('independent movement')));
   await engine.undoAsync();assert.equal(findComp(engine,'support').metadata.advisoryHostFraction,.75);
  }finally{engine.dispose();}
 }
});
test('F-C08 partial-node rotation follows only proven rigid host, preserves unrelated and fixed positions',()=>{
 const start=lifecycleModel(),command={type:'rotateNodes',routeId:'rA',pivot:point(1000),axis:'Z',angle:90,nodeIds:['n1','n2']};
 const rotated=apply(start,command),c=rotated.state.model.components[0];
 assert.ok(Math.hypot(c.geometry.origin.x-1000,c.geometry.origin.y-500,c.geometry.origin.z)<1e-6);
 assert.ok(resolveAdvisoryHost(c,rotated.state.model.routes));
 const fixed=lifecycleModel();fixed.model.components[0].fixed=true;
 const held=apply(fixed,command).state.model.components[0];assert.deepEqual(held.geometry.origin,point(1500));assert.equal(held.metadata.advisoryHostStatus,'UNRESOLVED');
 const partial=apply(start,{...command,pivot:point(0),nodeIds:['n2']}).state.model.components[0];assert.deepEqual(partial.geometry.origin,point(1500));assert.equal(partial.metadata.advisoryHostStatus,'UNRESOLVED');
});
test('F-G03 stale saved advisory hint warns on load, never becomes authoritative topology',()=>{
 const stale=lifecycleModel();stale.model.components[0].metadata.advisoryHostSegmentId='missing';
 const read=parseProject(serializeProject(createProject(stale)));
 assert.ok(read.warnings.some(w=>w.includes('saved advisory host unresolved')));
 const c=read.project.model.components[0];assert.equal(c.attributes.ROUTE_ID,undefined);assert.deepEqual(c.geometry.origin,point(1500));
});
