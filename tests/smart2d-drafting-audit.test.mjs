import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRouteEngine} from '../editor/route-engine.js';
import {findSourceEndpoints} from '../editor/source-endpoint-search.js';
import {routeAttachmentToComponent,segmentSpecificationProjection} from '../editor/route-engine-utils.js';
import {EngineeringDiagnostics} from '../core/engineering/network-diagnostics.js';
import {EngineeringInventory} from '../core/engineering/inventory.js';
import {createProject,parseProject,serializeProject} from '../core/engineering/project-format.js';
import {buildEngineeringExportGraph} from '../formats/engineering/export-graph.js';
import {serializeEngineeringUxml} from '../formats/engineering/export-uxml.js';
import {valveOperatorCommand,valveOperatorDirection} from '../core/engineering/valve-operator.js';
import {compileEditorFitting} from '../domains/piping/graphic-mapping.js';
import {buildDraft2dValve,centreLinePieces,draftOutlinePieces,VERTICAL_MARK_VERTICES} from '../domains/piping/draft2d-renderer.js';
import {createCatalogueLibrary} from '../data/catalogue/library.js';
import {planPartChange} from '../core/engineering/part-change-plan.js';
import {comparePipeSchedules,preferredPipeSizeSteps} from '../core/engineering/pipe-selection-order.js';
import {nextSize} from '../core/engineering/part-change-basis.js';
import {PCD_REVISION} from '../data/catalogue/source-pin.js';
import {EngineeringProjectClient} from '../runtime/engineering/project-client.js';

const point=(x,y=0,z=0)=>({x,y,z});
const node=(id,...xyz)=>({id,...point(...xyz)});
const span=(id,from,to,properties)=>({id,from,to,kind:'PIPE',...(properties?{properties}:{})});
const modelOf=(...routes)=>({routes,components:[],guides:[],connections:[]});
async function diagnostics(model) {
  const value=new EngineeringDiagnostics();
  for(const route of model.routes)value.updateRoute(route);
  value.updateConnections(model.connections||[]);
  value.updateInline(model.components||[]);
  return value.result();
}

test('a genuine tee face can link separate lines and reach native export',async()=>{
  const header={id:'header',spec:{pipeline:'H-01',size:'100',odMm:114.3},nodes:[
    node('start',0),node('in',700),node('out',1300),node('end',2000),node('tap',1000,200),
  ],segments:[span('left','start','in'),span('right','out','end')],engineering:[{
    id:'T',type:'TEE',payload:{id:'T',component:'TEE',size:'100',branchSize:'80',length:600,branchLength:200},
    anchor:null,ports:{runIn:'in',runOut:'out',branch:'tap'},lastPoint:point(1000),
  }]};
  const branch={id:'branch',spec:{pipeline:'B-01',size:'80',odMm:88.9},
    nodes:[node('start',1000,200),node('end',1000,900)],segments:[span('leg','start','end')]};
  const engine=createRouteEngine();
  try{
    engine.replaceProject({model:modelOf(header,branch)});
    const original=engine.getState().model;
    const hits=findSourceEndpoints(original.routes,'branch',branch.nodes[0],0);
    assert.deepEqual(hits.map(({routeId,nodeId,kind})=>({routeId,nodeId,kind})),[{routeId:'header',nodeId:'tap',kind:'branch'}]);
    const a={routeId:'branch',nodeId:'start'},b={routeId:'header',nodeId:'tap'};
    const before=await diagnostics(original);
    assert.equal(before.networkCount,2);
    assert.equal(before.counts.OPEN_END,5);
    await assert.rejects(engine.executeNetwork({type:'linkBranch',a:{...a,nodeId:'end'},b,toleranceMm:0}),/outside connection tolerance/);
    assert.equal(engine.getState().model,original);
    await engine.executeNetwork({type:'linkBranch',id:'join',a,b,toleranceMm:0});
    const after=engine.getState().model;
    assert.equal(after.connections.length,1);
    assert.deepEqual(after.routes,original.routes);
    assert.equal(findSourceEndpoints(after.routes,'branch',branch.nodes[0],0,{connections:after.connections}).length,0);
    const report=await diagnostics(after);
    assert.equal(report.networkCount,1);
    assert.equal(report.counts.OPEN_END,3);
    const exported=buildEngineeringExportGraph({model:after}).topologyLinks.find(link=>link.metadata?.connectionId==='join');
    assert.equal(exported.anchorIds.length,2);
    await engine.undoAsync();
    assert.equal(engine.getState().model.connections.length,0);
  }finally{engine.dispose();}
});

