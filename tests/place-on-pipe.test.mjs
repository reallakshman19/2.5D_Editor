// Fittings on a pipe: what fits, how long it is, and one undo step that breaks the pipe.
import test from 'node:test';
import assert from 'node:assert/strict';
import {newEngine} from './designer/models.mjs';
import {loadCatalogue} from './designer/catalogue.mjs';
import {createCommand,CommandTypes as T} from '../editor/command-types.js';
import {createRecordFinder} from '../core/engineering/part-change-records.js';
import {newFindings,addedFindings} from '../core/engineering/parts-agree.js';
import {placeChoices,pipeFrames,pipeValues,placeCommands,tryOnPipe,freeRange,freeFitting,nextSupportName,FIRST_OPTIONS} from '../core/engineering/place-on-pipe.js';
const {resolver}=await loadCatalogue(),finder=createRecordFinder(resolver),env={resolver,finder};
async function pipe(spec={size:'150',schedule:'40',rating:'150'},length=6000){const e=newEngine();await e.executeAsync(createCommand(T.ROUTE_POLYLINE_CREATE,{routeId:'L-1',points:[{x:0,y:0,z:0},{x:length,y:0,z:0}],spec}));return e;}
const values=c=>Object.fromEntries(c.fields.map(f=>[f.key,f.value])),frameOf=e=>pipeFrames(e.getState().model)[0];
async function place(e,kind,options,stationMm,extra={}){
 const frame=frameOf(e),host=pipeValues(frame.route,frame.segment),c=placeChoices(kind,{...FIRST_OPTIONS,...options},host,env);assert.ok(c.fitting,c.problem);
 const commands=placeCommands({frame,stationMm,fitting:c.fitting,host,values:values(c),id:'P-1',...extra}),seen=tryOnPipe(frame,commands);assert.equal(seen.problem,'');assert.ok(seen.components.length);
 assert.ok(await e.executePrepared(commands));return {c,route:e.getRoutes()[0],seen};
}
const pipes=r=>r.segments.map(s=>{const n=id=>r.nodes.find(x=>x.id===id),a=n(s.from),b=n(s.to);return Math.round(Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)*10)/10;});

