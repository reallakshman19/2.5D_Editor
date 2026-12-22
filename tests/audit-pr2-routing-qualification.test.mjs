import {workerGeometryType,bendBuffers} from '../geometry/annular-wall-kernel.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {routeModelToComponents} from '../editor/route-engine-utils.js';
import {buildEngineeringExportGraph} from '../formats/engineering/export-graph.js';
import {writeEngineeringPcf} from '../formats/pcf/engineering-pcf-writer.js';
import {createRouteEngine} from '../editor/route-engine.js';
import {commitPreparedLine} from '../hud/prepared-route-actions.js';
import {appendRouteRecord} from '../editor/route-append-record.js';
import {resolveEngineeringSnap} from '../js/renderer/engineering-hud-snap.js';
import {prepareNativeUxmlAdapter} from '../formats/uxml/ceg-uxml-writer.js';
import {buildMesh} from '../domains/piping/geometry-builder.js';

const p=(x,y,z=0)=>({x,y,z});
const spec={size:'NPS4',odMm:114.3,wallThicknessMm:6.02,materialDensityKgM3:7850};
const model=(points=[p(0,0),p(3000,0),p(3000,2000)],overrides={})=>({
 routes:[{id:'r',spec:{...spec,...overrides},nodes:points.map((q,i)=>({id:'n'+i,...q})),segments:points.slice(1).map((_,i)=>({id:'s'+i,from:'n'+i,to:'n'+(i+1),kind:'PIPE'}))}],components:[],guides:[]
});
const blocks=(text,type)=>text.split('\n').filter(x=>x===type).length;
const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
const pcf=m=>writeEngineeringPcf(buildEngineeringExportGraph({model:m}));
const append=(route,to,extra={})=>appendRouteRecord(route,{payload:{to,mergeCollinear:true,...extra}}).route;

