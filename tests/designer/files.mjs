// Project files for the jobs that start from a prepared model.
import {mkdtempSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createProject,serializeProject} from '../../core/engineering/project-format.js';
import {newEngine,sketchL101,finishL101,sketchFrame,drawLine,addValveSet,at} from './models.mjs';
import {loadCatalogue} from './catalogue.mjs';
import {CLASSES,classValues} from './unit.mjs';
import {planPartChange} from '../../core/engineering/part-change-plan.js';
export function projectFile(engine,name){const file=path.join(mkdtempSync(path.join(tmpdir(),'designer-')),name+'.solidplan');writeFileSync(file,serializeProject(createProject(engine.getState(),name)));return file;}
/** L-101 finished (J2) and the frame (J8) in one project. */
export async function lineAndFrame(){const engine=newEngine();await sketchL101(engine);await finishL101(engine);await sketchFrame(engine);return {engine,file:projectFile(engine,'line-and-frame'),routes:engine.getRoutes().length};}
/** The result of J3 with two more DN 200 lines beside it; all three have the piping class CS150. */
export async function threeLines(){
 const engine=newEngine(),{resolver}=await loadCatalogue();await sketchL101(engine);await finishL101(engine);
 for(const name of ['CS150','CS300'])await engine.executeNetwork({type:'saveSpecification',specId:name,values:classValues(CLASSES[name])});
 await engine.executeNetwork((await planPartChange(engine.getState().model,{parts:[{routeId:'L-101',id:engine.getRoutes().find(r=>r.id==='L-101').segments[2].id}],scope:'LINE',to:{size:'200'}},resolver)).command);
 for(const [i,y] of [1750,750].entries()){
  const id='L-10'+(2+i);await drawLine(engine,{id,points:[at(8500,y,4500),at(23000,y,4500),at(23000,y,6500)],spec:{size:'200',schedule:'40',rating:'150',pipelineRef:id}});
  await addValveSet(engine,{line:id,point:at(18000,y,4500),tag:'HV-1'+i,size:'200'});
 }
 for(const id of ['L-101','L-102','L-103'])await engine.executeNetwork({type:'assignSpecification',routeId:id,specId:'CS150',retain:true});
 return {engine,file:projectFile(engine,'three-lines'),routes:engine.getRoutes().length};
}
/** The result of J3 alone. */
export async function lineDn200(){
 const engine=newEngine(),{resolver}=await loadCatalogue();await sketchL101(engine);await finishL101(engine);
 await engine.executeNetwork((await planPartChange(engine.getState().model,{parts:[{routeId:'L-101',id:engine.getRoutes().find(r=>r.id==='L-101').segments[2].id}],scope:'LINE',to:{size:'200'}},resolver)).command);
 return {engine,file:projectFile(engine,'line-dn200'),routes:engine.getRoutes().length};
}
export async function lineOnly(){const engine=newEngine();await sketchL101(engine);await finishL101(engine);return {engine,file:projectFile(engine,'line'),routes:engine.getRoutes().length};}
export async function frameOnly(){const engine=newEngine();await sketchFrame(engine);return {engine,file:projectFile(engine,'frame'),routes:engine.getRoutes().length};}
