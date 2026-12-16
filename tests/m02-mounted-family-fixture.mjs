import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {createRouteEngine} from '../editor/route-engine.js';
import {createCommand,CommandTypes} from '../editor/command-types.js';
import {createProject,parseProject} from '../core/engineering/project-format.js';
import {pipeCatalogueProperties} from '../core/engineering/catalogue-authoring.js';
import {catalogueReplacement} from '../data/catalogue/replacement.js';
import {selectReducerEndWall} from '../data/catalogue/pipe-end-authority.js';
import {adoptElbowMatingOd} from '../core/engineering/elbow-mating-od.js';
import {authorCatalogueBody} from '../core/engineering/catalogue-body-authoring.js';
import {assemblyChain} from '../core/engineering/catalogue-assembly-removal.js';
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,`${a} != ${b}`),distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
// Existing pinned source rows and controlled authored hosts. Not additional independent projects.
export async function mountedFamilyCases(root=process.env.PR41_BENCHMARK){
 const raw=readFileSync(join(root,'R22-staged20-receipt.json'));assert.equal(createHash('sha256').update(raw).digest('hex'),'02b558de0ff3a66637ce251e3d203e6be15a39ab7640f6d556ba3a11922f982a');const {P,Pout,E,F1,V1,T1,R1,G,S1}=JSON.parse(raw).catalogue;
 const archived=readFileSync(join(root,'PR41-original.eng25d'),'utf8');assert.equal(createHash('sha256').update(archived).digest('hex'),'f3519a0a8b439624ecfbbea7464d8c1d2a3b0d3d473bf4b60ccfa1228615d01a');const original=parseProject(archived).project.model;
 const cases=[],e=createRouteEngine(),pt=x=>({x,y:0,z:0});
 const empty=()=>e.replaceProject(createProject({model:{routes:[],components:[],guides:[],connections:[]},selection:{ids:[]}}));
 const host=(spec=pipeCatalogueProperties({},P))=>{empty();const rid=e.createPolyline([pt(0),pt(6000)],spec);return e.getRoutes().find(r=>r.id===rid);};
 function add(family,target,row,payload,expected){const model=structuredClone(e.getState().model);cases.push({family,targetId:target.id,recordId:row.id,row,payload,expected,project:createProject({model,selection:{ids:[]}})});}
 try{
  const pipe=host({...pipeCatalogueProperties({},P),wallThicknessMm:P.wallThicknessMm-1}),span=e.getDerivedComponents().find(c=>c.type==='PIPE');add('PIPE',span,P,{type:'applyCataloguePipe',routeId:pipe.id,segmentId:pipe.segments[0].id,row:P},{wall:P.wallThicknessMm,od:P.odMm});
  for(const row of [V1,F1,T1,R1]){
   const r=host(),isReducer=row.component==='REDUCER',isTee=row.component==='TEE';
   const initial={id:'F',routeId:r.id,segmentId:r.segments[0].id,stationMm:3000,component:row.component,subtype:row.subtype,size:P.size,length:row.length+10,odMm:P.odMm,wallThicknessMm:P.wallThicknessMm,...(isTee?{branchSize:P.size,branchLength:row.branchCenterToEnd,branchOdMm:P.odMm,branchWallThicknessMm:P.wallThicknessMm,facing:'Y+'}:{}),...(isReducer?{branchSize:Pout.size,reducerSmallOdMm:Pout.odMm,reducerSmallWallThicknessMm:Pout.wallThicknessMm,smallSchedule:Pout.schedule}:{})};
   await e.executePrepared([createCommand(CommandTypes.INSERT_PIPE_ATTACHMENT,initial)]);if(isReducer){const model=structuredClone(e.getState().model);for(const n of model.routes[0].nodes)if(n.x===0||n.x===6000)n.fixed=true;e.replaceProject(createProject({model,selection:{ids:[]}}));}const target=e.getDerivedComponents().find(c=>c.id==='F');assert.ok(target);const selected=isReducer?selectReducerEndWall(selectReducerEndWall(row,'inlet',P,[P,Pout]),'outlet',Pout,[P,Pout]):row;
   add(row.component,target,selected,{...catalogueReplacement(selected,target).payload,placementMode:'centre'},{length:row.length});
  }
  for(const family of ['ELBOW','SUPPORT']){
   e.replaceProject(createProject({model:structuredClone(original),selection:{ids:[]}}));const r=e.getRoutes()[0],old=r.engineering.find(x=>x.type===family),target=e.getDerivedComponents().find(c=>c.id===old.id);assert.ok(target);let selected;
   if(family==='ELBOW')selected=adoptElbowMatingOd(P,E);else selected=authorCatalogueBody(S1,Object.fromEntries(['supportProfile','supportPlateLengthMm','supportPlateWidthMm','supportPlateThicknessMm','supportPlateOffsetMm','supportPlateNormal','supportPlateLengthDirection'].map(k=>[k,old.payload[k]]))).row;
   add(family,target,selected,{...catalogueReplacement(selected,target).payload,placementMode:'keep'},family==='ELBOW'?{takeout:E.centerToEnd}:{anchor:old.anchor,restraints:old.restraints});
  }
  const r=host(),assembly={kind:'FLANGED_VALVE',flange:F1,gasket:G,valve:V1,installedGasketMm:3};await e.executePrepared([createCommand(CommandTypes.INSERT_PIPE_ATTACHMENT,{id:'J',routeId:r.id,segmentId:r.segments[0].id,stationMm:3000,component:'VALVE',assembly})]);const target=e.getDerivedComponents().find(c=>c.type==='GASKET'),chain=assemblyChain(e.getRoutes()[0],'J');add('GASKET',target,G,{routeId:r.id,id:target.id,component:'GASKET',assembly:{...assembly,installedGasketMm:5}},{thickness:5,ports:[...chain.ports],rows:chain.rows.map(x=>x.id)});
  assert.equal(new Set(cases.map(x=>x.family)).size,8);return cases;
 }finally{e.dispose();}
}
export function verifyFamilyResult(c,model,components){
 const r=model.routes.find(r=>r.id===c.payload.routeId),before=c.project.model.routes.find(r=>r.id===r?.id),target=components.find(x=>x.id===c.targetId);assert.ok(r&&before&&target);if(c.family==='PIPE'){const s=r.segments.find(x=>x.id===c.payload.segmentId);assert.equal(s.properties.custom['CATALOGUE-RECORD-ID'],c.recordId);near(s.properties.wallThicknessMm,c.expected.wall);near(s.properties.odMm,c.expected.od);assert.deepEqual(r.nodes,before.nodes);return;}
 const record=r.engineering.find(x=>x.id===c.payload.id);assert.ok(record);assert.equal(record.payload.catalogueRecordId,c.recordId);
 if(c.family==='GASKET'){const chain=assemblyChain(r,record.payload.assemblyId);assert.deepEqual([...chain.ports],c.expected.ports);assert.deepEqual(chain.rows.map(x=>x.id),c.expected.rows);assert.deepEqual(r.segments,before.segments);for(const g of chain.rows.filter(x=>x.type==='GASKET'))near(g.payload.gasketThicknessMm,c.expected.thickness);}
 else if(c.family==='SUPPORT'){assert.deepEqual(record.anchor,c.expected.anchor);assert.deepEqual(record.restraints,c.expected.restraints);assert.deepEqual(r.nodes,before.nodes);}
 else if(c.family==='ELBOW'){near(distance(target.geometry.ep1,target.geometry.cp),c.expected.takeout);near(distance(target.geometry.ep2,target.geometry.cp),c.expected.takeout);}
 else {near(distance(target.geometry.ep1,target.geometry.ep2),c.expected.length);assert.deepEqual(r.nodes.filter(x=>x.x===0||x.x===6000),before.nodes.filter(x=>x.x===0||x.x===6000));}
}
