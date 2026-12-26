import test from 'node:test';
import assert from 'node:assert/strict';
import {EngineeringDiagnostics} from '../core/engineering/network-diagnostics.js';
import {PipeClearanceIndex} from '../core/engineering/pipe-clearance-review.js';
import {ClearanceReviewClient, clearanceBasis} from '../runtime/engineering/clearance-review-client.js';
import {liveWorker} from './engineering-live-worker-adapter.mjs';
import {interferenceModel, observeDiagnostics, branchFixture} from './smart2d-qualification-fixtures.mjs';

function diagnosticsFor(model) {
  const diagnostics = new EngineeringDiagnostics();
  for (const route of model.routes) diagnostics.updateRoute(route);
  diagnostics.updateConnections(model.connections || []);
  diagnostics.updateInline(model.components || []);
  return diagnostics;
}
const done = review => { while (!review.status().complete) review.advance(); return review.status(); };

test('resumable 3D bounds pass finds the 100k witness exactly once and reuses unaffected partitions', async () => {
  const model = interferenceModel(100000,true), diagnostics = diagnosticsFor(model), index = new PipeClearanceIndex();
  const initial = await diagnostics.prepare(), review = await index.createReview(initial);
  const partial = review.advance({maxWork:12000});
  assert.equal(partial.complete,false);
  assert.ok(partial.coveredPipes > 0 && partial.coveredPipes < initial.topology.pipeCount);
  assert.deepEqual(review.status(),partial);
  const complete = done(review);
  assert.equal(complete.coveredPipes,100005);
  assert.equal(complete.overlapCount,1);
  const [finding] = review.report().rows;
  assert.deepEqual([finding.routeId,finding.otherRouteId].sort(),['witness-200','witness-240']);
  assert.deepEqual([finding.witness.axialOverlapMm,finding.witness.radialOverlapMm],[1000,60]);
  assert.equal(review.report({kind:'topology'}).omitted>0,true);
  const witness = model.routes.find(route=>route.id==='witness-240');
  diagnostics.updateRoute({...witness,nodes:witness.nodes.map(node=>({...node,y:node.y+500}))});
  const moved = await index.createReview(await diagnostics.prepare());
  const after = done(moved);
  assert.equal(after.overlapCount,0);
  assert.deepEqual(moved.report().rows,[]);
  assert.equal(after.cache.rebuiltRoutes,1);
  assert.ok(after.cache.reused>1000 && after.cache.evaluated<5);
  assert.ok(after.cache.bytes<=16*1048576);

  diagnostics.updateConnections(model.connections.filter(link=>link.id!=='scale-link-3'));
  const separated = await diagnostics.prepare();
  assert.equal(separated.topology.networkCount,initial.topology.networkCount+1);
  assert.equal(separated.reusedRoutes,model.routes.length);
  assert.equal(done(await index.createReview(separated)).cache.reused,0);
});

test('cross-partition and long-span comparisons match all individual two-pipe reference assessments', async () => {
  const spans = [];
  for(let i=0;i<86;i++){
    const x=4100*i,y=i%5*170,z=i%4*25;
    const routeId='r-'+i;
    spans.push({id:routeId,spec:{odMm:120},nodes:[{id:'a',x,y,z},{id:'b',x:x+20+(i%4)*280,z,y:y+40}],
      segments:[{id:'s',from:'a',to:'b',kind:'PIPE'}]});
    if(i%7===0) spans.push({id:routeId+'-peer',spec:{odMm:100},nodes:[{id:'a',x:x+70,y:y+20,z:z+6},{id:'b',x:x+160,y:y+60,z:z+6}],
      segments:[{id:'s',from:'a',to:'b',kind:'PIPE'}]});
  }
  spans.push({id:'long',spec:{odMm:80},nodes:[{id:'a',x:-3000,y:0,z:0},{id:'b',x:480000,y:0,z:0}],
    segments:[{id:'s',from:'a',to:'b',kind:'PIPE'}]});
  const expected = [];
  for(let i=0;i<spans.length;i++) for(let j=i+1;j<spans.length;j++){
    const pair=[spans[i],spans[j]];
    const result=await observeDiagnostics({routes:pair});
    if(result.counts.PIPE_OVERLAP)expected.push(pair.map(route=>route.id).sort().join('/'));
  }
  const diagnostics = diagnosticsFor({routes:spans});
  const review = await new PipeClearanceIndex().createReview(await diagnostics.prepare(),{cacheBytes:0});
  const result = done(review);
  assert.ok(expected.length>5);
  assert.equal(result.cache.bytes,0);
  assert.deepEqual(review.report({limit:2000}).rows.map(row=>[row.routeId,row.otherRouteId].sort().join('/')).sort(),expected.sort());
});

test('clearance worker pages, cancels and guards a retired revision without reloading authored routes', async () => {
  const {model} = branchFixture({withMate:true});
  const worker=()=>liveWorker('../runtime/engineering/diagnostics-worker.js');
  const client = new ClearanceReviewClient({workerFactory:worker});
  try {
    const first=await client.begin(clearanceBasis(model),10);
    assert.equal(first.modelRevision,10);
    assert.equal(first.progress.coveredPipes,0);
    assert.equal(first.networkCount,2);
    assert.equal(first.transport.fullRoutes,2);
    assert.ok((await client.page(first.reviewId,'topology',0,2)).listed>2);
    await client.cancel(first.reviewId);
    await assert.rejects(client.advance(first.reviewId),/expired/);
    const saved=await client.begin(clearanceBasis(model),11);
    assert.equal(saved.transport.fullRoutes,0);
    assert.equal(saved.transport.batches,0);
    assert.equal(saved.progress.cache.reusedRoutes,2);
    const outcome=await client.advance(saved.reviewId);
    assert.equal(outcome.complete,true);
    assert.equal(outcome.coveredPipes,3);
  } finally { client.dispose(); }
});