test('T1.1-D1 default manual corner exports no invented physical elbow',()=>{
 const m=model(),out=pcf(m);
 assert.equal(blocks(out.text,'PIPE'),2);
 assert.equal(blocks(out.text,'ELBOW'),0);
 assert.ok(out.warnings.some(w=>/corner|elbow/i.test(w)));
 const live=routeModelToComponents(m.routes),e=live.find(c=>c.type==='ELBOW');
 if(e)for(const visualProfile of ['3d','draft2d','stick'])assert.equal(buildMesh(e,'NavisDark',{visualProfile}),null,'preview must not overlap physical pipe in '+visualProfile);
});
test('T1.1-D3 real HUD prepared collinear continuation is one pipe and undo/redo preserve geometry',async()=>{
 const engine=createRouteEngine(),shell={getRouteEngine:()=>engine};
 try{
  const run=async(text,anchor,routeId)=>commitPreparedLine({draft:{commandText:text,anchorPoint:anchor,routeId,cornerMode:'manual',size:'100'}},shell,()=>true);
  const first=await run('X3000',p(0,0),null);
  const previous=engine.getRoutes()[0],sid=previous.segments[0].id;
  await run('X2000',first.anchorPoint,first.routeId);
  const r=engine.getRoutes()[0];assert.equal(r.segments.length,1);assert.equal(r.segments[0].id,sid);
  assert.equal(r.nodes.at(-1).x,5000);assert.equal(blocks(pcf({routes:[r]}).text,'PIPE'),1);
  assert.equal(previous.nodes.at(-1).x,3000,'immutable history');
  engine.undo();assert.equal(engine.getRoutes()[0].nodes.at(-1).x,3000);
  engine.redo();assert.equal(engine.getRoutes()[0].nodes.at(-1).x,5000);
 }finally{engine.dispose?.();}
});
for(const [name,points] of [
 ['plan 90',[p(0,0),p(3000,0),p(3000,2000)]],
 ['vertical 90',[p(0,0),p(3000,0),p(3000,0,2000)]],
 ['45',[p(0,0),p(3000,0),p(4500,1500)]],
 ['oblique 3D',[p(0,0),p(3000,0),p(4300,1500,700)]]
])test('explicit radius exact tangent and PCF continuity: '+name,()=>{
 const m=model(points,{bendRadiusMm:250}),rows=routeModelToComponents(m.routes,[],[],null,{trimAtElbows:true});
 const [a,b,e]=rows;assert.equal(e.type,'ELBOW');
 assert.ok(distance(a.geometry.ep2,e.geometry.ep1)<1e-8);assert.ok(distance(b.geometry.ep1,e.geometry.ep2)<1e-8);
 assert.equal(e.geometry.bendRadiusMm,250);
 const out=pcf(m);assert.equal(blocks(out.text,'ELBOW'),1);
 const graph=buildEngineeringExportGraph({model:m});assert.equal(graph.topologyLinks.filter(l=>l.metadata.kind==='engineering-elbow').length,2);
});
test('invalid or overlapping explicit bends do not publish phantom elbows',()=>{
 for(const m of [model(undefined,{bendRadiusMm:10000}),model([p(0,0),p(3000,0),p(3000,300),p(6000,300)],{bendRadiusMm:250})]){
  const out=pcf(m);assert.equal(blocks(out.text,'ELBOW'),0);assert.ok(out.warnings.length);
 }
});
test('collinear merge refuses protected nodes, stations, fixed nodes, source identities, spec changes, turns and reversals',()=>{
 const base=()=>model([p(0,0),p(3000,0)]).routes[0];
 const cases=[
  [r=>r,{protectedPorts:['n1']},p(5000,0)],
  [r=>({...r,engineering:[{id:'S',type:'SUPPORT',anchor:{segmentId:'s0',fraction:.5}}]}),{},p(5000,0)],
  [r=>({...r,nodes:r.nodes.map(n=>n.id==='n1'?{...n,fixed:true}:n)}),{},p(5000,0)],
  [r=>({...r,segments:[{...r.segments[0],nativeSource:{copyOnly:true}}]}),{},p(5000,0)],
  [r=>r,{properties:{size:'150'}},p(5000,0)],
  [r=>r,{hasUnboundRouteComponents:true},p(5000,0)],
  [r=>r,{},p(3000,2000)],
  [r=>r,{},p(1000,0)],
  [r=>r,{segmentId:'explicit'},p(5000,0)]
 ];
 for(const [transform,extra,to] of cases){const input=transform(base()),result=append(input,to,extra);assert.equal(result.segments.length,2,JSON.stringify(extra)+JSON.stringify(to));}
});
test('unconstrained forward collinear continuation preserves segment and end identity',()=>{
 for(const v of [p(1,0),p(0,1),p(0,0,1),p(-1,2,3)]){
  const q=t=>p(v.x*t,v.y*t,v.z*t),r=model([q(0),q(1000)]).routes[0],out=append(r,q(3000));
  assert.equal(out.segments.length,1);assert.equal(out.nodes.length,2);assert.equal(out.segments[0],r.segments[0]);assert.equal(out.nodes.at(-1).id,'n1');
  assert.equal(distance(out.nodes.at(-1),q(3000)),0);assert.equal(distance(r.nodes.at(-1),q(1000)),0);
 }
});

