// Walls, slabs, extrusions and placed objects: closed solids with the right volume, corners that
// close without overlap, and one command for every edit with undo.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createRouteEngine} from '../editor/route-engine.js';
import {createCommand,CommandTypes} from '../editor/command-types.js';
import {orientedClosedIndices} from '../core/engineering/mesh-boolean-output.js';
import {shapeRecord,wallGeometry,outlineGeometry,shapeSolid,shapeProblem,wallLine,shapeCorners} from '../core/engineering/shape-solid.js';
import {placedRecord,placedCorners} from '../core/engineering/placed-object.js';
const P=(x,y,z=0)=>({x,y,z}),near=(a,b,tol=1e-6)=>assert.ok(Math.abs(a-b)<=tol,a+' is not '+b);
const wall=(id,a,b,more={})=>shapeRecord(id,wallGeometry(a,b,{heightMm:2700,thicknessMm:150,...more}),{name:more.name,material:'Plaster'});
const engine=()=>{const e=createRouteEngine();return {e,run:p=>e.execute(createCommand(CommandTypes.EDIT_SOLIDS,p)),get:id=>e.getInlineComponents().find(c=>c.id===id),all:()=>e.getInlineComponents()};};
/** Signed volume from the triangles themselves, so orientation and closure are both checked. */
function meshVolume(c){const s=shapeSolid(c);assert.ok(s,shapeProblem(c));assert.ok(orientedClosedIndices(s.indices),'closed');const v=i=>[0,1,2].map(k=>s.positions[i*3+k]);let sum=0;for(let i=0;i<s.indices.length;i+=3){const [a,b,d]=[0,1,2].map(k=>v(s.indices[i+k]));sum+=(a[0]*(b[1]*d[2]-b[2]*d[1])+a[1]*(b[2]*d[0]-b[0]*d[2])+a[2]*(b[0]*d[1]-b[1]*d[0]))/6;}near(sum,s.volumeMm3,s.volumeMm3*1e-9);return sum;}
const door=(id,alongMm)=>({id,kind:'DOOR',alongMm,widthMm:900,sillMm:0,heightMm:2100}),window=(id,alongMm,sillMm=900)=>({id,kind:'WINDOW',alongMm,widthMm:1500,sillMm,heightMm:1250});

