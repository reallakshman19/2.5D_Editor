// A pipe says what it is, on the screen and in the DXF: its line number, its size and its schedule.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createRouteEngine} from '../editor/route-engine.js';
import {createCommand,CommandTypes} from '../editor/command-types.js';
import {createSteelMemberRoute} from '../core/engineering/steel-member.js';
import {reviewParts} from '../core/engineering/review-parts.js';
import {createProject,parseProject,serializeProject} from '../core/engineering/project-format.js';
import {lineLabelText} from '../geometry/line-label-placement.js';
import {serializeEngineeringExport} from '../formats/engineering/export-snapshot.js';
import {hydrateEditableUxml} from '../formats/uxml/editable-uxml-import.js';
import {uxmlToCeg} from '../formats/uxml/ceg-uxml-bridge.js';

const P=(x,y,z=0)=>({x,y,z}),S8={size:'NPS8',schedule:'40',odMm:219.1,wallThicknessMm:8.18},LABEL='CW-001 NPS 8 SCH 40';
const draw=(id,points,spec=S8,engine=createRouteEngine({}))=>{engine.execute({type:'ROUTE_POLYLINE_CREATE',payload:{routeId:id,points,spec}});return engine;};
const command=(ids,value)=>createCommand(CommandTypes.SET_LINE_NUMBER,{routeIds:[ids].flat(),value}),set=(engine,ids,value)=>engine.execute(command(ids,value));
const named=(...a)=>{const e=draw('A',...a);set(e,'A','CW-001');return e;};
/** The TEXT entities as they are written in the file. */
function texts(model,policy={},asShown=true){
 const l=serializeEngineeringExport('dxf',{asShown,model,policy}).text.split('\n'),out=[];
 for(let i=l.findIndex((v,k)=>v==='ENTITIES'&&l[k-1]==='2')+1;l[i+1]!=='ENDSEC';){const type=l[i+1],v={};for(i+=2;l[i]!=='0';i+=2)v[l[i]]??=l[i+1];if(type==='TEXT')out.push({text:v[1],layer:v[8],at:P(+v[10],+v[20],+v[30]),height:+v[40],turn:+(v[50]??0)});}
 return out;
}
const names=engine=>[...new Set(engine.getDerivedComponents().map(c=>c.type+' '+c.attributes['PIPELINE-REFERENCE']))].sort();