test('A gate valve with flanges and gaskets breaks the pipe; one undo makes it whole',async()=>{
 const e=await pipe(),start=structuredClone(e.getState().model.routes),{c,route}=await place(e,'VALVE',{type:'GATE'},2000);
 // By hand: 267 + 2 x 3.3 + 2 x 87 = 447.6 mm.
 assert.ok(Math.abs(c.fitting.lengthMm-447.6)<1e-6,String(c.fitting.lengthMm));assert.deepEqual(pipes(route),[1776.2,3776.2]);
 assert.deepEqual(route.engineering.map(x=>x.type),['FLANGE','GASKET','VALVE','GASKET','FLANGE']);await e.undoAsync();assert.deepEqual(e.getState().model.routes,start);
});
test('A pipe without a size: it is asked, and the pipe gets it in the same step',async()=>{
 const e=await pipe({}),frame=frameOf(e),host=pipeValues(frame.route,frame.segment);assert.match(placeChoices('VALVE',FIRST_OPTIONS,host,env).problem,/no size yet/);
 const {route}=await place(e,'VALVE',{type:'BALL',size:'100',schedule:'40',rating:'300'},3000);assert.equal(route.spec.size,'100');assert.equal(route.spec.rating,'300');assert.equal(route.engineering.length,5);
 await e.undoAsync();assert.ok(!e.getRoutes()[0].spec.size);
});
test('The pipe has the last word on size and class; the last type stays when the size has it',async()=>{
 const host={size:'200',schedule:'40',rating:'300'},c=placeChoices('VALVE',{...FIRST_OPTIONS,type:'GLOBE',size:'50',rating:'150'},host,env),v=values(c);
 assert.equal(v.size,'200');assert.equal(v.rating,'300');assert.equal(v.type,'GLOBE');assert.ok(c.fields.filter(f=>['size','rating'].includes(f.key)).every(f=>f.fixed));assert.match(c.fitting.name,/Globe valve DN 200/);
});
test('Butt weld, wafer and valve only',async()=>{
 const host={size:'150',schedule:'40',rating:'150'},bw=placeChoices('VALVE',{...FIRST_OPTIONS,type:'BALL',ends:'BW|NA'},host,env);assert.equal(bw.fitting.lengthMm,457);assert.ok(!bw.fitting.payload.assembly);
 const wafer=placeChoices('VALVE',{...FIRST_OPTIONS,type:'WAFER_CHECK'},host,env);assert.equal(wafer.fitting.payload.assembly.kind,'WAFER_VALVE');assert.ok(Math.abs(wafer.fitting.lengthMm-(98+6.6+174))<1e-6);
 const alone=placeChoices('VALVE',{...FIRST_OPTIONS,type:'GATE',joint:'ALONE'},host,env);assert.equal(alone.fitting.lengthMm,267);
 for(const [type,joint] of [['WAFER_CHECK',''],['GATE','ALONE'],['BUTTERFLY_LUG','']]){const e=await pipe(),{route}=await place(e,'VALVE',{type,joint},3000);assert.equal(route.segments.length,2,type);}
});
test('Flange pair, one flange and a blind at the open end',async()=>{
 const e=await pipe(),{c,route}=await place(e,'FLANGE',{type:'PAIR'},3000);assert.ok(Math.abs(c.fitting.lengthMm-177.3)<1e-6);assert.deepEqual(route.engineering.map(x=>x.type),['FLANGE','GASKET','FLANGE']);
 for(const type of ['END','BLIND']){const x=await pipe(),nodeId=x.getRoutes()[0].nodes.at(-1).id,r=(await place(x,'FLANGE',{type},null,{nodeId})).route;assert.equal(r.engineering.length,1,type);assert.equal(r.engineering[0].payload.endFitting,type==='END'?'FLANGE':'BLIND');}
});
test('Tee towards a side, reducer with the smaller pipe behind it, support',async()=>{
 const e=await pipe(),{c,route}=await place(e,'TEE',{branch:'100'},3000,{direction:{x:0,y:1,z:0}}),tee=route.engineering[0],branch=route.nodes.find(n=>n.id===tee.ports.branch);
 assert.equal(c.fitting.name,'Tee DN 150 x 100');assert.ok(branch.y>100&&branch.x===3000);assert.deepEqual(pipes(route),[3000-c.fitting.lengthMm/2,3000-c.fitting.lengthMm/2]);
 const r=await place(await pipe(),'REDUCER',{branch:'100'},3000);assert.equal(r.c.fitting.lengthMm,140);assert.equal(r.route.segments.at(-1).properties.size,'100');
 const s=await place(await pipe(),'SUPPORT',{type:'GUIDE'},1500);assert.equal(s.route.segments.length,1);assert.equal(s.route.engineering[0].type,'SUPPORT');
});
test('A pipe that is too short says so; nothing is cut',async()=>{
 const host={size:'150',schedule:'40',rating:'150'},{fitting}=placeChoices('VALVE',{...FIRST_OPTIONS,type:'GATE'},host,env);assert.equal(freeRange(449,fitting),null);assert.ok(freeRange(450,fitting));
 const e=await pipe(undefined,400),frame=frameOf(e);assert.match(tryOnPipe(frame,placeCommands({frame,stationMm:200,fitting,host,id:'x'})).problem,/not enough pipe|needs to fit|does not fit|Unresolved/i);assert.equal(e.getRoutes()[0].segments.length,1);
});
test('Without a pipe: along a direction, with its two ends',async()=>{
 const e=newEngine(),c=placeChoices('VALVE',{...FIRST_OPTIONS,type:'GATE',size:'150'},null,env);await e.executeAsync(freeFitting(c.fitting,{x:100,y:200,z:300},'Y','F-1'));
 const part=e.getInlineComponents()[0];assert.equal(part.type,'VALVE');assert.deepEqual(part.geometry.ep1,{x:100,y:66.5,z:300});assert.deepEqual(part.geometry.ep2,{x:100,y:333.5,z:300});
});
test('Supports get the next free name; a corner that was open before is not reported again',async()=>{
 const e=await pipe();for(const at of [1000,2000]){const frame=frameOf(e),host=pipeValues(frame.route,frame.segment),{fitting}=placeChoices('SUPPORT',FIRST_OPTIONS,host,env);fitting.payload.supportName=nextSupportName(e.getState().model);await e.executePrepared(placeCommands({frame,stationMm:at,fitting,host,id:'s'+at}));}
 assert.deepEqual(e.getRoutes()[0].engineering.map(x=>x.payload.supportName),['PS-1','PS-2']);
 const c=newEngine();await c.executeAsync(createCommand(T.ROUTE_POLYLINE_CREATE,{routeId:'L-1',points:[{x:0,y:0,z:0},{x:6000,y:0,z:0},{x:6000,y:4000,z:0}],spec:{size:'150',schedule:'40',rating:'150'}}));
 const before=c.getState().model;await place(c,'TEE',{branch:'150'},3000,{direction:{x:0,y:1,z:0}});assert.deepEqual(addedFindings(before,c.getState().model).filter(f=>f.level!=='note').map(f=>f.text),[]);assert.ok(newFindings(before,c.getState().model).some(f=>f.kind==='CORNER'),'the texts alone would report it');
});
