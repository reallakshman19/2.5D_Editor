import assert from 'node:assert/strict';
import test from 'node:test';
import {createRouteEngine} from '../editor/route-engine.js';
import {CommandTypes as T,createCommand} from '../editor/command-types.js';
import {createAuthoredEquipmentShell} from '../core/engineering/authored-nozzle.js';
import {createProject,parseProject,serializeProject} from '../core/engineering/project-format.js';
import {projectEquipmentJoints} from '../core/engineering/equipment-joint-projection.js';
import {EngineeringInventory} from '../core/engineering/inventory.js';
import {reviewEngineeringExport} from '../core/engineering/export-preflight-review.js';
import {componentWallBuffers} from '../geometry/annular-wall-kernel.js';
import {normalizeRuntimeSettings} from '../core/engineering/runtime-settings.js';
import {serializeEngineeringExport} from '../formats/engineering/export-snapshot.js';
import {buildLafeaModel} from '../formats/engineering/export-lafea.js';
import {uxmlToCeg} from '../formats/uxml/ceg-uxml-bridge.js';
import {p4ReducerFixture} from './smart2d-qualification-fixtures.mjs';

const point=(x,y=0,z=1000)=>({x,y,z}),node=(id,x,y,z)=>({id,...point(x,y,z)});
const specification={pipeline:'VESSEL-MATE',size:'100',odMm:114.3,wallThicknessMm:6.02,schedule:'40',endType:'BW'};
const heads=depthMm=>({START:{profile:'FLAT',wallMm:16},END:{profile:'ELLIPSOIDAL',wallMm:12,depthMm}});
const pipe=(id,from,to)=>({id,from,to,kind:'PIPE'});
const edit=(e,p)=>e.executeAsync(createCommand(T.EDIT_AUTHORED_EQUIPMENT,p,{source:'P4 fixture'}));
const add=(e,components)=>e.executeAsync(createCommand(T.ADD_AUTHORED_COMPONENTS,{components}));
const dimension=(e,id,refs,{mode='LINEAR',plane='XY',replace=false}={})=>e.executeAsync(createCommand(T.GUIDE_ASSOCIATE,{id,replace,
 association:{refs,mode,plane,unit:'mm',offsetMm:180,labelOffsetMm:10,heightMm:80}}));
const ref=(ownerId,role)=>({kind:'EQUIPMENT_DATUM',ownerId,role});
const onRoute=(routeId,ownerId)=>({kind:'ROUTE_NODE',routeId,ownerId});
const shell=()=>createAuthoredEquipmentShell({id:'vessel',equipment:'V-4',start:point(0),end:point(2000),odMm:1000,wallThicknessMm:12});
const saddle={childId:'saddle',operation:'vesselSaddle',tag:'SD-04',mount:{stationMm:1100,azimuthDeg:-90},hardware:{
 widthMm:220,thicknessMm:18,wrapDeg:100,densityKgM3:7850,sourceRef:'Synthetic P4 cradle drawing A'}};
async function equipment(t,{withMate=true}={}){
 const routes=withMate?[{id:'mate',spec:specification,nodes:[node('near',2400),node('far',4000)],segments:[pipe('pipe','near','far')],engineering:[
  {type:'SUPPORT',id:'pipe-shoe',anchor:{segmentId:'pipe',fraction:.5},payload:{subtype:'REST'},lastPoint:point(3200)},
 ]}]:[];
 const e=createRouteEngine();t.after(()=>e.dispose());e.replaceProject({model:{routes,connections:[],components:[],guides:[]}});
 await add(e,[shell()]);
 await edit(e,{id:'vessel',operation:'vesselHeads',heads:heads(250),clockRef:'Y'});
 await edit(e,{id:'vessel',operation:'vesselAxialNozzle',childId:'axial',tag:'N-01',odMm:114.3,wallThicknessMm:6.02,
  mount:{side:'END',projectionMm:150}});
 await edit(e,{id:'vessel',...saddle});
 if(withMate)assert.ok((await e.executeNetwork({type:'routeToPort',a:{routeId:'mate',nodeId:'near'},nozzleId:'axial',tolerance:1})).applied);
 return e;
}
function currentDimension(engine,id){return engine.getDerivedComponents().find(c=>c.id===id).geometry.annotation;}
function edgeCounts(packet){
 const count=new Map();
 for(let i=0;i<packet.indices.length;i+=3){
  const ids=packet.indices.subarray(i,i+3);
  for(const [a,b] of [[ids[0],ids[1]],[ids[1],ids[2]],[ids[2],ids[0]]]){
   const key=[a,b].sort((x,y)=>x-y).join('/'),record=count.get(key)||{hits:0,sum:0};
   record.hits++;record.sum+=a<b?1:-1;count.set(key,record);
  }
 }
 return [...count.values()];
}