test('line properties and a support tag commit atomically and export the host size',async()=>{
  const support={id:'support',type:'SUPPORT',payload:{id:'support',component:'SUPPORT',supportName:'PS-4'},
    anchor:{segmentId:'leg',fraction:.5},lastPoint:point(500)};
  const route={id:'line',spec:{pipeline:'A-01',size:'300',rating:'600'},nodes:[node('a',0),node('b',1000)],
    segments:[span('leg','a','b',{size:'250',schedule:'40',odMm:273,wallThicknessMm:9.27})],engineering:[support]};
  const engine=createRouteEngine();
  try{
    engine.replaceProject({model:modelOf(route)});
    const run={type:'editLineProperties',routeId:'line',lineNumber:'A-02',
      values:[{key:'pipingClass',value:'CS600-A106B'},{key:'temperature1C',value:250},{key:'pressure1KPa',value:1500}],
      component:{id:'support',values:[{key:'supportName',value:'S-04'}]}};
    const original=engine.getState().model;
    await assert.rejects(engine.executeNetwork({...run,values:[...run.values,{key:'insulationThickness',value:-1}]}),/Invalid line property/);
    assert.equal(engine.getState().model,original);
    await engine.executeNetwork(run);
    const snapshot=parseProject(serializeProject(createProject(engine.getState(),'Site A / Line 2'))).project;
    const edited=snapshot.model.routes[0],part=routeAttachmentToComponent(edited,edited.engineering[0]);
    assert.equal(edited.spec.pipeline,'A-02');
    assert.equal(edited.spec.temperature1C,250);
    assert.equal(edited.spec.pressure1KPa,1500);
    assert.equal(edited.segments[0].properties.size,'250');
    assert.equal(part.attributes['SUPPORT-NAME'],'S-04');
    assert.equal(part.attributes.SIZE,'250');
    assert.deepEqual(part.metadata.inventoryHostPipe,{odMm:273,wallMm:9.27});
    const inventory=new EngineeringInventory();
    inventory.updateRoute(edited);
    assert.equal(inventory.result().supports[0].tag,'S-04');
    const uxml=serializeEngineeringUxml({projectName:snapshot.name,model:snapshot.model});
    assert.equal(uxml.filename,'Site A - Line 2.uxml');
    assert.match(uxml.text,/S-04/);
    assert.match(uxml.text,/CS600-A106B/);
    await engine.undoAsync();
    assert.deepEqual(engine.getState().model,original);
  }finally{engine.dispose();}
});

