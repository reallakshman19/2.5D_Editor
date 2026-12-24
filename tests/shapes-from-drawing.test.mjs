// 2D lines to walls, slabs, extrusions and openings.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {planShapesFromDrawing} from '../formats/dxf/semantic/shapes-from-drawing.js';
import {applySolidPlan,planSolidEdit} from '../core/engineering/solid-edit.js';
import {shapeSolid} from '../core/engineering/shape-solid.js';
import {wallAt,openingPlace} from '../core/engineering/wall-openings.js';
let n=0;const uid=()=>'u'+ ++n,P=(x,y)=>({x,y,z:0}),line=(a,b)=>({id:'e'+ ++n,type:'LINE',geometry:{start:a,end:b}}),poly=(vertices,closed=true)=>({id:'e'+ ++n,type:'LWPOLYLINE',geometry:{vertices,closed},attributes:{}});
const base={documentId:'d',mmPerUnit:1,levelMm:0,heightMm:2700,thicknessMm:150,uid},plan=(e,o)=>planShapesFromDrawing(e,{...base,...o}),ring=(x,y,w,h)=>[P(x,y),P(x+w,y),P(x+w,y+h),P(x,y+h)];
const volume=c=>shapeSolid(c).volumeMm3;
test('a closed polyline makes four walls; the same lines again make nothing',()=>{
 const e=[poly(ring(0,0,6000,4000))],r=plan(e,{use:'WALL'});assert.equal(r.components.length,4);const model=applySolidPlan([],planSolidEdit([],{operation:'add',components:r.components}));
 assert.ok(Math.abs(model.reduce((s,c)=>s+volume(c),0)-(6150*4150-5850*3850)*2700)<10);const again=plan(e,{use:'WALL',existing:model});assert.equal(again.components.length,0);assert.equal(again.left.get('already in the model'),4);
});
test('units of the drawing are respected',()=>{assert.equal(plan([line(P(0,0),P(6,0))],{use:'WALL',mmPerUnit:1000}).components[0].geometry.lengthMm,6000);});
test('outlines become slabs, an outline inside becomes a hole, and four single lines are one outline',()=>{
 const r=plan([poly(ring(0,0,6000,4000)),poly(ring(1000,1000,1000,1000)),poly(ring(1200,1200,300,300))],{use:'SLAB',heightMm:200});assert.equal(r.components.length,2);assert.equal(volume(r.components[0]),(24e6-1e6)*200);assert.equal(volume(r.components[1]),9e4*200);
 const q=ring(0,0,3000,2000),four=[line(q[0],q[1]),line(q[2],q[1]),line(q[2],q[3]),line(q[0],q[3])];assert.equal(volume(plan(four,{use:'SLAB',heightMm:100}).components[0]),6e8);
 const open=plan([line(P(0,0),P(1,0))],{use:'SLAB',heightMm:100});assert.equal(open.components.length,0);assert.equal(open.left.get('not a closed outline'),1);
});
test('round outlines: a circle and a polyline with arcs',()=>{
 const c=plan([{id:'c',type:'CIRCLE',geometry:{center:P(0,0),radius:500}}],{use:'EXTRUSION',heightMm:700}).components[0];assert.ok(Math.abs(volume(c)/(Math.PI*25e4*700)-1)<.004);
 const v=ring(0,0,2000,1000);v[1].bulge=1;const s=plan([poly(v)],{use:'EXTRUSION',heightMm:100}).components[0];assert.ok(Math.abs(volume(s)/((2e6+Math.PI*25e4/2)*100)-1)<.002);
});
test('short lines on a wall become doors and windows in it',()=>{
 const walls=plan([poly(ring(0,0,6000,4000))],{use:'WALL'}).components,doors=plan([line(P(5000,20),P(4100,20)),line(P(3000,2000),P(3900,2000))],{use:'DOOR',heightMm:2100,existing:walls});
 assert.deepEqual(doors.openings.map(o=>[o.id===walls[0].id,o.values]),[[true,{kind:'DOOR',alongMm:4100,widthMm:900,sillMm:0,heightMm:2100}]]);assert.equal(doors.left.get('not on a wall of the model'),1);
 const wall=wallAt(walls,P(100,2000));assert.equal(wall,null);const west=wallAt(walls,P(60,2000));assert.equal(west.component,walls[3]);assert.equal(openingPlace(west.component,100,900),1);assert.equal(openingPlace(west.component,2004,900),1550);
});