test('a wall with a door and two windows at one sill height is a closed solid',()=>{
 const c=wall('w',P(1000,2000,300),P(9000,2000,300),{openings:[door('d',500),window('a',2000),window('b',4500)]});
 near(meshVolume(c),(8000*2700-900*2100-2*1500*1250)*150,1);
 const s=shapeSolid(c);near(s.areaMm2,2*(8000*2700-900*2100-2*1500*1250)+150*(2*8000+2*2700+2*2100+2*2*(1500+1250)),1e-3*s.areaMm2);
});
test('two hundred walls at any angle, with one to six openings, all close',()=>{
 let n=0;for(let i=0;i<200;i++){const k=1+i%6,a=i*37%360*Math.PI/180,l=2000+k*1100,o=Array.from({length:k},(_,j)=>({id:'o'+j,kind:j%4?'WINDOW':'DOOR',alongMm:100+j*1100+(i%3)*11.3,widthMm:700+(j*i)%200,sillMm:j%4?600+(i%4?0:j*37):0,heightMm:j%4?1100:2100}));meshVolume(wall('w'+i,P(i*10,0,i),P(i*10+Math.cos(a)*l,Math.sin(a)*l,i),{openings:o}));n++;}
 assert.equal(n,200);
});
test('slabs hang below their level and extrusions stand on it, both with holes',()=>{
 const ring=[P(0,0,100),P(5000,0,100),P(5000,3000,100),P(2000,3000,100),P(2000,4000,100),P(0,4000,100)],hole=[P(1000,1000,100),P(2000,1000,100),P(2000,2000,100),P(1000,2000,100)];
 for(const [kind,low,high] of [['SLAB',-200,0],['EXTRUSION',0,200]]){const c=shapeRecord('s',outlineGeometry(kind,ring,200,[hole]));near(meshVolume(c),(17e6-1e6)*200,1);const zs=shapeCorners(c).map(p=>p.z);near(Math.min(...zs),100+low);near(Math.max(...zs),100+high);}
 assert.match(shapeProblem(shapeRecord('x',outlineGeometry('SLAB',[P(0,0),P(10,10),P(10,0),P(0,10)],100))),/crosses itself/);
});
test('four walls of a room meet in mitred corners: no gap, no overlap',()=>{
 const {run,all}=engine(),q=[P(0,0),P(6000,0),P(6000,4000),P(0,4000)];
 run({operation:'add',components:q.map((p,i)=>wall('w'+i,p,q[(i+1)%4]))});
 const total=all().reduce((s,c)=>s+meshVolume(c),0);near(total,(6150*4150-5850*3850)*2700,10);
 assert.deepEqual(all().map(c=>c.attributes.NAME),['Wall','Wall 2','Wall 3','Wall 4']);assert.deepEqual(all()[0].geometry.ends,{start:[75,-75],end:[75,-75]});
});
test('a wall that ends on another one stops at its face, at any angle',()=>{
 const {run,get}=engine();run({operation:'add',components:[wall('a',P(0,0),P(8000,0)),wall('t',P(3000,0),P(3000,4000)),wall('s',P(6000,4000),P(5000,0))]});
 near(meshVolume(get('t')),(4000-75)*150*2700,1);const low=shapeCorners(get('s')).map(p=>p.y).filter(y=>y<1000);assert.equal(low.length,4);for(const y of low)near(y,75,1e-6);
 assert.equal(get('a').geometry.ends,undefined);
});
test('three walls at one point: two run through and the third stops at them',()=>{
 const {run,get}=engine();run({operation:'add',components:[wall('l',P(0,0),P(3000,0)),wall('r',P(3000,0),P(8000,0)),wall('t',P(3000,4000),P(3000,0))]});
 assert.equal(get('l').geometry.ends,undefined);assert.equal(get('r').geometry.ends,undefined);near(meshVolume(get('t')),(4000-75)*150*2700,1);
});
test('moving a wall takes the joined ends along, and openings keep their place',()=>{
 const {e,run,get}=engine(),q=[P(0,0),P(6000,0),P(6000,4000),P(0,4000)];
 run({operation:'add',components:[...q.map((p,i)=>wall('w'+i,p,q[(i+1)%4],i===3?{openings:[window('v',1000)]}:{})),wall('mid',P(3000,0),P(3000,4000))]});
 const before=e.getState().model.components;run({operation:'translate',ids:['w0'],delta:P(0,-1000)});
 assert.deepEqual(wallLine(get('w1')).map(p=>p.y),[-1000,4000]);assert.deepEqual(wallLine(get('w3')).map(p=>p.y),[4000,-1000]);assert.deepEqual(wallLine(get('mid')).map(p=>p.y),[-1000,4000]);
 near(get('w3').geometry.openings[0].alongMm,1000);
 run({operation:'translate',ids:['w2'],delta:P(0,500)});near(get('w3').geometry.openings[0].alongMm,1500);assert.deepEqual(wallLine(get('w3')).map(p=>p.y),[4500,-1000]);
 e.undo();e.undo();assert.deepEqual(e.getState().model.components,before);
 run({operation:'stretch',ids:['w0'],end:'end',delta:P(1000,0)});assert.equal(wallLine(get('w1'))[0].x,7000);near(get('mid').geometry.lengthMm,4000);
});
test('one command turns, scales, copies in a grid or a circle, and gives every copy its own name',()=>{
 const {run,get,all}=engine();run({operation:'add',components:[wall('w',P(0,0),P(2000,0))]});
 run({operation:'copy',ids:['w'],grid:[{delta:P(3000,0),count:2},{delta:P(0,5000),count:1}],copyId:'g'});assert.equal(all().length,6);assert.equal(new Set(all().map(c=>c.attributes.NAME)).size,6);
 run({operation:'copy',ids:['w'],around:{pivot:P(0,0),angle:90,count:3},copyId:'r'});assert.equal(all().length,9);
 run({operation:'rotate',ids:['w'],pivot:P(0,0),axis:'X',angle:90});near(meshVolume(get('w')),2000*2700*150,1);
 run({operation:'scale',ids:['w'],pivot:P(0,0),factor:2});near(meshVolume(get('w')),8*2000*2700*150,10);
 run({operation:'delete',ids:['w']});assert.equal(get('w'),undefined);
});
test('values, openings and refusals',()=>{
 const {run,get}=engine();run({operation:'add',components:[wall('w',P(0,0),P(5000,0))]});
 run({operation:'opening',ids:['w'],openingId:'o',values:{kind:'WINDOW',alongMm:500,widthMm:1500,sillMm:900,heightMm:1250}});near(meshVolume(get('w')),(5000*2700-1500*1250)*150,1);
 run({operation:'set',ids:['w'],values:{name:'West wall',group:'House / Walls',material:'Brick',thicknessMm:200,levelMm:100}});const c=get('w');assert.deepEqual([c.label,c.attributes.GROUP,c.attributes.MATERIAL,c.geometry.thicknessMm,c.geometry.origin.z],['West wall','House/Walls','Brick',200,100]);
 assert.throws(()=>run({operation:'set',ids:['w'],values:{heightMm:2100}}),/Window reaches 2150 mm and the wall is 2100 mm high/);
 assert.throws(()=>run({operation:'opening',ids:['w'],openingId:'p',values:{kind:'DOOR',alongMm:1900,widthMm:900,sillMm:0,heightMm:2100}}),/overlap/);
 assert.throws(()=>run({operation:'stretch',ids:['w'],end:'end',delta:P(-3500,0)}),/does not fit/);assert.equal(get('w'),c);
 run({operation:'opening',ids:['w'],openingId:'o',remove:true});near(meshVolume(get('w')),5000*2700*200,1);
});
test('a placed object keeps its size and foot, whatever is done to it',()=>{
 const {run,get}=engine(),file={id:'glb-1',title:'Chair',sizeMm:[500,450,900],footMm:[10,20,0]};run({operation:'add',components:[placedRecord('c',file,P(1000,1000,0))]});
 const size=()=>{const p=placedCorners(get('c'));return ['x','y','z'].map(k=>Math.round((Math.max(...p.map(q=>q[k]))-Math.min(...p.map(q=>q[k])))*1e6)/1e6);};
 assert.deepEqual(size(),[500,450,900]);run({operation:'rotate',ids:['c'],pivot:P(1000,1000,0),axis:'Z',angle:90});assert.deepEqual(size(),[450,500,900]);
 run({operation:'scale',ids:['c'],pivot:P(1000,1000,0),factor:2});assert.deepEqual(size(),[900,1000,1800]);run({operation:'set',ids:['c'],values:{scale:1}});assert.deepEqual(size(),[450,500,900]);
});
test('the same edit goes through the background path with the same result',async()=>{
 const {e,run,get}=engine();run({operation:'add',components:[wall('a',P(0,0),P(4000,0)),wall('b',P(4000,0),P(4000,3000))]});
 const direct=createRouteEngine();direct.replaceProject({model:e.getState().model});const p={operation:'translate',ids:['a'],delta:P(0,-500)};
 await e.executeAsync(createCommand(CommandTypes.EDIT_SOLIDS,p));direct.execute(createCommand(CommandTypes.EDIT_SOLIDS,p));assert.deepEqual(e.getInlineComponents(),direct.getInlineComponents());assert.equal(get('b').geometry.lengthMm,3500);
});
