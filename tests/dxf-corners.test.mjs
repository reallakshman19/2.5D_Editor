// Elbows and pipe corners are curves in the DXF export, as in the views. The arcs are read back here with the axis
// rule of the format written out once more, so that a mistake in the writer does not hide behind its own reader.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createRouteEngine} from '../editor/route-engine.js';
import {serializeEngineeringExport} from '../formats/engineering/export-snapshot.js';
import {readEngineeringDxfProject} from '../formats/dxf/engineering-project-record.js';

const P=(x,y,z=0)=>({x,y,z}),spec={size:'NPS8',odMm:219.1,wallThicknessMm:8.18,pipeline:'L-1'},R=304.8,near=(a,b,what)=>assert.ok(Math.abs(a-b)<1e-6,`${what}: ${a} is not ${b}`);
const run=(points,own={},id='R1',engine=createRouteEngine({}))=>{engine.execute({type:'ROUTE_POLYLINE_CREATE',payload:{routeId:id,points,spec:{...spec,...own}}});return engine;},model=e=>e.getState().model;
const exportDxf=(m,o={})=>serializeEngineeringExport('dxf',{asShown:true,model:m,...o}),solids={exportDxfPipeMeshes:1,exportDxfFittingMeshes:1};
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],unit=a=>{const l=Math.hypot(...a);return a.map(v=>v/l);},dist=(a,b)=>Math.hypot(...a.map((v,k)=>v-b[k]));
/** The entities of the drawing: lines and arcs with both ends and the direction in which each end leaves them. */
function drawn(text){
 const l=text.split('\n'),at=l.findIndex((v,i)=>v==='ENTITIES'&&l[i-1]==='2')+1,all=[];
 for(let i=at;l[i+1]!=='ENDSEC';){const e={type:l[i+1],v:new Map()};for(i+=2;l[i]!=='0';i+=2)e.v.set(+l[i],l[i+1]);all.push(e);}
 const n=(e,...codes)=>codes.map(c=>Number(e.v.get(c)));
 const pieces=all.filter(e=>e.type==='LINE'||e.type==='ARC').map(e=>{
  if(e.type==='LINE'){const a=n(e,10,20,30),b=n(e,11,21,31),d=unit(b.map((v,k)=>v-a[k]));return {type:e.type,layer:e.v.get(8),ends:[[a,d.map(v=>-v)],[b,d]]};}
  const z=e.v.has(210)?n(e,210,220,230):[0,0,1],x=unit(cross(Math.abs(z[0])<1/64&&Math.abs(z[1])<1/64?[0,1,0]:[0,0,1],z)),y=cross(z,x),[r,from,to]=n(e,40,50,51),c=n(e,10,20,30),on=deg=>{const s=Math.sin(deg*Math.PI/180),t=Math.cos(deg*Math.PI/180);return {p:x.map((v,k)=>v*(c[0]+r*t)+y[k]*(c[1]+r*s)+z[k]*c[2]),d:x.map((v,k)=>-v*s+y[k]*t)};},a=on(from),b=on(to);
  near(Math.hypot(...z),1,'length of the axis');return {type:e.type,layer:e.v.get(8),radius:r,axis:z,turn:(to-from+360)%360,ends:[[a.p,a.d.map(v=>-v)],[b.p,b.d]]};
 });
 return {pieces,arcs:pieces.filter(p=>p.type==='ARC'),lines:pieces.filter(p=>p.type==='LINE'),texts:all.filter(e=>e.type==='TEXT').map(e=>e.v.get(1)).filter(t=>!/^L-1 NPS 8/.test(t)),meshes:all.filter(e=>e.type==='MESH').length};
}
/** Pipes and bends lie end to end without a gap or a kink, and only the two ends of the run are free. */
function smooth({pieces},joints){
 let met=0;for(const [i,p] of pieces.entries())for(const [at,d] of p.ends)for(const [j,q] of pieces.entries())for(const [to,back] of j>i?q.ends:[])if(dist(at,to)<1){met++;assert.ok(dist(at,to)<1e-6,'gap of '+dist(at,to));assert.ok(dist(d,back.map(v=>-v))<1e-6,'kink');}
 assert.equal(met,joints);
}
test('corners are arcs in every direction, and the pipes end where they start',()=>{
 for(const [what,points] of Object.entries({plan:[P(0,0),P(2500,0),P(2500,2000),P(5000,2000),P(5000,0),P(0,-3000)],riser:[P(1e6,2e6,100),P(1002500,2e6,100),P(1002500,2e6,3000),P(1002500,2003000,3000),P(1002500,2003000,200)],skew:[P(0,0,0),P(1500,900,400),P(1200,2600,1900),P(-800,3100,2500),P(-900,900,-1700)]})){
  const out=exportDxf(model(run(points))),d=drawn(out.text),corners=points.length-2;assert.equal(d.arcs.length,corners,what);assert.equal(d.lines.length,corners+1);smooth(d,2*corners);
  for(const a of d.arcs){near(a.radius,R,'radius');assert.ok(a.turn>0&&a.turn<180);assert.ok(a.axis.find(v=>Math.abs(v)>1e-9)!==undefined);}
  // In plan the axis points up. Many programs read an arc from the other side as its mirror image.
  if(what==='plan')for(const a of d.arcs)assert.deepEqual(a.axis,[0,0,1]);
  // The model has no elbow there, so nothing is named. The message tells it, and the project in the file is the model.
  assert.deepEqual(d.texts,[]);assert.equal(out.metrics.corners,corners);assert.match(out.warning,new RegExp(`; ${corners} corners without an elbow of known size drawn as a bend; `));
  const back=readEngineeringDxfProject(out.text).project.model;assert.deepEqual(back.routes[0].nodes,model(run(points)).routes[0].nodes.map((n,i)=>({...n,id:back.routes[0].nodes[i].id})));
 }
 assert.match(exportDxf(model(run([P(0,0),P(2500,0),P(2500,2000)]))).warning,/; 1 corner without an elbow of known size drawn as a bend; /);
});
test('an elbow is an arc with its own radius, named by its kind and not by its internal id',()=>{
 const engine=run([P(0,0),P(2500,0),P(2500,2000)]),node=model(engine).routes[0].nodes[1].id;engine.execute({type:'AUTO_BEND',payload:{routeId:'R1',nodeId:node,resolved:{centerToEnd:203,odMm:219.1,wallThicknessMm:8.18,angle:90}}});
 for(const asShown of [true,false]){const out=exportDxf(model(engine),{asShown}),d=drawn(out.text);assert.equal(d.arcs.length,1);near(d.arcs[0].radius,203,'radius');assert.equal(d.lines.length,2);smooth(d,2);assert.deepEqual(d.texts,['ELBOW']);assert.equal(out.metrics.corners,undefined);assert.equal(d.arcs[0].layer,d.lines[0].layer);}
 // Placed without dimensions it is still an elbow of the model, and drawn as the views show it.
 const open=run([P(0,0),P(2500,0),P(2500,2000)]);open.execute({type:'AUTO_BEND',payload:{routeId:'R1',nodeId:model(open).routes[0].nodes[1].id,resolved:{}}});
 const d=drawn(exportDxf(model(open)).text);near(d.arcs[0].radius,R,'radius');smooth(d,2);assert.deepEqual(d.texts,['ELBOW']);
});
test('the radius of the run counts, also where its size is not known yet',()=>{
 for(const [own,named] of [[{bendRadiusMm:457},['ELBOW']],[{bendRadiusMm:457,odMm:undefined,wallThicknessMm:undefined},[]]]){const d=drawn(exportDxf(model(run([P(0,0),P(2500,0),P(2500,2000,900)],own))).text);near(d.arcs[0].radius,457,'radius');smooth(d,2);assert.deepEqual(d.texts,named);}
});
test('an elbow of a file with one longer side is straight up to its arc, and one that does not turn stays as it is',()=>{
 const part=(id,type,geometry)=>({id,type,geometry:{origin:geometry.ep1,bore:200,...geometry},attributes:{}}),with3=(ep1,cp,ep2)=>({routes:[],guides:[],components:[part('a','PIPE',{ep1:P(0,0),ep2:ep1}),part('e','ELBOW',{ep1,cp,ep2}),part('b','PIPE',{ep1:ep2,ep2:P(1000,2000)})]});
 for(const [x,y] of [[700,320],[680,300]]){const d=drawn(exportDxf(with3(P(x,0),P(1000,0),P(1000,y))).text);near(d.arcs[0].radius,300,'radius');assert.equal(d.lines.length,3);smooth(d,3);}
 const flat=drawn(exportDxf({routes:[],guides:[],components:[part('e','ELBOW',{ep1:P(0,0),cp:P(300,0),ep2:P(600,0)})]}).text);assert.equal(flat.arcs.length,0);assert.equal(flat.lines.length,2);
});
test('a corner that cannot bend has its two pipes and nothing else, and separate pipes that meet have a bend',()=>{
 const short=drawn(exportDxf(model(run([P(0,0),P(60,0),P(60,60)]))).text);assert.equal(short.arcs.length,0);assert.equal(short.lines.length,2);assert.deepEqual(short.texts,[]);
 const two=model(run([P(2500,0),P(2500,1800)],{},'B',run([P(0,0),P(2500,0)],{},'A'))),d=drawn(exportDxf(two).text);assert.equal(d.arcs.length,1);smooth(d,2);assert.equal(d.arcs[0].layer,d.lines[0].layer);
});
test('with solids the bends are solid too, and an exact export keeps the pipes and volumes of the model',()=>{
 const m=model(run([P(0,0),P(2500,0),P(2500,2000)])),two=model(run([P(2500,0),P(2500,1800)],{},'B',run([P(0,0),P(2500,0)],{},'A')));
 for(const x of [m,two]){const shown=exportDxf(x,{policy:solids});assert.equal(shown.metrics.meshes,3);assert.equal(shown.metrics.unresolved,0);assert.equal(drawn(shown.text).pieces.length,0);}
 const exact=exportDxf(two,{policy:solids,asShown:false});assert.equal(exact.metrics.meshes,2);assert.equal(exact.metrics.corners,undefined);
 // Pipes that a CAD user may move one by one are blocks of their own, so a bend would stay behind. They keep their ends.
 const pipe=(id,ep1,ep2)=>({id,type:'PIPE',geometry:{origin:ep1,ep1,ep2,bore:200},attributes:{}}),loose={routes:[],guides:[],components:[pipe('a',P(0,0),P(2500,0)),pipe('b',P(2500,0),P(2500,1800))]};
 assert.equal(exportDxf(loose).metrics.corners,1);const blocks=exportDxf(loose,{policy:{exportDxfOccurrenceBlocks:1}});assert.equal(blocks.metrics.corners,undefined);assert.equal(blocks.text.split('\nARC\n').length,1);
 const lines=drawn(exportDxf(m,{asShown:false}).text);assert.equal(lines.arcs.length,0);assert.deepEqual(lines.lines[0].ends[1][0],[2500,0,0],'the pipe runs on to its corner');
});
