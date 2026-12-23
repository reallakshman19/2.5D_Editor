import test from 'node:test';
import assert from 'node:assert/strict';
import {readSteelSources,commonDrawingZ,planSteelFromDrawing,steelRoutesFromPlan,nextSteelMark,MAX_STEEL_MEMBERS} from '../formats/dxf/semantic/steel-from-drawing.js';
import {createSteelMemberRoute,readSteelMember,STEEL_FIELDS} from '../core/engineering/steel-member.js';
import {STEEL_CATALOGUE_VERSION} from '../data/catalogue/steel-catalogue.js';
import {createRouteEngine} from '../editor/route-engine.js';
import {projectImmutableRoute} from '../editor/immutable-route-projection.js';
import {createCommand,CommandTypes} from '../editor/command-types.js';
import {createProject,serializeProject,parseProject} from '../core/engineering/project-format.js';
const P=(x,y,z=0)=>({x,y,z}),line=(id,a,b,o={})=>({id,type:'LINE',space:'model',geometry:{start:a,end:b},...o});
const poly=(id,vertices,closed=false,o={})=>({id,type:'LWPOLYLINE',space:'model',attributes:{flags:closed?1:0},geometry:{vertices,closed,elevation:0},...o});
const base={documentId:'D',revision:3,sourceName:'plan.dxf',mmPerUnit:1,sheet:'PLAN',offsetMm:4500,use:'LINES'},ends=p=>p.members.map(m=>[m.start,m.end].map(q=>[q.x,q.y,q.z]));
let serial=0;const values={section:'UB 254x146x31',grade:'S355',rollDeg:0,insertionPoint:'TOP-CENTRE',newId:()=>'steel:'+(++serial)};
const make=(entities,o={},v={})=>steelRoutesFromPlan(planSteelFromDrawing(entities,{...base,...o}),{...values,existing:o.existing,...v});
const run=(e,payload)=>e.executeAsync(createCommand(CommandTypes.EDIT_STEEL_MEMBERS,payload)),routes=e=>e.getState().model.routes;

