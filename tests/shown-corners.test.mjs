// How a pipe corner is shown: a curve where the model has none yet, and nothing in the model changes for it.
import test from 'node:test';
import assert from 'node:assert/strict';
import {ShownCorners,isBareCorner,isShownCurve,shownParts} from '../core/engineering/shown-corners.js';
import {isVisualRouteCorner} from '../core/engineering/visual-route-corner.js';
import {routeModelToComponents} from '../editor/route-engine-utils.js';

const P=(x,y,z=0)=>({x,y,z}),dist=(a,b)=>Math.hypot(b.x-a.x,b.y-a.y,b.z-a.z);
const close=(a,b,tolerance=1e-6)=>assert.ok(Math.abs(a-b)<=tolerance,`${a} is not ${b}`);
const near=(a,b)=>assert.ok(dist(a,b)<1e-6,JSON.stringify(a)+' is not '+JSON.stringify(b));
const freeze=o=>{if(o&&typeof o==='object'&&!Object.isFrozen(o)){Object.freeze(o);Object.values(o).forEach(freeze);}return o;};
/** The parts of a run that was drawn through these points. */
function run(points,{spec={},segments}={}){
 const nodes=points.map((p,i)=>({id:'n'+i,...p}));
 return freeze(routeModelToComponents([{id:'r',spec:{size:'NPS8',odMm:219.1,wallThicknessMm:8.18,...spec},nodes,segments:segments||points.slice(1).map((_,i)=>({id:'s'+i,from:'n'+i,to:'n'+(i+1),kind:'PIPE'}))}]));
}
const show=parts=>{const rule=new ShownCorners().load(parts),all=parts.map(c=>rule.shown(c));return {rule,all,curves:all.filter(isShownCurve),pipes:all.filter(c=>c.type==='PIPE'),sharp:all.filter(isBareCorner)};};
const pipe=(id,a,b,geometry={})=>({id,type:'PIPE',attributes:{},geometry:{origin:a,ep1:a,ep2:b,bore:200,odMm:219.1,wallThicknessMm:8.18,...geometry}});