test('P4 head edit follows the fixed-axis nozzle and its pipe and re-stations the support in one transaction',async t=>{
 const e=await equipment(t);
 await dimension(e,'measure',[ref('axial','EP2'),onRoute('mate','far')]);
 assert.equal(currentDimension(e,'measure').value,1600);
 const before=e.getState(),command=createCommand(T.EDIT_AUTHORED_EQUIPMENT,{id:'vessel',operation:'vesselHeads',heads:heads(350)});
 const preview=await e.previewAuxiliary(command),proposal=preview.model;
 assert.strictEqual(e.getState().model,before.model);
 assert.equal(proposal.routes[0].nodes[0].x,2500);
 assert.equal(proposal.components.find(c=>c.id==='axial').geometry.ep2.x,2500);
 assert.equal(proposal.routes[0].engineering[0].anchor.fraction,700/1500);
 await e.executeAsync(command);
 assert.equal(e.getState().history.undoStack.length,before.history.undoStack.length+1);
 assert.equal(currentDimension(e,'measure').value,1500);
 const after=e.getState().model;
 assert.equal(after.components.find(c=>c.id==='axial').metadata.portRefs.EP2.nodeId,'near');
 assert.strictEqual(after.guides,before.model.guides);
 await assert.rejects(edit(e,{id:'vessel',operation:'vesselHeads',heads:heads(1900)}),/consume the adjoining pipe/);
 assert.strictEqual(e.getState().model,after);
 await e.undoAsync();assert.equal(currentDimension(e,'measure').value,1600);
 await e.redoAsync();assert.equal(currentDimension(e,'measure').value,1500);
});

test('P4 head and saddle meshes are closed, expose a centered bore, and report hardware separately',async t=>{
 const e=await equipment(t,{withMate:false}),rows=projectEquipmentJoints(e.getState().model.components);
 const vessel=rows.find(c=>c.id==='vessel'),cradle=rows.find(c=>c.id==='saddle'),policy=normalizeRuntimeSettings({});
 assert.equal(vessel.geometry.vesselHeads.END.boreRadiusMm,57.15);
 assert.equal(cradle.geometry.origin.z,500);
 for(const part of [vessel,cradle]){
  const packet=componentWallBuffers(part,policy,{precision:Float64Array});
  assert.ok(packet.positions.length>100);
  assert.ok(edgeCounts(packet).every(e=>e.hits===2&&e.sum===0),part.type+' should be closed and consistently oriented');
 }
 const inventory=new EngineeringInventory();inventory.updateInline(e.getState().model.components);
 const support=inventory.result().supports.find(c=>c.id==='saddle');
 assert.equal(support.vesselId,'vessel');assert.equal(support.vesselStationMm,1100);
 assert.equal(support.hardwareSource,'Synthetic P4 cradle drawing A');
 const item=[...inventory.occurrences()].find(c=>c.occurrenceId==='saddle');
 assert.ok(item.dryMassKg>0);assert.equal(item.vesselId,'vessel');
 assert.equal([...inventory.occurrences()].find(c=>c.occurrenceId==='vessel').metalVolumeM3,null);
 const before=e.getState().model;
 await assert.rejects(edit(e,{id:'vessel',...saddle,childId:'other',tag:'OTHER'}),/stations overlap/);
 await assert.rejects(edit(e,{id:'vessel',operation:'vesselHeads',heads:{START:heads(250).START}}),/END head is open/);
 await assert.rejects(e.executeAsync(createCommand(T.DELETE_COMPONENT,{id:'vessel'})),/owns mounted nozzles or saddles/);
 assert.strictEqual(e.getState().model,before);
});

test('P4 weld dimensions follow fitting roles through a physical reducer replacement and undo',async t=>{
 const e=createRouteEngine();t.after(()=>e.dispose());
 const {model,refs,replacement}=p4ReducerFixture();e.replaceProject({model});
 await dimension(e,'fit-length',refs);
 const before=e.getState().model;
 assert.equal(currentDimension(e,'fit-length').value,200);
 const plan=await e.previewNetwork(replacement);
 assert.deepEqual(plan.warnings,[]);
 assert.strictEqual(e.getState().model,before);
 const result=await e.executeNetwork(replacement);
 assert.equal(result.applied,true);
 assert.equal(currentDimension(e,'fit-length').value,250);
 assert.deepEqual(e.getState().model.guides[0].association.refs,refs);
 await e.undoAsync();assert.equal(currentDimension(e,'fit-length').value,200);
 await e.redoAsync();assert.equal(currentDimension(e,'fit-length').value,250);
});