test('a plan line lands at the typed level; units and drawing origin are applied',()=>{
 assert.deepEqual(ends(planSteelFromDrawing([line('A',P(110,20),P(210,20))],{...base,mmPerUnit:25.4,originX:100,originY:10})),[[[254,254,4500],[2794,254,4500]]]);
});
test('frame elevations put the sheet up direction on Z and its right direction on the named axis',()=>{
 const e=[line('A',P(0,0),P(3000,4000))],at=sheet=>ends(planSteelFromDrawing(e,{...base,sheet,offsetMm:700}))[0][1];
 assert.deepEqual([at('ELEV+X'),at('ELEV-X'),at('ELEV+Y'),at('ELEV-Y')],[[3000,700,4000],[-3000,700,4000],[700,3000,4000],[700,-3000,4000]]);
 assert.deepEqual(ends(planSteelFromDrawing([line('A',P(0,0,10),P(5,6,900))],{...base,sheet:'MODEL',offsetMm:undefined}))[0],[[0,0,10],[5,6,900]]);
});
test('one member per straight leg; a closed outline closes',()=>{
 const p=planSteelFromDrawing([poly('R',[P(0,0),P(6000,0),P(6000,4000),P(0,4000)],true),poly('O',[P(0,9000),P(1000,9000),P(2000,9000)])],base);
 assert.equal(p.members.length,6);assert.deepEqual(ends(p)[3],[[0,4000,4500],[0,0,4500]]);assert.equal(p.lengthMm,22000);
 assert.deepEqual(p.members.map(m=>m.nativeSource.legIndex),[0,1,2,3,0,1]);
});
test('everything left out is reported with a reason, never guessed',()=>{
 const curved=poly('B',[{...P(0,0),bulge:1},P(10,0)]);
 const p=planSteelFromDrawing([line('A',P(0,0),P(5000,0)),line('A2',P(5000,0),P(0,0)),line('S',P(0,0,0),P(1000,0,500)),line('T',P(7,7),P(7.2,7)),line('Z',P(7,7),P(7,7)),line('Q',P(0,1),P(900,1),{space:'paper'}),line('X',P(0,2),P(900,2),{state:{deleted:true}}),curved,{id:'C',type:'ARC',geometry:{}},{id:'N',type:'TEXT',geometry:{}}],base);
 assert.equal(p.members.length,1);
 assert.deepEqual(Object.fromEntries(p.skipped),{'drawn twice at the same place':1,'slopes in the drawing; use its XYZ instead':1,'shorter than 1 mm':2,'on a paper layout, not in the model':1,'polyline with curved legs':1,'object of type ARC (cannot be a member)':1,'object of type TEXT (cannot be a member)':1});
});
test('columns from points, circles and blocks run bottom to top at the point',()=>{
 const e=[{id:'P',type:'POINT',geometry:{point:P(0,0)}},{id:'C',type:'CIRCLE',geometry:{center:P(6000,0),radius:100}},{id:'I',type:'INSERT',attributes:{blockName:'COL'},geometry:{insertionPoint:P(6000,4000)}},line('L',P(0,0),P(6000,0))];
 const o={...base,use:'COLUMNS',bottomMm:-200,topMm:4500};
 assert.deepEqual(ends(planSteelFromDrawing(e,o)),[[[0,0,-200],[0,0,4500]],[[6000,0,-200],[6000,0,4500]],[[6000,4000,-200],[6000,4000,4500]]]);
 assert.throws(()=>planSteelFromDrawing(e,{...o,topMm:-200}),/above the bottom/);assert.throws(()=>planSteelFromDrawing(e,{...o,sheet:'ELEV+X'}),/need a plan/);
});
test('missing answers stop the conversion',()=>{
 const e=[line('A',P(0,0),P(5000,0))];
 for(const [o,m] of [[{offsetMm:undefined},/Level of the lines/],[{mmPerUnit:undefined},/millimetres per drawing unit/],[{sheet:''},/what the drawing shows/],[{originX:NaN},/drawing origin/],[{use:''},/lines or column/]])assert.throws(()=>planSteelFromDrawing(e,{...base,...o}),m);
 assert.throws(()=>make(e,{},{section:'IPE 200'}),/not in the catalogue/);assert.throws(()=>make(e,{},{grade:' '}),/grade/);
 assert.throws(()=>planSteelFromDrawing([poly('P',Array.from({length:MAX_STEEL_MEMBERS+2},(_,i)=>P(i*10,0)))],base),/at most 5000/);
});
test('a common drawing elevation is offered as the level only when there is one',()=>{
 assert.equal(commonDrawingZ(readSteelSources([line('A',P(0,0,3),P(1,0,3))])),3);assert.equal(commonDrawingZ(readSteelSources([line('A',P(0,0,3),P(1,0,4))])),null);
});
test('converting again adds only what is new; another level is allowed; marks continue',()=>{
 const a=line('A',P(0,0),P(5000,0)),b=line('B',P(0,2000),P(5000,2000)),first=make([a],{},{markPrefix:'B'}),marks=r=>r.map(x=>x.spec.custom[STEEL_FIELDS.mark]);
 const again=planSteelFromDrawing([a,b],{...base,existing:first});assert.equal(again.members.length,1);assert.equal(again.skipped.get('already a steel member'),1);
 assert.deepEqual(marks(make([a,b],{existing:first},{markPrefix:'B'})),['B2']);assert.equal(make([a,b],{existing:first,offsetMm:8000}).length,2);
 // Known by its source after it was moved, and by its place after the file was reopened.
 const moved=[{...first[0],nodes:first[0].nodes.map(n=>({...n,z:n.z+50}))}];assert.equal(planSteelFromDrawing([a],{...base,existing:moved}).members.length,0);
 assert.equal(planSteelFromDrawing([a],{...base,documentId:'D2',existing:first}).members.length,0);
 assert.equal(nextSteelMark([...first,{spec:{custom:{[STEEL_FIELDS.mark]:'B19'}}},{spec:{custom:{[STEEL_FIELDS.mark]:'BR40'}}}],'B'),20);
});
test('many members are one undo step, keep their source, and survive save and open',async()=>{
 const e=createRouteEngine(),drawing=[poly('R',[P(0,0),P(6000,0),P(6000,4000),P(0,4000)],true)],before=JSON.stringify(drawing);
 try{
  await run(e,{operation:'add',add:make(drawing,{},{markPrefix:'B'})});assert.equal(JSON.stringify(drawing),before);assert.equal(routes(e).length,4);
  assert.equal(routes(e)[2].nativeSource.cadEntityId,'R');assert.equal(routes(e)[2].nativeSource.sourceRevision,3);
  const c=routes(e).flatMap(projectImmutableRoute);assert.deepEqual(c.map(x=>[x.type,x.attributes['STEEL-MARK']]),[0,1,2,3].map(i=>['STEEL-MEMBER','B'+(i+1)]));
  const opened=parseProject(serializeProject(createProject(e.getState()))).project.model;assert.deepEqual(JSON.parse(JSON.stringify(opened.routes)),JSON.parse(JSON.stringify(routes(e))));
  e.undo();assert.equal(routes(e).length,0);e.redo();assert.equal(routes(e).length,4);
 }finally{e.dispose?.();}
});
test('assigning changes only the named members and values, in one undo step, or nothing at all',async()=>{
 const e=createRouteEngine(),M=(id,o={})=>createSteelMemberRoute({id,section:'UB 254x146x31',start:P(0,0,0),end:P(4000,0,0),grade:'S275',rollDeg:90,mark:id,...o}),read=id=>readSteelMember(projectImmutableRoute(routes(e).find(r=>r.id===id))[0].attributes);
 try{
  await run(e,{operation:'add',add:[M('A'),M('B',{rollDeg:15}),M('C')]});const c=routes(e).find(r=>r.id==='C');
  await run(e,{operation:'assign',routeIds:['A','B'],values:{section:'uc 203x203x46',grade:'S355'}});
  assert.deepEqual(['A','B','C'].map(id=>{const m=read(id);return [m.sectionId,m.grade,m.rollDeg,m.mark];}),[['UC 203x203x46','S355',90,'A'],['UC 203x203x46','S355',15,'B'],['UB 254x146x31','S275',90,'C']]);
  assert.equal(read('A').catalogue,STEEL_CATALOGUE_VERSION);assert.equal(routes(e).find(r=>r.id==='C'),c);
  const held=routes(e);for(const [p,m] of [[{routeIds:['A','B'],values:{section:'UB 1x1x1'}},/not in the catalogue/],[{routeIds:['A','gone'],values:{rollDeg:0}},/no longer exists/],[{routeIds:['A'],values:{rollDeg:'5'}},/number/],[{routeIds:['A'],values:{size:4}},/Choose/],[{routeIds:['A'],values:{grade:''}},/grade/]])await assert.rejects(()=>run(e,{operation:'assign',...p}),m);
  await assert.rejects(()=>run(e,{operation:'add',add:[M('D'),M('A')]}),/already used/);assert.deepEqual(routes(e),held);
  e.undo();assert.deepEqual([read('A').sectionId,read('B').sectionId],['UB 254x146x31','UB 254x146x31']);
 }finally{e.dispose?.();}
});
test('a section typed on the segment itself does not hide the assigned one',async()=>{
 const e=createRouteEngine();try{
  await run(e,{operation:'add',add:[createSteelMemberRoute({id:'A',section:'UB 254x146x31',start:P(0,0,0),end:P(4000,0,0),grade:'S275'})]});
  await e.executePrepared([createCommand(CommandTypes.SET_ENGINEERING_PROPERTY,{routeId:'A',segmentId:'member',key:'STEEL-SECTION',value:'IPE 200'})]);
  await run(e,{operation:'assign',routeIds:['A'],values:{section:'PFC 200x75x23'}});
  assert.equal(readSteelMember(projectImmutableRoute(routes(e)[0])[0].attributes).section.id,'PFC 200x75x23');
 }finally{e.dispose?.();}
});