test('the text has line number, size and schedule, as far as the pipe has them',()=>{
 const of=(SCHEDULE,more={})=>lineLabelText({attributes:{'PIPELINE-REFERENCE':'CW-001',SIZE:'200',SCHEDULE,...more}});
 for(const [schedule,shown] of [['40','SCH 40'],[80,'SCH 80'],['10s','SCH 10S'],['STD','STD'],['XS','XS'],['XXS','XXS'],['SCH 40','SCH 40'],['S-160','S-160']])assert.equal(of(schedule),'CW-001 · NPS 8 '+shown);
 for(const none of [undefined,null,'',' '])assert.equal(of(none),'CW-001 · NPS 8');
 assert.equal(of('40',{SIZE:undefined}),'CW-001 · SCH 40');
 // A pipe without a line number does not show the word that the app keeps for that.
 assert.equal(of('40',{'PIPELINE-REFERENCE':'ROUTE-AUTHORED'}),'NPS 8 SCH 40');assert.equal(lineLabelText({attributes:{'PIPELINE-REFERENCE':'ROUTE-AUTHORED'}}),null);
});
test('the DXF has the text beside every pipe of at least 1 m, on the layer of its line',()=>{
 const m=named([P(0,0),P(6000,0),P(6000,4000),P(6000,4000,4000),P(6000,4600,4000)]).getState().model;
 for(const asShown of [true,false]){
  const found=texts(m,{},asShown).filter(t=>t.text!=='ELBOW');assert.deepEqual(found.map(t=>[t.text,t.layer,Math.round(t.turn)]),[[LABEL,'CW-001',0],[LABEL,'CW-001',90],[LABEL,'CW-001',0]],'plan, plan and riser; not the last 600 mm');
  assert.ok(found.every(t=>t.height===100));assert.deepEqual([found[0].at.y,Math.round(found[1].at.x)],[40,5960]);assert.ok(found[0].at.x>1700&&found[0].at.x<1900,'30 % along the pipe');assert.ok(found[2].at.x>6000&&found[2].at.z>1800&&found[2].at.z<2200,'beside the riser, half way up');
 }
 assert.deepEqual(texts(draw('A',[P(0,0),P(999,0)]).getState().model),[]);assert.equal(texts(draw('A',[P(0,0),P(1000,0)]).getState().model)[0].text,'NPS 8 SCH 40');
 // A pipe that no line of the model owns has no label on the screen either.
 assert.deepEqual(texts({routes:[],guides:[],connections:[],components:[{id:'p',type:'PIPE',geometry:{ep1:P(0,0),ep2:P(5000,0),odMm:219.1},attributes:{SIZE:'200'},metadata:{}}]}),[]);
});
test('beside a pipe drawn as a solid the text lies outside it, and it never covers the text of the steel below',()=>{
 const pipe=named([P(0,0,300),P(6000,0,300)]).getState().model,steel=createSteelMemberRoute({id:'B',section:'UB 254x146x31',start:P(0,0),end:P(6000,0),mark:'B1',grade:'S355'}),both={...pipe,routes:[steel,...pipe.routes]};
 const [solid]=texts(pipe,{exportDxfPipeMeshes:1});assert.equal(solid.text,LABEL);assert.ok(Math.abs(solid.at.y-(219.1/2+40))<1e-6,'half the pipe and a gap');
 for(const policy of [{},{exportDxfPipeMeshes:1,exportDxfSteelMeshes:1}]){const [a,b]=texts(both,policy);assert.deepEqual([a.text,b.text],['B1 UB 254x146x31',LABEL]);assert.ok(Math.abs(a.at.y-b.at.y)>=130-1e-6);}
});
test('a line number names the whole line, with its fittings, and can be undone, changed and taken away',async()=>{
 const e=draw('A',[P(0,0),P(3000,0),P(3000,3000)]),other=draw('B',[P(0,900),P(3000,900)],S8,e);assert.equal(e,other);
 e.execute({type:'AUTO_BEND',payload:{routeId:'A',radiusMm:305}});assert.ok(e.getDerivedComponents().some(c=>c.type==='ELBOW'));const before=names(e);
 set(e,'A','  8"-CW  001\n');assert.ok(names(e).includes('PIPE 8"-CW 001'),'one line without spaces around it');e.undo();set(e,'A','CW-001');assert.deepEqual(names(e),['ELBOW CW-001','PIPE CW-001','PIPE ROUTE-AUTHORED']);
 set(e,'A','CW-002');assert.deepEqual(names(e),['ELBOW CW-002','PIPE CW-002','PIPE ROUTE-AUTHORED']);e.undo();assert.deepEqual(names(e),['ELBOW CW-001','PIPE CW-001','PIPE ROUTE-AUTHORED']);
 set(e,'A',null);assert.deepEqual(names(e),['ELBOW ROUTE-AUTHORED','PIPE ROUTE-AUTHORED']);e.undo();e.undo();assert.deepEqual(names(e),before);
 // The way of the page: prepared beside the model, one line or several at once.
 await e.executeAsync(command('A','CW-005'));assert.deepEqual(names(e),['ELBOW CW-005','PIPE CW-005','PIPE ROUTE-AUTHORED']);await e.executeAsync(command(['A','B'],'CW-006'));assert.deepEqual(names(e),['ELBOW CW-006','PIPE CW-006']);e.undo();assert.deepEqual(names(e),['ELBOW CW-005','PIPE CW-005','PIPE ROUTE-AUTHORED'],'one step back for both lines');
 assert.throws(()=>set(e,'A','x'.repeat(81)),/at most 80 characters/);assert.throws(()=>set(e,['A','gone'],'x'),/Select pipes/);assert.throws(()=>set(e,[],'x'),/Select pipes/);
 const steel=draw('A',[P(0,0),P(3000,0)]);steel.execute(createCommand(CommandTypes.EDIT_STEEL_MEMBERS,{operation:'add',add:[createSteelMemberRoute({id:'S1',section:'UB 254x146x31',start:P(0,0),end:P(3000,0),grade:'S355'})]}));assert.throws(()=>set(steel,['A','S1'],'x'),/Select pipes/,'steel has a mark, not a line number');
 // Its other data stay, also when the line has a piping class.
 e.execute({type:'INSERT_COMPONENT',payload:{routeId:'A',component:'VALVE',id:'V1',point:P(1500,0)}});assert.ok(names(e).includes('VALVE CW-005'),'a part that is placed later');
 set(e,'A','CW-003');assert.ok(names(e).every(n=>/CW-003$|^PIPE ROUTE/.test(n)),names(e).join());const route=e.getRoutes().find(r=>r.id==='A');for(const [k,v] of Object.entries(S8))assert.equal(route.spec[k],v);
});
test('the line number stays with a piping class, in the project file and through UXML',async()=>{
 const e=named([P(0,0),P(6000,0)]);await e.executeNetwork({type:'saveSpecification',specId:'CS150',values:{pipingClass:'CS150',material:'A106 B'}});await e.executeNetwork({type:'assignSpecification',specId:'CS150',scope:'line',routeId:'A'});
 assert.equal(e.getRoutes()[0].specTemplateId,'CS150');assert.deepEqual(names(e),['PIPE CW-001']);set(e,'A','CW-009');assert.deepEqual(names(e),['PIPE CW-009']);e.execute(createCommand(CommandTypes.SET_ENGINEERING_PROPERTY,{routeId:'A',key:'material',value:'A53'}));assert.deepEqual(names(e),['PIPE CW-009'],'after another change of the class data');
 const file=parseProject(serializeProject(createProject({model:e.getState().model}))).project;assert.equal(file.model.routes[0].spec.pipeline,'CW-009');
 const back=createRouteEngine({});back.replaceProject(hydrateEditableUxml(uxmlToCeg(serializeEngineeringExport('uxml',{model:e.getState().model}).text,{skipCatalogueEnrichment:true}),'line.uxml').project);assert.deepEqual(names(back),['PIPE CW-009']);
 set(back,back.getRoutes()[0].id,'CW-010');assert.deepEqual(names(back),['PIPE CW-010']);set(back,back.getRoutes()[0].id,null);assert.deepEqual(names(back),['PIPE ROUTE-AUTHORED'],'also the name that came with the file');
 // The tree of the RVM has the pipes under their line.
 assert.deepEqual(reviewParts(e.getDerivedComponents())[0].review.groups,['Piping','CW-009']);
});