test('P4 dimensions follow a retained endpoint through split, flag deleted datums and support explicit relinking',async t=>{
 const e=await equipment(t);
 await dimension(e,'length',[ref('axial','EP2'),onRoute('mate','far')]);
 await dimension(e,'elevation',[{kind:'PROJECT_ORIGIN'},ref('saddle','SADDLE_CONTACT')],{plane:'XZ',mode:'ELEVATION'});
 assert.equal(currentDimension(e,'elevation').value,500);
 await e.executeAsync(createCommand(T.ROUTE_SPLIT_SEGMENT,{routeId:'mate',segmentId:'pipe',at:point(3500),newNodeId:'split',newSegmentId:'second'}));
 assert.equal(currentDimension(e,'length').value,1600);
 const raw=e.getState().model.guides.find(g=>g.id==='elevation');
 assert.equal(raw.association.mode,'ELEVATION');assert.equal(raw.association.offsetMm,180);
 await e.executeAsync(createCommand(T.DELETE_COMPONENT,{id:'saddle'}));
 assert.equal(currentDimension(e,'elevation').status,'BROKEN');
 assert.equal(currentDimension(e,'elevation').value,null);
 let review=await reviewEngineeringExport({model:e.getState().model,format:'DXF'});
 assert.equal(review.drafts.brokenReferences,1);
 await dimension(e,'elevation',[{kind:'PROJECT_ORIGIN'},ref('axial','EP2')],{plane:'XZ',mode:'ELEVATION',replace:true});
 assert.equal(currentDimension(e,'elevation').value,1000);
 await e.undoAsync();assert.equal(currentDimension(e,'elevation').status,'BROKEN');
 await e.undoAsync();assert.equal(currentDimension(e,'elevation').value,500);
 review=await reviewEngineeringExport({model:e.getState().model,format:'DXF'});
 assert.equal(review.drafts.brokenReferences,0);
});

test('P4 native reopen retains references and interchange captures checked dimensional and vessel shapes',async t=>{
 const e=await equipment(t);
 await dimension(e,'measure',[ref('axial','EP2'),onRoute('mate','far')]);
 const native=parseProject(serializeProject(createProject(e.getState(),'P4 vessel'))).project;
 assert.equal(native.model.guides[0].association.refs[0].ownerId,'axial');
 assert.equal(native.model.components.find(c=>c.id==='saddle').metadata.vesselMount.stationMm,1100);
 assert.equal(native.model.components.find(c=>c.id==='vessel').geometry.vesselHeads.END.depthMm,250);
 const xml=serializeEngineeringExport('uxml',{model:native.model}).text;
 const graph=uxmlToCeg(xml,{deferGeometry:true}).ceg,guide=graph.components.measure;
 assert.equal(guide.derived.guideAnnotation.value,1600);
 assert.equal(graph.components.vessel.derived.engineeringGeometry.vesselHeads.END.depthMm,250);
 assert.match(graph.components.axial.attributes['ENGINEERING-VESSEL-REFERENCE-SNAPSHOT'],/HEAD_CROWN/);
 const dxf=serializeEngineeringExport('dxf',{model:native.model,policy:{exportDxfPipeMeshes:1,exportDxfFittingMeshes:1}});
 assert.ok(dxf.metrics.meshes>=3);
 assert.match(dxf.text,/1600 mm/);
 assert.ok(dxf.warnings.some(w=>w.includes('retain live references')));
 const centerlines=serializeEngineeringExport('dxf',{model:native.model});
 assert.ok(centerlines.warnings.some(w=>w.includes('vessel heads omitted in centerline output')));
 assert.ok(centerlines.warnings.some(w=>w.includes('saddle hardware omitted in centerline output')));
 const lafea=buildLafeaModel({model:native.model,revision:0,scope:'local',selectedId:'axial'});
 assert.deepEqual(lafea.exported,['vessel']);
 assert.match(lafea.warnings[0],/start head, end head, N-01 \[axial\], SD-04 \[saddle\]/);
});