test('one valve operator frame drives Draft 2D and the solid fitting',async()=>{
  const fitting={id:'valve',type:'VALVE',payload:{id:'valve',component:'VALVE',subtype:'GATE',size:'100',length:200,odMm:114.3},
    ports:{runIn:'in',runOut:'out'},lastPoint:point(100),geometryStatus:'SPAN_MATCHED'};
  const route={id:'line',spec:{size:'100'},nodes:[node('in',0),node('out',200)],segments:[],engineering:[fitting]};
  const engine=createRouteEngine();
  try{
    engine.replaceProject({model:modelOf(route)});
    const original=engine.getRoutes()[0];
    await engine.executePrepared([valveOperatorCommand(routeAttachmentToComponent(original,original.engineering[0]),90)]);
    const updated=engine.getRoutes()[0],valve=routeAttachmentToComponent(updated,updated.engineering[0]);
    assert.deepEqual(updated.nodes,original.nodes);
    const operator=valveOperatorDirection(valve.geometry);
    assert.ok(Math.abs(operator.y+1)<1e-8&&Math.abs(operator.z)<1e-8);
    assert.deepEqual(compileEditorFitting(valve,'NORMAL').operatorDir,[0,-1,0]);
    const draft=buildDraft2dValve(valve);
    const stem=draft.children.at(-1).geometry.getAttribute('position');
    assert.ok(Math.abs(stem.getY(1)-stem.getY(0))<1e-8);
    assert.ok(stem.getZ(1)>stem.getZ(0));
    assert.match(serializeEngineeringUxml({model:engine.getState().model}).text,/ENGINEERING-VALVE-OPERATOR-CLOCK-DEG/);
  }finally{engine.dispose();}
});

test('a reducer run resizes a stale authored elbow using two catalogue tangent legs',async()=>{
  const reducer={id:'R',type:'REDUCER',ports:{runIn:'big',runOut:'small'},anchor:null,lastPoint:point(2101.5),
    payload:{id:'R',component:'REDUCER',subtype:'CONCENTRIC',size:'300',branchSize:'250',length:203,odMm:323.8,reducerSmallOdMm:273,schedule:'40'}};
  const elbow={id:'E',type:'ELBOW',ports:{runIn:'t1',runOut:'t2',center:'cp'},anchor:null,lastPoint:point(5000),
    payload:{id:'E',component:'ELBOW',subtype:'LR',size:'300',schedule:'40',endType:'BW',length:457,centerToEnd:457,angle:90,rating:'',odMm:323.8}};
  const route={id:'R-01',spec:{size:'300',schedule:'40',rating:'600',odMm:323.8,wallThicknessMm:10.31},nodes:[
    node('start',0),node('big',2000),node('small',2203),node('t1',4543),node('cp',5000),node('t2',5000,457),node('end',5000,2000),
  ],segments:[span('s1','start','big'),span('s2','small','t1'),span('s3','t2','end')],engineering:[reducer,elbow]};
  const library=createCatalogueLibrary({read:async name=>JSON.parse(await readFile(new URL('../data/catalogue/snapshot/'+name,import.meta.url),'utf8'))});
  const engine=createRouteEngine();
  try{
    engine.replaceProject({model:modelOf(route)});
    assert.equal((await diagnostics(engine.getState().model)).counts.FITTING_PORT_SIZE_MISMATCH,1);
    const plan=await planPartChange(engine.getState().model,{parts:[{routeId:route.id,id:'R'}],scope:'REDUCER_RUN',to:{size:'250'}},{library});
    assert.equal(plan.blocked,false,JSON.stringify(plan.rows));
    await engine.executeNetwork(plan.command);
    const updated=engine.getRoutes()[0],fitting=routeAttachmentToComponent(updated,updated.engineering.find(e=>e.id==='E'));
    assert.equal(fitting.attributes.SIZE,'250');
    assert.equal(fitting.attributes.RATING,'600');
    assert.equal(fitting.attributes['ENGINEERING-RATING-BASIS'],'LINE_CONTEXT');
    assert.equal(fitting.attributes['ENGINEERING-PLACEMENT-STATUS'],'SPAN_MATCHED');
    assert.deepEqual(fitting.metadata.placement.installedLegLengthsMm,[381,381]);
    assert.equal(updated.segments[0].properties?.size??updated.spec.size,'300');
    assert.equal((await diagnostics(engine.getState().model)).counts.FITTING_PORT_SIZE_MISMATCH,undefined);
  }finally{engine.dispose();}
});

