import test from 'node:test';
import assert from 'node:assert/strict';
import { readStagedSjson } from '../formats/sjson/staged-sjson-import.js';
import { createRouteEngine } from '../editor/route-engine.js';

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
