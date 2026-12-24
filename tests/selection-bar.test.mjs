import test from 'node:test';
import assert from 'node:assert/strict';
import {createDragSnap,niceStep,roundTo} from '../js/edit/drag-snap.js';
import {pipesFromDrawing} from '../js/edit/to-model.js';
import {createRouteEngine} from '../editor/route-engine.js';
import {createCommand,CommandTypes} from '../editor/command-types.js';
import {refreshNativePipingRoute} from '../formats/dxf/semantic/native-piping-conversion.js';
import {pipeSectionChoices} from '../core/engineering/pipe-section.js';

const p=(x,y,z=0)=>({x,y,z});
/** Looking straight down, one pixel per 10 mm. */
const plan={rect:()=>({left:0,top:0,right:1000,bottom:1000}),facing:()=>({X:0,Y:0,Z:1}),screen:q=>({x:q.x/10,y:q.y/10})};

test('dragged distances land on 1, 2 or 5 times a power of ten',()=>{
 assert.deepEqual([.03,1,1.1,3,17,60,800].map(niceStep),[.05,1,2,5,20,100,1000]);
 assert.equal(roundTo(1234.4,50),1250);assert.equal(roundTo(.30000004,.1),.3);assert.ok(Object.is(roundTo(-.2,1),0));
});
test('a dragged point meets the nearest point on screen and keeps its level in a straight view',()=>{
 const snap=createDragSnap(plan,[p(0,0,500)],[{point:p(1000,0,4000),kind:'END'},{point:p(1060,0,0),kind:'MID'}]);
 const hit=snap.find(p(1010,20));assert.deepEqual(hit.delta,p(1000,0,0));assert.equal(hit.kind,'END');
 assert.equal(snap.find(p(1200,0)),null,'more than ten pixels away');
 assert.deepEqual(snap.find(p(995,0),'x').delta,p(1000,0,0));
 assert.equal(createDragSnap(plan,[p(0,0)],[{point:p(1000,80),kind:'END'}]).find(p(1000,0),'x'),null,'along one axis only a point on that axis counts');
});

const line=(id,a,b)=>({id,type:'LINE',handle:id,layer:'0',geometry:{start:a,end:b},attributes:{},state:{}});
const options={documentId:'d',revision:1,sourceName:'a.dxf',mmPerUnit:1000,size:150,odMm:168.3,wallThicknessMm:7.11,schedule:'40',levelMm:3500};
test('drawn lines become pipes at the chosen level, in one undo step',async()=>{
 const lines=[line('1',p(0,0),p(6,0)),line('2',p(6,0),p(6,4)),{id:'3',type:'TEXT',geometry:{position:p(0,0)},attributes:{},state:{}}];
 const {routes,left}=pipesFromDrawing(lines,options);assert.equal(routes.length,2);assert.deepEqual(left,{shape:1,done:0});assert.throws(()=>pipesFromDrawing(lines,{...options,wallThicknessMm:90}),/valid physical pipe dimensions/);
 assert.deepEqual(routes[1].nodes.map(n=>[n.x,n.y,n.z]),[[6000,0,3500],[6000,4000,3500]]);
 const engine=createRouteEngine();assert.ok(await engine.executeAsync(createCommand(CommandTypes.ADD_NATIVE_PIPING,{routes},{source:'test'})));
 assert.equal(engine.getState().model.routes.length,2);assert.equal(pipesFromDrawing(lines,options,engine.getState().model.routes).left.done,2);
 await assert.rejects(async()=>engine.executeAsync(createCommand(CommandTypes.ADD_NATIVE_PIPING,{routes},{source:'test'})),/already converted/);
 engine.undo();assert.equal(engine.getState().model.routes.length,0);engine.redo();assert.equal(engine.getState().model.routes.length,2);
});
test('refreshing a pipe from its line keeps the level it was given',()=>{
 const prior=pipesFromDrawing([line('1',p(0,0),p(6,0))],options).routes[0],next=pipesFromDrawing([line('1',p(0,1),p(7,1))],{...options,revision:2,levelMm:0}).routes[0],model={routes:[],connections:[]};
 const route=refreshNativePipingRoute(prior,next,model),again=refreshNativePipingRoute(route,pipesFromDrawing([line('1',p(0,2),p(7,2))],{...options,revision:3,levelMm:0}).routes[0],model);
 assert.deepEqual(route.nodes.map(n=>[n.x,n.y,n.z]),[[0,1000,3500],[7000,1000,3500]]);assert.deepEqual(again.nodes.map(n=>n.z),[3500,3500]);
});
test('the pipe table lists every size once per schedule, smallest first',()=>{
 const rows=pipeSectionChoices();assert.equal(new Set(rows.map(r=>r.nps+'|'+r.schedule)).size,rows.length);assert.ok(rows.every((r,i)=>!i||rows[i-1].odMm<=r.odMm));
});
test('a click inside an outline is told from one beside it',async()=>{
 const {screenHull,areaAround}=await import('../js/renderer/engineering-outline-pick.js');
 const hull=screenHull([[0,0],[10,0],[10,4],[0,4],[5,2],[5,0]].map(([x,y])=>({x,y})));assert.equal(hull.length,4);
 assert.equal(areaAround(hull,5,1),40);assert.equal(areaAround(hull,5,5),null);assert.equal(areaAround(screenHull([{x:0,y:0},{x:9,y:9}]),4,4),null);
});