test('a drawn corner is shown as a long radius bend, and both pipes end where it starts',()=>{
 const parts=run([P(0,0),P(2500,0),P(2500,2000)]),{curves,pipes}=show(parts),[c]=curves,g=c.geometry;
 assert.equal(curves.length,1);assert.equal(g.bendRadiusMm,304.8); // 1.5 times 8 inch
 near(g.cp,P(2500,0));near(g.ep1,P(2500-304.8,0));near(g.ep2,P(2500,304.8));
 near(pipes[0].geometry.ep2,g.ep1);near(pipes[1].geometry.ep1,g.ep2);near(pipes[0].geometry.ep1,P(0,0));
 assert.equal(g.odMm,219.1);assert.equal(g.wallThicknessMm,8.18);assert.equal(c.attributes.ANGLE,'90');assert.match(c.attributes.NOTE,/304\.8 mm radius\. The model has no elbow here yet/);
 // A slanted corner: the curve is shorter, the radius the same.
 const slant=show(run([P(0,0),P(2000,0),P(4000,2000)])).curves[0];assert.equal(slant.geometry.bendRadiusMm,304.8);assert.equal(slant.attributes.ANGLE,'45');close(dist(slant.geometry.ep1,slant.geometry.cp),304.8*Math.tan(Math.PI/8));
});
test('nothing in the model changes, so lengths and lists stay as they are',()=>{
 const parts=run([P(0,0),P(2500,0),P(2500,2000)]),before=JSON.stringify(parts);show(parts);shownParts(parts); // the parts are frozen: a write would fail
 assert.equal(JSON.stringify(parts),before);const corner=parts.find(c=>c.type==='ELBOW');assert.ok(isVisualRouteCorner(corner)&&isBareCorner(corner)&&!isShownCurve(corner));
});
test('the radius follows the size, and a radius of the route wins',()=>{
 const radius=spec=>show(run([P(0,0),P(2500,0),P(2500,2000)],{spec})).curves[0].geometry.bendRadiusMm;
 assert.equal(radius({size:'NPS2',odMm:60.3,wallThicknessMm:3.91}),76.2);assert.equal(radius({size:'DN100',odMm:114.3,wallThicknessMm:6.02}),152.4);
 assert.equal(radius({size:'NPS1/2',odMm:21.3,wallThicknessMm:2.77}),38.1); // never tighter than one and a half inch
 assert.equal(radius({bendRadiusMm:600}),600);
});
test('two corners share a pipe that is too short for both, and a pipe that is far too short leaves them sharp',()=>{
 const some=show(run([P(0,0),P(2000,0),P(2000,500),P(4000,500)]));assert.equal(some.curves.length,2);
 for(const c of some.curves)close(c.geometry.bendRadiusMm,249); // half of 500, less 2 mm of pipe between them
 close(dist(some.pipes[1].geometry.ep1,some.pipes[1].geometry.ep2),2);
 const short=show(run([P(0,0),P(2000,0),P(2000,200),P(4000,200)]));assert.equal(short.curves.length,0);assert.equal(short.sharp.length,2);
 assert.deepEqual(short.all,run([P(0,0),P(2000,0),P(2000,200),P(4000,200)]));
 // One long side does not help a corner whose other side is short.
 const end=show(run([P(0,0),P(2000,0),P(2000,100)]));assert.equal(end.curves.length,0);
});
test('a third pipe makes it a branch, and a straight run has no bend',()=>{
 const parts=run([P(0,0),P(2500,0),P(2500,2000)]),branch=show([...parts,pipe('b',P(2500,0),P(4000,0))]);
 assert.equal(branch.curves.length,0);assert.equal(branch.sharp.length,1);near(branch.pipes[0].geometry.ep2,P(2500,0));
 assert.equal(show(run([P(0,0),P(1000,0),P(2500,0)])).curves.length,0);
});
test('an elbow of a file cuts the pipes that run on to its corner, and takes its outside diameter from them',()=>{
 const elbow={id:'e',type:'ELBOW',attributes:{},geometry:{origin:P(2500,0),cp:P(2500,0),ep1:P(2195.2,0),ep2:P(2500,304.8),bore:200}};
 const {all,pipes}=show(freeze([pipe('a',P(0,0),P(2500,0)),pipe('b',P(2500,0),P(2500,2000)),elbow]));
 near(pipes[0].geometry.ep2,elbow.geometry.ep1);near(pipes[1].geometry.ep1,elbow.geometry.ep2);assert.equal(all[2].geometry.odMm,219.1);near(all[2].geometry.ep1,elbow.geometry.ep1);
 // Pipes that already end at the elbow stay as they are.
 const cut=freeze([pipe('a',P(0,0),P(2195.2,0)),pipe('b',P(2500,304.8),P(2500,2000)),elbow]);assert.deepEqual(show(cut).all,cut);
 // Two elbows that overlap on a short pipe leave a stub inside them, never a pipe that runs backwards.
 const next={id:'f',type:'ELBOW',attributes:{},geometry:{origin:P(2500,500),cp:P(2500,500),ep1:P(2500,195.2),ep2:P(2804.8,500),bore:200}};
 const stub=show([pipe('a',P(0,0),P(2500,0)),pipe('b',P(2500,0),P(2500,500)),pipe('c',P(2500,500),P(5000,500)),elbow,next]).pipes[1].geometry;close(stub.ep2.y-stub.ep1.y,2);
});
test('an elbow that was placed without dimensions is shown as a bend too',()=>{
 const open={id:'e',type:'ELBOW',attributes:{'ENGINEERING-PLACEMENT-STATUS':'UNRESOLVED'},geometry:{origin:P(2500,0),ep1:null,ep2:null,cp:null,odMm:219.1}};
 const {curves}=show(freeze([pipe('a',P(0,0),P(2500,0)),pipe('b',P(2500,2000),P(2500,0)),open]));
 assert.equal(curves.length,1);assert.equal(curves[0].geometry.bendRadiusMm,304.8);near(curves[0].geometry.cp,P(2500,0));assert.match(curves[0].attributes.NOTE,/The elbow has no dimensions yet/);
});
test('where two corners lie on one point only one is shown: the elbow with its own ends',()=>{
 const parts=run([P(0,0),P(2500,0),P(2500,2000)]),elbow={id:'e',type:'ELBOW',attributes:{},geometry:{origin:P(2500,0),cp:P(2500,0),ep1:P(2100,0),ep2:P(2500,400),bore:200}};
 for(const all of [[...parts,elbow],[elbow,...parts]]){const seen=show(all);assert.equal(seen.curves.length,0);assert.equal(seen.sharp.length,1);near(seen.pipes[0].geometry.ep2,P(2100,0));near(seen.pipes[1].geometry.ep1,P(2500,400));}
});
test('two pipes that meet without any part between them, as from two lines of a drawing, have a bend there too',()=>{
 const attributes={'PIPELINE-REFERENCE':'L-3',SIZE:'NPS8',ROUTE_ID:'A',SEGMENT_ID:'S',SOURCE:'route-engine','INSULATION-THICKNESS':50},a={...pipe('a',P(0,0),P(2500,0)),attributes},b=pipe('b',P(2500,2000),P(2500,0)),both=freeze([b,a]);
 const {rule,all}=show(both),[c,...more]=rule.extra(),[second,first]=all;assert.equal(more.length,0);assert.ok(isShownCurve(c));assert.equal(c.type,'ELBOW');assert.equal(c.geometry.bendRadiusMm,304.8);near(c.geometry.cp,P(2500,0));near(first.geometry.ep2,c.geometry.ep1);near(second.geometry.ep2,c.geometry.ep2);near(first.geometry.ep1,P(0,0));
 // It has the line, the size and the insulation of its pipe, but not the pipe's own identity. A click on it means that pipe.
 assert.deepEqual([c.attributes['PIPELINE-REFERENCE'],c.attributes.SIZE,c.attributes['INSULATION-THICKNESS'],c.attributes.SEGMENT_ID],['L-3','NPS8',50,undefined]);assert.match(c.attributes.NOTE,/The model has no elbow here yet/);assert.equal(c.metadata.cornerOf,'a');assert.deepEqual(rule.along(['a','b','x']),[c.id]);
 const files=shownParts(both);assert.deepEqual(files.map(x=>x.type),['PIPE','PIPE','ELBOW']);assert.equal(files[1].attributes['LENGTH-TO-CORNER-MM'],2500);
 const none=(...parts)=>assert.equal(new ShownCorners().load(parts).extra().length,0);
 none(a,b,pipe('c',P(2500,0),P(4000,0)));none(a,pipe('b',P(2500,0),P(5000,0)));none(a,pipe('b',P(2500,3),P(2500,2000)));none(a,{...b,geometry:{...b.geometry,equipmentJoint:{}}}); // a branch, a straight run, a gap, a joint of equipment
 none(a,pipe('b',P(2500,0),P(2500,2000),{odMm:114.3,bore:100})); // two sizes
 none(a,b,{id:'e',type:'ELBOW',attributes:{},geometry:{origin:P(2500,0),cp:P(2500,0),ep1:P(2100,0),ep2:P(2500,400),bore:200}}); // an elbow of its own
 // A tee without dimensions, whose run ends there now. A support or a beam on the corner joins nothing.
 const on=type=>({id:'t',type,attributes:{},geometry:{origin:P(2500,0),ep1:P(2500,0),ep2:P(2500,0),bore:200}});for(const type of ['TEE','OLET','VALVE','WELD'])none(a,b,on(type));for(const type of ['SUPPORT','STEEL-MEMBER'])assert.equal(new ShownCorners().load([a,b,on(type)]).extra().length,1);
 const live=new ShownCorners().load([a,b]);assert.deepEqual(live.change({added:[on('TEE')]}).gone,[c.id]);assert.equal(live.shown(a),a);assert.deepEqual(live.change({removedIds:['t']}).redraw.map(x=>x.id).sort(),['a','b',c.id]);
 // Three lines in a row share the middle one, like the corners of a run.
 const row=show([a,pipe('b',P(2500,0),P(2500,500)),pipe('c',P(2500,500),P(5000,500))]);assert.deepEqual(row.rule.extra().map(x=>x.geometry.bendRadiusMm),[249,249]);
});
test('files for review leave a sharp corner out, and tell both lengths of a pipe that ends at a curve',()=>{
 const parts=shownParts(run([P(0,0),P(2500,0),P(2500,2000),P(2500,2100)]));
 assert.deepEqual(parts.map(c=>c.type).sort(),['ELBOW','PIPE','PIPE','PIPE']);assert.deepEqual(parts.filter(c=>c.type==='PIPE').map(c=>c.attributes['LENGTH-TO-CORNER-MM']),[2500,2000,undefined]);
 const plain=run([P(0,0),P(2500,0)]);assert.equal(shownParts(plain),plain);
});
test('a change gives the same picture as loading the whole model again',()=>{
 // Corners, elbows and pipes on a small grid, so that they often meet; then a few hundred random changes.
 let seed=20261224;const random=()=>{seed=seed+0x6D2B79F5|0;let t=Math.imul(seed^seed>>>15,1|seed);t=t+Math.imul(t^t>>>7,61|t)^t;return ((t^t>>>14)>>>0)/4294967296;},pick=n=>Math.floor(random()*n);
 const spot=()=>P(pick(4)*(random()<.2?300:1200),pick(3)*1200,pick(2)*1200),others=(id,p)=>[P(p.x-300,p.y,p.z),P(p.x,p.y+300,p.z)];
 const make=id=>{
  const p=spot(),kind=random();if(kind<.05)return {id,type:'TEE',attributes:{},geometry:{origin:p,ep1:p,ep2:p,bore:200}};if(kind<.6){let q=spot();while(dist(p,q)<1)q=spot();return pipe(id,p,q,random()<.05?{equipmentJoint:{}}:{odMm:random()<.3?114.3:219.1,bore:random()<.3?100:200});}
  if(kind<.8)return {id,type:'ELBOW',attributes:{'ENGINEERING-BEND-BASIS':'VISUAL_CORNER_ONLY'},metadata:{source:{}},geometry:{origin:p,cp:p,bore:200,ep1:others(id,p)[0],ep2:others(id,p)[1]}};
  if(kind<.9)return {id,type:'ELBOW',attributes:{},geometry:{origin:p,cp:p,ep1:others(id,p)[0],ep2:others(id,p)[1],bore:200}};
  return {id,type:'ELBOW',attributes:{},geometry:{origin:p,ep1:null,ep2:null,cp:null}};
 };
 const look=c=>JSON.stringify([c.type,c.geometry.ep1,c.geometry.ep2,c.geometry.bendRadiusMm??null,c.geometry.odMm??null,c.attributes['ENGINEERING-BEND-BASIS']??null]);
 let model=new Map(),curves=0,told=0,meetings=0;const bends=new Map();const live=new ShownCorners(),pictures=new Map();
 for(let step=0;step<600;step++){
  const added=[],updated=[],removedIds=[],ids=[...model.keys()];
  for(let i=0;i<1+pick(3);i++){const what=random();
   if(what<.45||model.size<8){const id='p'+step+'_'+i;added.push(make(id));}
   else{const id=ids[pick(ids.length)];if([...updated,...added].some(c=>c.id===id)||removedIds.includes(id))continue;if(what<.75)updated.push(make(id));else removedIds.push(id);}
  }
  const {redraw,gone}=live.change({added,updated,removedIds}),names=new Set(redraw.map(c=>c.id));assert.equal(names.size,redraw.length,'nothing is drawn twice');
  for(const id of removedIds){model.delete(id);pictures.delete(id);}for(const c of [...updated,...added])model.set(c.id,c);
  const whole=new ShownCorners().load([...model.values()]);
  for(const c of model.values()){
   const now=look(live.shown(c)),fresh=[...added,...updated].includes(c);assert.equal(now,look(whole.shown(c)),'step '+step+' '+c.id);
   if(!fresh)assert.equal(names.has(c.id),now!==pictures.get(c.id),'step '+step+': '+c.id+(names.has(c.id)?' was redrawn for nothing':' should have been redrawn'));
   pictures.set(c.id,now);curves+=isShownCurve(live.shown(c));
  }
  // The curves between two pipes without a corner in the model: a view that follows the changes holds the same ones.
  for(const id of gone){assert.ok(bends.delete(id),'step '+step+': '+id+' was not there');assert.ok(!names.has(id));}
  for(const c of redraw)if(!model.has(c.id)){assert.notEqual(bends.get(c.id),look(c),'step '+step+': '+c.id+' was redrawn for nothing');bends.set(c.id,look(c));}
  const sorted=m=>[...m].sort(([a],[b])=>a<b?-1:1),now=whole.extra().map(c=>[c.id,look(c)]);assert.deepEqual(sorted(bends),sorted(now),'step '+step);meetings+=now.length;
  told+=redraw.length;assert.equal(live.corners.size,whole.corners.size);assert.equal(live.pipes.size,whole.pipes.size);
 }
 assert.ok(curves>300&&told>100&&meetings>100,`the changes were too tame: ${curves} curves, ${told} redrawn, ${meetings} between two pipes`); // otherwise this test would prove nothing
 assert.deepEqual(live.change({removedIds:[...model.keys()]}).gone.sort(),[...bends.keys()].sort());assert.equal(live.corners.size+live.pipes.size+live.fittings.size+live.spots.size,0); // nothing stays behind
});