test('visual corners remain advisory in native UXML and cannot create phantom endpoint snaps',()=>{
 const m=model(),rows=routeModelToComponents(m.routes),e=rows.find(c=>c.type==='ELBOW');
 const hit=resolveEngineeringSnap({engine:{getDerivedComponents:()=>rows},rawPoint:e.geometry.ep1,modes:['END'],tolerance:1,pixels:14});
 assert.equal(hit,null);
 const misleading={...e,geometry:{...e.geometry,odMm:114.3,wallThicknessMm:6.02}};
 assert.equal(workerGeometryType(misleading),false);assert.equal(bendBuffers(misleading,{}),null);
 const adapter=prepareNativeUxmlAdapter(buildEngineeringExportGraph({model:m})),preview=adapter.components.find(c=>c.type==='ELBOW');
 assert.equal(preview.derived.engineeringGeometryStatus,'VISUAL_CORNER_ONLY');assert.deepEqual(preview.segmentIds,[]);assert.deepEqual(preview.portIds,[]);
});
test('catalogue-resolved route continuation retains exact ports, no overlap, and authored section',async()=>{
 const engine=createRouteEngine(),origin=p(0,0),turn=p(3000,0);
 try{
  engine.createPolyline([origin,turn],spec);const r=engine.getRoutes()[0];
  const row={id:'fixture-elbow-90',source:'fixture/ELBOW_90.csv',angle:90,centerToEnd:152.4,odMm:114.3,wallThicknessMm:6.02,size:'NPS4'};
  const shell={getRouteEngine:()=>engine,prepareCatalogue:async()=>{},resolveComponent:q=>({ok:true,source:'pipe-component-data',resolved:row})};
  await commitPreparedLine({draft:{routeId:r.id,anchorPoint:turn,commandText:'Y2000',cornerMode:'catalogue'}},shell,()=>true);
  const model=engine.getState().model,rows=engine.getDerivedComponents(),e=rows.find(c=>c.type==='ELBOW'),p1=rows.find(c=>c.type==='PIPE'),p2=rows.filter(c=>c.type==='PIPE')[1];
  assert.ok(distance(e.geometry.ep1,p1.geometry.ep2)<1e-8);assert.ok(distance(e.geometry.ep2,p2.geometry.ep1)<1e-8);
  assert.equal(e.geometry.odMm,row.odMm);assert.equal(blocks(pcf(model).text,'ELBOW'),1);
  const mesh=buildMesh(e,'NavisDark',{visualProfile:'3d'});assert.ok(mesh?.isMesh);mesh.geometry.dispose();mesh.material.dispose();
 }finally{engine.dispose?.();}
});
test('prepared capture protects an explicit cross-route connection during collinear continuation',async()=>{
 const {captureRouteCommand,prepareRouteCommand}=await import('../editor/scoped-route-command.js');
 const {createCommand,CommandTypes}=await import('../editor/command-types.js');
 const r=model([p(0,0),p(3000,0)]).routes[0],other={...model([p(3000,0),p(3000,2000)]).routes[0],id:'other'};
 const state={model:{routes:[r,other],connections:[{id:'join',a:{routeId:'r',nodeId:'n1'},b:{routeId:'other',nodeId:'n0'}}],components:[]},selection:{activeRouteId:'r'}};
 const capture=captureRouteCommand(state,[createCommand(CommandTypes.ROUTE_SEGMENT_ADD,{routeId:'r',mergeCollinear:true,to:p(5000,0)})]);
 const out=prepareRouteCommand(capture).route;assert.equal(out.segments.length,2);assert.equal(out.nodes.find(n=>n.id==='n1').x,3000);
});

test('real authority-worker LINE continuation publishes one span and restores it through history',async()=>{
 const {createRuntimeSettings}=await import('../core/engineering/runtime-settings.js');
 const {liveWorker}=await import('./engineering-live-worker-adapter.mjs');
 const settings=createRuntimeSettings();settings.update({hydrationThreshold:1});
 const engine=createRouteEngine({liveAuthority:{settings,workerFactory:liveWorker,streamThreshold:1}});
 try{
  engine.createPolyline([p(0,0),p(3000,0)],spec);
  const before=engine.getActiveRoute(),shell={getRouteEngine:()=>engine};
  await commitPreparedLine({draft:{routeId:before.id,anchorPoint:before.nodes.at(-1),commandText:'X2000',cornerMode:'manual'}},shell,()=>true);
  assert.equal(engine.getLastProfile()?.authority,'worker');
  assert.equal(engine.getActiveRoute().segments.length,1);assert.equal(engine.getActiveRoute().nodes.at(-1).x,5000);
  await engine.undoAsync();assert.equal(engine.getActiveRoute().nodes.at(-1).x,3000);
  await engine.redoAsync();assert.equal(engine.getActiveRoute().nodes.at(-1).x,5000);
 }finally{engine.dispose();}
});

test('omitted visual corner cannot leave a dangling portable PCF port reference',()=>{
 const graph=buildEngineeringExportGraph({model:model()}),rows=Object.values(graph.components),e=rows.find(c=>c.type==='ELBOW'),pipe=rows.find(c=>c.type==='PIPE');
 graph.topologyLinks=[{anchorIds:[pipe.anchorIds[0],e.anchorIds[0]],metadata:{kind:'legacy-visual-link'}}];
 const result=writeEngineeringPcf(graph);assert.equal(blocks(result.text,'ELBOW'),0);
 assert.ok(!result.text.includes('ENGINEERING-PORT-LINKS'));assert.ok(result.warnings.some(w=>w.includes('legacy-visual-link')));
});