test('vertical draft paths have end-on geometry and project size steps are opt-in',()=>{
  const pipe={type:'PIPE',geometry:{ep1:point(0),ep2:point(0,0,500),odMm:114.3}};
  assert.equal(draftOutlinePieces(pipe,centreLinePieces(pipe.geometry,1)).row.length,8+VERTICAL_MARK_VERTICES);
  assert.deepEqual(['STD','80','XS','40','160'].sort(comparePipeSchedules),['40','80','160','STD','XS']);
  const sizes=['50','65','80','90','100','125','150','200','250','300'];
  assert.equal(nextSize({sizes,now:{size:['100']}},2),'150');
  const stepSizes=preferredPipeSizeSteps('50,80,100,150,200,250,300',sizes);
  assert.equal(nextSize({sizes,stepSizes,now:{size:['100']}},2),'200');
});

test('a verified OLET transition clears its outward pipe pair and retains a reversed clash',async()=>{
  const outletSource={id:'OLET|WELDOLET|NPS3|SCHSTD',component:'OLET',subtype:'WELDOLET',
    source:'regression fixture',revision:PCD_REVISION};
  const route={id:'host',spec:{size:'250',odMm:273,wallThicknessMm:9.27,insulationThickness:50},
    nodes:[node('a',0),node('b',2000),node('face',1000,0,-180.95),node('leg',1000,0,-480.95)],
    segments:[span('run','a','b'),span('drop','face','leg',{size:'80',odMm:88.9})],engineering:[{
      id:'O',type:'OLET',anchor:{segmentId:'run',fraction:.5},ports:{runOut:'face'},lastPoint:point(1000,0,-136.5),
      payload:{id:'O',component:'OLET',size:'80',length:44.45,odMm:122.24,outletBoreMm:93.66,
        outletSource,outletProfile:'AUTHORED_STRAIGHT_BORE'},
    }]};
  const accepted=await diagnostics(modelOf(route));
  assert.equal(accepted.pipeEnvelopeAssessment.counts.AUTHORED_OUTLET_TRANSITION,1);
  assert.equal(accepted.counts.PIPE_OVERLAP,undefined);
  const reversed={...route,nodes:[...route.nodes.slice(0,-1),node('leg',1000,0,100)]};
  const blocked=await diagnostics(modelOf(reversed));
  assert.equal(blocked.pipeEnvelopeAssessment.counts.AUTHORED_OUTLET_TRANSITION,undefined);
  assert.equal(blocked.counts.PIPE_OVERLAP,1);
});

test('a local nominal size never inherits a different pipe section from the header',async()=>{
  const spec={size:'NPS 12',schedule:'40',custom:{'OUTSIDE-DIAMETER':323.8},wallThicknessMm:10.31};
  const properties={size:'250'};
  const projected=segmentSpecificationProjection(spec,properties);
  assert.equal(projected.physical.odMm,undefined);
  assert.equal(projected.physical.wallThicknessMm,undefined);
  assert.equal(projected.attributes['OUTSIDE-DIAMETER'],undefined);
  const same=segmentSpecificationProjection(spec,{size:'300',schedule:'SCH 40'});
  assert.equal(same.physical.odMm,323.8);
  assert.equal(same.physical.wallThicknessMm,10.31);
  const route={id:'local',spec,nodes:[node('a',0),node('b',1000)],segments:[span('pipe','a','b',properties)]};
  assert.equal((await diagnostics(modelOf(route))).missingOD,1);
});

test('renaming a project queues recovery even when its model and selection are unchanged',()=>{
  const client=new EngineeringProjectClient({deferWrites:true});
  try{
    const state={model:modelOf(),selection:{ids:[]}};
    client.sync(state);
    const before=client.latest;
    client.name='Renamed project';
    client.sync(state);
    assert.equal(client.latest.name,'Renamed project');
    assert.equal(client.latest.model,before.model);
    assert.equal(client.latest.selection,before.selection);
  }finally{client.dispose();}
});
