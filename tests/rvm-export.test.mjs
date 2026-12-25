// RVM and ATT: every finished solid of the model comes back in the same place, with the same size,
// a readable name, its group, its colour and its properties; overlays come back as marks of their own.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {routeModelToComponents} from '../editor/route-engine-utils.js';
import {captureSolidContactSnapshot} from '../js/renderer/engineering-solid-snapshot.js';
import {buildMesh} from '../domains/piping/geometry-builder.js';
import {createSteelMemberRoute} from '../core/engineering/steel-member.js';
import {componentOutsideDiameter} from '../core/engineering/physical-dimensions.js';
import {supportRestraints} from '../core/engineering/support-restraints.js';
import {DISCIPLINES,reviewInsulation,reviewParts,roundSource} from '../core/engineering/review-parts.js';
import {namedMaterial} from '../core/engineering/named-materials.js';
import {shownParts} from '../core/engineering/shown-corners.js';
import {OVERLAYS} from '../core/overlays/index.js';
import {writeReviewFiles} from '../formats/rvm/review-files.js';
import {colourOf,standardColour} from '../formats/rvm/standard-colours.js';
import {crc32,zipFiles} from '../formats/zip-store.js';
import {readAtt,readRvm} from './rvm-read-back.mjs';
const file=p=>new URL(p,import.meta.url),frame=JSON.parse(readFileSync(file('fixtures/steel/portal-frame.solidplan'))).model,piping=JSON.parse(gunzipSync(readFileSync(file('fixtures/pr41-benchmark/R22-final.solidplan.gz')))).model;
const P=(x,y,z)=>({x,y,z}),list=p=>[p.x,p.y,p.z],far=(a,b)=>Math.hypot(...a.map((v,k)=>v-b[k])),tray=(id,a,b)=>createSteelMemberRoute({id,section:'TRAY 300x50x1.5',start:a,end:b,grade:'Galvanised steel',insertionPoint:'BOTTOM-CENTRE'});
async function write(model,{each=false,shift=0,marks=false,date}={}){
 const components=[...routeModelToComponents(model.routes||[],model.guides||[]),...(model.components||[])],snap=await captureSolidContactSnapshot(components,{name:'piping',buildMesh},null,{engineeringModel:model,asShown:true});
 if(shift)for(const e of snap.entities)for(const p of e.parts)p.matrix[12]+=shift;
 const parts=reviewParts(shownParts(components),{namedMaterial}),by=new Map(parts.map(p=>[p.c.id,p])),rows=snap.entities.map(entity=>{const p=by.get(entity.id);return {entity,review:p?p.review:reviewInsulation(by.get(entity.ownerId)),source:p?roundSource(p.c):null};});
 const overlays=marks?OVERLAYS.map(o=>({id:o.id,parts:parts.filter(p=>o.appliesTo(p.c))})):[];
 const files=each?DISCIPLINES.filter(d=>rows.some(r=>r.review.discipline===d)).map(d=>({name:'Test '+d,parts:rows.filter(r=>r.review.discipline===d)})):[{name:'Test',parts:rows,overlays}];
 return {components,snap,rows,...await writeReviewFiles({name:'Test',geometries:snap.geometries,files,date})};
}
/** Box and volume straight from the solid on screen, in model millimetres. */
function truth(entity,geometries){
 const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];let volume=0;
 for(const {geometry,matrix:m} of entity.parts){
  const {positions:p,indices}=geometries[geometry],at=i=>{const [x,y,z]=[p[3*i],p[3*i+1],p[3*i+2]],q=[0,1,2].map(k=>(m[k]*x+m[k+4]*y+m[k+8]*z+m[k+12])*1000);return [q[0],-q[2],q[1]];},n=indices?.length??p.length/3,o=at(0);let part=0;
  for(let i=0;i<n;i+=3){const t=[0,1,2].map(k=>at(indices?indices[i+k]:i+k));for(const q of t)for(let k=0;k<3;k++){min[k]=Math.min(min[k],q[k]);max[k]=Math.max(max[k],q[k]);}
   const [a,b,c]=t.map(q=>q.map((x,k)=>x-o[k]));part+=(a[0]*(b[1]*c[2]-b[2]*c[1])+a[1]*(b[2]*c[0]-b[0]*c[2])+a[2]*(b[0]*c[1]-b[1]*c[0]))/6;}
  volume+=Math.abs(part);
 }
 return {min,max,volume};
}
const together=solids=>({min:[0,1,2].map(k=>Math.min(...solids.map(s=>s.min[k]))),max:[0,1,2].map(k=>Math.max(...solids.map(s=>s.max[k]))),volume:solids.reduce((n,s)=>n+s.volume,0)});
const readAll=result=>result.files.map(f=>({rvm:readRvm(f.rvm),att:readAtt(f.att)})).map(r=>{assert.deepEqual([...r.att.keys()],r.rvm.nodes.map(n=>n.path.join('/')),'the ATT file has the same tree');return {...r,leaves:r.rvm.nodes.filter(n=>n.solids.length).map(n=>({...n,attributes:r.att.get(n.path.join('/'))}))};});
function compare(result){
 const read=readAll(result),leaves=read.flatMap(r=>r.leaves).filter(l=>l.path[1]!=='Overlays'),round=new Set();let open=0;assert.equal(leaves.length,result.rows.length);assert.equal(new Set(leaves.map(l=>l.name)).size,leaves.length,'every name once');
 for(const {entity,review,source} of result.rows){
  const leaf=leaves.find(l=>l.attributes.SOURCE_UID===entity.id);assert.ok(leaf,review.name);const want=truth(entity,result.snap.geometries),got=together(leaf.solids),[first]=leaf.solids;
  assert.deepEqual(leaf.path.slice(1,-1),review.groups);assert.equal(leaf.colour,standardColour(review.color));for(let k=0;k<3;k++)assert.ok(leaf.origin[k]>=want.min[k]-1&&leaf.origin[k]<=want.max[k]+1,'the reference point is in the part');
  for(const s of leaf.solids){assert.ok(s.slack<=.01+1e-6*Math.max(...s.max.map(Math.abs)),`${review.name}: box off by ${s.slack}`);if(s.kind==='faces')assert.ok(s.flat<=.01&&s.lean>.84,`${review.name}: ${s.flat} mm off its plane, normal ${s.lean}`);}
  const g=source?.geometry;let off=.5;
  if(entity.primitives){assert.ok(leaf.solids.every(s=>s.kind!=='faces'),review.name);off+=Math.max(...want.max.map((v,k)=>v-want.min[k]))*.02;}
  else if(first.kind!=='faces'){
   // Round shapes run from end point to end point of the model and are solid to the outside diameter.
   round.add(first.kind);assert.equal(leaf.solids.length,1);assert.equal(first.kind,source.type==='PIPE'?'cylinder':/REDUCER/.test(source.type)?'cone':'torus',review.name);assert.ok(far(first.ends[0][0],list(g.ep1))<.05&&far(first.ends[1][0],list(g.ep2))<.05,review.name+' ends');
   const od=componentOutsideDiameter(source);if(od&&first.radius)assert.ok(Math.abs(first.radius-od/2)<.001,`${review.name}: ${first.radius} / ${od/2}`);
   if(first.kind==='torus'){const [[a,out],[b,on]]=first.ends,cp=list(g.cp);for(const [p,d] of [[a,out],[b,on]]){const l=far(p,cp);assert.ok(Math.abs(cp.reduce((s,v,k)=>s+(p[k]-v)/l*d[k],0)-1)<1e-6,review.name+' leaves its ends straight');}}
   // The screen shows a circle with corners, so its box is a little smaller.
   off+=(first.radius??Math.max(first.from,first.to))*.02+(first.bend??0)*.01;
  }else if(leaf.solids.every(s=>s.closed))assert.ok(Math.abs(got.volume-want.volume)<=want.volume*2e-3+1,`${review.name}: ${got.volume} / ${want.volume}`);else open++;
  for(let k=0;k<3;k++)for(const side of ['min','max'])assert.ok(Math.abs(got[side][k]-want[side][k])<off,`${review.name} ${side} ${k}: ${got[side][k]} / ${want[side][k]}`);
 }
 assert.equal(open,result.open);return {read,leaves,round};
}
test('steel and cable tray: place, size, shape, name, group, colour and properties',async()=>{
 const r=await write({...frame,routes:[...frame.routes,tray('steel:0fadc432-2f47-46ce-9c01-cf0e00ca4f39',P(0,1000,4700),P(6000,1000,4700)),tray('steel:0fadc432-2f47-46ce-9c01-cf0e00ca4f38',P(6000,1000,4700),P(6000,3000,5200))]},{date:new Date(2026,11,24,9,5,7)}),{read:[{rvm,att}],leaves}=compare(r);
 assert.deepEqual(r.left,[]);assert.equal(r.open,0);assert.equal(r.coarseMm,0);assert.ok(leaves.every(l=>l.solids[0].closed&&l.solids[0].volume>0));
 assert.deepEqual(rvm.model,['Test','/Test']);assert.deepEqual(rvm.head,['3D Solid Plan','Review model','Thu Dec 24 09:05:07 2026','3D Solid Plan','Unicode UTF-8']);assert.equal(att.header.Element,'/Test');assert.equal(att.header.Date,'24 Dec 2026');assert.equal(att.header.Time,'9:05 AM');
 const c1=leaves.find(l=>l.name.startsWith('C1 '));assert.deepEqual(c1.path,['Test','Steel','UC 203x203x46','C1 UC 203x203x46']);assert.equal(c1.attributes.STEEL_SECTION,'UC 203x203x46');assert.equal(c1.attributes.STEEL_MARK,'C1');assert.equal(c1.attributes.LENGTH_MM,4500);assert.equal(c1.attributes.WEIGHT_KG,Math.round(4500*46.1)/1000);
 // A column is its two ends and the sides between them, not hundreds of triangles.
 assert.ok(c1.solids[0].faces<60,String(c1.solids[0].faces));
 assert.deepEqual(rvm.nodes.filter(n=>n.path.length===2).map(n=>n.name),['Steel','Cable tray']);
 assert.deepEqual(leaves.filter(l=>l.path[1]==='Cable tray').map(l=>l.name),['TRAY 300x50x1.5 1','TRAY 300x50x1.5 2']);
});
test('a pipe line: straight pipes, bends and reducers are round shapes, the rest has its true faces',async()=>{
 const r=await write(piping),{read,leaves,round}=compare(r),kinds=new Set(r.rows.map(x=>x.entity.type));for(const k of ['PIPE','ELBOW','FLANGE','VALVE','TEE','REDUCER','SUPPORT'])assert.ok(kinds.has(k),k);
 assert.deepEqual([...round].sort(),['cone','cylinder','torus']);assert.equal(r.open,0);assert.ok(leaves.filter(l=>l.solids[0].kind==='cylinder').length>=8);assert.deepEqual(read[0].rvm.nodes.filter(n=>n.path.length===2).map(n=>n.name),['Piping','Supports']);
 // A name or a property never shows an ID of this app; only SOURCE_UID holds one, to find the part again.
 const uuid=/[0-9a-f]{8}-[0-9a-f]{4}-/i;for(const n of read[0].rvm.nodes)assert.doesNotMatch(n.name,uuid);for(const l of leaves)for(const [k,v] of Object.entries(l.attributes))if(k!=='SOURCE_UID')assert.doesNotMatch(String(v),uuid,k);
 for(const l of leaves)for(const k of Object.keys(l.attributes))assert.doesNotMatch(k,/^(END|NEW|ATTR_X)/);
});
test('bends of every angle and size, and a bend that no circle fits',async()=>{
 const bend=(id,degrees,od,radius)=>{const a=degrees*Math.PI/180,t=radius*Math.tan(a/2);return {id,type:'ELBOW',geometry:{ep1:P(-t,0,0),cp:P(0,0,0),ep2:P(t*Math.cos(a),t*Math.sin(a)*.6,t*Math.sin(a)*.8),odMm:od,bore:od},attributes:{NAME:id}};};
 const bends=[bend('B11',11.25,168.3,1000),bend('B45',45,114.3,152.4),bend('B90',90,219.1,304.8),bend('B90 small',90,21.3,38.1),bend('B135',135,508,762),bend('B90 large',90,1219.2,1828.8)],odd=bend('Odd',90,219.1,304.8);odd.geometry.ep1=P(-600,0,0);
 const r=await write({routes:[],components:[...bends,odd]}),{leaves,round}=compare(r);assert.deepEqual([...round],['torus']);assert.equal(leaves.filter(l=>l.solids[0].kind==='torus').length,bends.length);
 for(const [i,[angle,radius]] of [[11.25,1000],[45,152.4],[90,304.8],[90,38.1],[135,762],[90,1828.8]].entries()){const {angle:a,bend:R}=leaves.find(l=>l.attributes.SOURCE_UID===bends[i].id).solids[0];assert.ok(Math.abs(a*180/Math.PI-angle)<1e-3&&Math.abs(R-radius)<.01,`${a} ${R}`);}
 assert.equal(leaves.find(l=>l.attributes.SOURCE_UID==='Odd').solids[0].kind,'faces');
});
test('a corner without an elbow is a bend in the files too, and its pipes end where it starts',async()=>{
 const line={id:'L-9',spec:{pipeline:'L-9',size:'NPS8',odMm:219.1,wallThicknessMm:8.18},nodes:[[0,0,0],[2500,0,0],[2500,2000,0],[4000,3500,0],[4000,3500,1800],[4000,3400,1800]].map(([x,y,z],i)=>({id:'N'+i,...P(x,y,z)})),segments:[0,1,2,3,4].map(i=>({id:'S'+i,from:'N'+i,to:'N'+(i+1),kind:'PIPE'}))};
 const r=await write({routes:[line],components:[]}),{leaves,round}=compare(r),of=kind=>leaves.filter(l=>l.solids[0].kind===kind),pipes=of('cylinder'),bends=of('torus');
 assert.deepEqual([...round].sort(),['cylinder','torus']);assert.equal(pipes.length,5);assert.equal(bends.length,3,'the last pipe is too short to bend: that corner is no part');assert.equal(leaves.length,8);
 // At each end of a bend one pipe goes on, from the same point, in the same direction and with the same diameter.
 for(const [i,b] of bends.entries())for(const [p,d] of b.solids[0].ends){
  const on=pipes.flatMap(l=>l.solids[0].ends.map(([q,e])=>({q,e,l}))).filter(x=>far(p,x.q)<.05);assert.equal(on.length,1,`bend ${i+1} has one pipe at ${p}`);
  assert.ok(d.reduce((n,v,k)=>n+v*on[0].e[k],0)<-1+1e-6,`bend ${i+1} runs straight into its pipe`);assert.ok(Math.abs(on[0].l.solids[0].radius-b.solids[0].radius)<1e-3);
 }
 assert.deepEqual(bends.map(b=>[Math.round(b.solids[0].angle*180/Math.PI*1e3)/1e3,Math.round(b.solids[0].bend*100)/100]),[[90,304.8],[45,304.8],[90,304.8]]);
 // Whoever reads the properties sees that the bend is only shown, and finds the lengths of the model and of the shape.
 assert.deepEqual(pipes.map(l=>[l.attributes.LENGTH_MM,l.attributes.LENGTH_TO_CORNER_MM]),[[2195.2,2500],[1568.9,2000],[1690.3,2121.3],[1495.2,1800],[100,undefined]]);
 const [first]=bends;assert.deepEqual([first.attributes.LENGTH_MM,first.attributes.ANGLE,first.attributes.BEND_RADIUS_MM],[478.8,'90','304.8']);assert.equal(first.attributes.NOTE,'Shown as a bend of 304.8 mm radius. The model has no elbow here yet.');
 for(const l of leaves)for(const k of Object.keys(l.attributes))assert.doesNotMatch(k,/SEGMENT|^ENGINEERING/,l.name);
});
test('two pipes of separate runs that meet have a bend in the files as well',async()=>{
 const run=(id,line,...points)=>({id,spec:{pipeline:line,size:'NPS8',schedule:'40',odMm:219.1,wallThicknessMm:8.18},nodes:points.map(([x,y,z],i)=>({id:'N'+i,...P(x,y,z)})),segments:[{id:'S',from:'N0',to:'N1',kind:'PIPE'}]});
 const r=await write({routes:[run('R1','L-9',[0,0,0],[2500,0,0]),run('R2','L-9',[2500,2000,0],[2500,0,0]),run('R3','L-10',[0,5000,0],[2500,5000,0]),run('R4','L-10',[2500,5000,200],[2500,7000,200])],components:[]}),{leaves}=compare(r),bends=leaves.filter(l=>l.solids[0].kind==='torus');
 assert.equal(leaves.length,5,'pipes that miss each other stay as they are');assert.equal(bends.length,1);
 // It stands with its line, carries the size of its pipes, and says that the model has no elbow.
 const [b]=bends;assert.deepEqual(b.path,['Test','Piping','L-9','Elbow R1']);assert.deepEqual([b.attributes.SIZE,b.attributes.SCHEDULE,b.attributes.PIPELINE_REFERENCE,b.attributes.FROM_MM,b.attributes.TO_MM,b.attributes.NOTE],['NPS8','40','L-9','2195.2 0 0','2500 304.8 0','Shown as a bend of 304.8 mm radius. The model has no elbow here yet.']);
 assert.deepEqual(leaves.filter(l=>l!==b).map(l=>[l.attributes.LENGTH_MM,l.attributes.LENGTH_TO_CORNER_MM]),[[2195.2,2500],[1695.2,2000],[2500,undefined],[2000,undefined]]);
});
test('a flange, valve or reducer without complete dimensions has the body of the 3D view, from end to end',async()=>{
 const part=(id,type,from,to,rest)=>({id,type,geometry:{origin:P((from+to)/2,0,0),ep1:P(from,0,0),ep2:P(to,0,0),bore:200,...rest},attributes:{NAME:id}}),parts=[part('R1','REDUCER',0,152,{reducerSmallOdMm:168.3}),part('F1','FLANGE',1000,1100,{odMm:219.1}),part('V1','VALVE',2000,2292,{odMm:219.1})];
 const r=await write({routes:[],components:parts}),{leaves}=compare(r),of=id=>leaves.find(l=>l.attributes.SOURCE_UID===id).solids;assert.equal(r.open,0);
 for(const {id,geometry:{ep1,ep2}} of parts){const {min,max}=together(of(id));assert.ok(min[0]<=ep1.x+.01&&max[0]>=ep2.x-.01,`${id}: ${min[0]} to ${max[0]}`);}
 const [cone,...rest]=of('R1');assert.equal(rest.length,0);assert.deepEqual([cone.kind,cone.from,cone.to,cone.length].map(v=>typeof v==='number'?Math.round(v*100)/100:v),['cone',100,84.15,152]);assert.ok(far(cone.ends[0][0],[0,0,0])<.01&&far(cone.ends[1][0],[152,0,0])<.01);
 // A shape that this file format or this writer cannot hold leaves the part as faces.
 const {snap,rows}=await write({routes:[],components:parts}),odd=rows.map(x=>({...x,entity:{...x.entity,primitives:[...x.entity.primitives,{kind:'something new'}]}})),out=await writeReviewFiles({name:'T',geometries:snap.geometries,files:[{name:'T',parts:odd}]});
 const solids=readRvm(out.files[0].rvm).nodes.flatMap(n=>n.solids);assert.equal(out.files[0].parts,3);assert.ok(solids.length>3&&solids.every(s=>s.kind==='faces'&&s.closed));
});
test('insulation, equipment and walls have their own groups; a window is a hole; a mirrored part is not inside out',async()=>{
 const pipe={id:'L-7',spec:{pipeline:'L-7',size:150,odMm:168.3,wallThicknessMm:7.11,insulationThickness:50},nodes:[{id:'A',...P(0,3000,0)},{id:'B',...P(2000,3000,900)}],segments:[{id:'S',from:'A',to:'B',kind:'PIPE'}]};
 const vessel={id:'V-1',type:'EQUIPMENT-SHELL',fixed:true,geometry:{ep1:P(5000,0,0),ep2:P(5000,0,3000),odMm:1000,wallThicknessMm:20},attributes:{TAG:'V-1'}},wall={id:'shape:w',type:'SHAPE',geometry:{kind:'WALL',origin:P(0,0,0),xAxis:P(1,0,0),zAxis:P(0,0,1),lengthMm:3000,heightMm:2700,thicknessMm:150,openings:[{id:'W1',kind:'WINDOW',alongMm:900,sillMm:900,widthMm:1200,heightMm:1000}],ends:{start:[75,-75],end:[75,-75]}},attributes:{NAME:'South wall',GROUP:'Unit 1/Walls',MATERIAL:'Plaster'}};
 const model={routes:[pipe],components:[vessel,wall],guides:[]},r=await write(model),{leaves}=compare(r),path=n=>leaves.find(l=>l.name===n)?.path.slice(1,-1);assert.deepEqual(r.left,[]);
 const cover=leaves.find(l=>l.name.startsWith('Insulation of '));assert.deepEqual(cover.path.slice(1,-1),['Piping','Insulation']);assert.equal(cover.attributes.INSULATION_THICKNESS,50);assert.ok(cover.solids[0].closed);
 assert.deepEqual(path('South wall'),['Civil and other','Unit 1','Walls']);assert.deepEqual(leaves.find(l=>/V-1/.test(l.name)).path.slice(1,-1),['Equipment']);assert.ok(leaves.some(l=>l.path[2]==='L-7'));
 const [south]=leaves.find(l=>l.name==='South wall').solids;assert.equal(south.holes,2,'the window is open on both sides');assert.equal(south.faces,10);assert.ok(Math.abs(south.volume-(3000*2700-1200*1000)*150)<2000,String(south.volume));
 // Mirrored in the scene: the faces are turned back, so the volume stays positive.
 const {snap,rows}=await write(frame),[row]=rows,m=row.entity.parts[0].matrix.slice();for(const k of [0,4,8,12])m[k]*=-1;
 const out=await writeReviewFiles({name:'T',geometries:snap.geometries,files:[{name:'T',parts:[{...row,entity:{...row.entity,parts:[{geometry:row.entity.parts[0].geometry,matrix:m}]}}]}]}),[solid]=readRvm(out.files[0].rvm).nodes.find(n=>n.solids.length).solids;assert.ok(solid.closed&&solid.volume>0);
});
test('one file for each discipline holds the same parts as one file for all',async()=>{
 const model={...frame,routes:[...frame.routes,...piping.routes,tray('steel:t',P(0,0,5000),P(3000,0,5000))]};
 const all=await write(model),each=await write(model,{each:true});compare(each);assert.deepEqual(each.files.map(f=>f.name),['Test Piping','Test Steel','Test Cable tray','Test Supports']);
 assert.equal(each.files.reduce((n,f)=>n+f.parts,0),all.files[0].parts);
});
test('far from the origin the rounding is reported, and a part without a shape is named',async()=>{
 const r=await write(frame,{shift:200000.123});assert.ok(r.coarseMm>.5&&r.coarseMm<8,String(r.coarseMm));assert.deepEqual(r.left,[]);
 const {snap,rows}=await write(frame),bad=[{...rows[0],entity:{...rows[0].entity,parts:[{geometry:snap.geometries.length,matrix:rows[0].entity.parts[0].matrix}]}},...rows.slice(1)],flat={positions:new Float64Array(9),indices:null,bounds:[0,0,0,0,0,0]},out=await writeReviewFiles({name:'T',geometries:[...snap.geometries,flat],files:[{name:'T',parts:bad}]});
 assert.equal(out.files[0].parts,rows.length-1);assert.equal(out.left.length,1);assert.match(out.left[0],/^C1 .*no surface/);
});
test('colours: disciplines show exactly as in the review program, named materials as close as it can',()=>{
 for(const [number,hex] of [[4,'#cccc00'],[13,'#a8a8a8'],[241,'#afe0e5'],[250,'#db9370']]){assert.equal(standardColour(hex),number);assert.equal(colourOf(number),hex);}
 for(const {review} of reviewParts([...routeModelToComponents([...frame.routes,...piping.routes,tray('steel:t',P(0,0,0),P(1,0,0))]),{id:'V',type:'EQUIPMENT-SHELL',geometry:{},attributes:{}},{id:'W',type:'SHAPE',geometry:{},attributes:{}}],{namedMaterial}))assert.equal(colourOf(standardColour(review.color)),review.color,review.discipline);
 assert.equal(standardColour('#ff0202'),215);assert.equal(standardColour('none'),13);
});

// A line with one support of every kind; the last one holds in two ways and has no name of its own.
const support=(id,kind,fraction,rows=supportRestraints(kind))=>({id,type:'SUPPORT',anchor:{segmentId:'S',fraction},payload:{id,component:'SUPPORT',supportType:kind,supportName:id},restraints:rows});
const supported=insulationThickness=>({routes:[{id:'L-7',spec:{pipeline:'L-7',size:150,odMm:168.3,wallThicknessMm:7.11,insulationThickness},nodes:[{id:'A',...P(0,0,3000)},{id:'B',...P(6000,0,3000)}],segments:[{id:'S',from:'A',to:'B',kind:'PIPE'}],
 engineering:[support('S-01','REST',.1),support('S-02','GUIDE',.3),support('S-03','LINESTOP',.5),support('S-04','ANCHOR',.7),support('S-05','SPRING',.9,[{...supportRestraints('SPRING')[0],springRateNPerMm:50,load:1200}]),support('S-06','REST+GUIDE',.8)]}]});
test('support symbols are an overlay: marks for rest, guide, line stop, anchor and spring in a group of their own',async()=>{
 const plain=await write(supported(0)),r=await write(supported(0),{marks:true}),{read:[{rvm,leaves:all}]}=compare(r),marks=all.filter(l=>l.path[1]==='Overlays');
 assert.equal(plain.files[0].marks,0);assert.equal(r.files[0].marks,7);assert.equal(r.files[0].parts,plain.files[0].parts,'a mark is not a part');assert.deepEqual([...r.marked].sort(),['S-01','S-02','S-03','S-04','S-05','S-06']);
 assert.deepEqual(rvm.nodes.filter(n=>n.path[1]==='Overlays'&&n.path.length<5).map(n=>n.path.slice(1).join('/')),['Overlays','Overlays/Support symbols',...['Rest','Guide','Line stop','Anchor','Spring'].map(k=>'Overlays/Support symbols/'+k)]);
 const find=name=>marks.find(l=>l.name==='Support '+name),kinds=l=>l.solids.map(s=>s.kind).join(' '),rest=find('S-01 rest'),spring=find('S-05 spring');
 assert.deepEqual(marks.map(l=>[l.name,colourOf(l.colour)]),[['S-01 rest','#edc933'],['S-06 rest','#edc933'],['S-02 guide','#00bfcc'],['S-06 guide','#00bfcc'],['S-03 line stop','#ffa500'],['S-04 anchor','#ffa500'],['S-05 spring','#ed82ed']].map(([n,c])=>['Support '+n,c]));
 assert.deepEqual(rest.attributes,{Name:'Support S-01 rest',Type:'MARK',RESTRAINT:'Rest',DIRECTION:'Z',ACTION:'One way',...rest.attributes});assert.equal(rest.attributes.SOURCE_UID,'S-01');assert.equal(rest.attributes.PART,'Support S-01');
 assert.equal(spring.attributes.LOAD_N,1200);assert.equal(spring.attributes.SPRING_RATE_N_PER_MM,50);assert.equal(find('S-03 line stop').attributes.DIRECTION,'Along the pipe');
 // Arrows end where the pipe begins: below it, beside it, and round it.
 assert.equal(kinds(rest),'cylinder cone');assert.ok(Math.abs(together(rest.solids).max[2]-(3000-84.15))<.01);const guide=find('S-02 guide').solids.filter(s=>s.kind==='cone').map(s=>s.ends[1][0][1]).sort((a,b)=>a-b);assert.ok(Math.abs(guide[0]+84.15)<.01&&Math.abs(guide[1]-84.15)<.01,String(guide));assert.equal(find('S-04 anchor').solids.length,12);
 // The spring is one smooth wire: each half ring ends where the next begins, in the same direction.
 const wire=spring.solids.filter(s=>s.kind==='torus');assert.ok(wire.length>=8);for(let i=1;i<wire.length;i++){const [p,d]=wire[i-1].ends[1],[q,e]=wire[i].ends[0];assert.ok(far(p,q)<.01&&d.reduce((s,v,k)=>s-v*e[k],0)>.97,'half ring '+i);}
 for(const l of marks)for(const s of l.solids)assert.ok(s.slack<.01);
});
test('marks stand outside the insulation, and only when the overlay is wanted',async()=>{
 const r=await write(supported(50),{marks:true}),{read:[{leaves}]}=compare(r),r0=168.3/2+50,axis=p=>Math.hypot(p[1],p[2]-3000);assert.ok(leaves.some(l=>l.name.startsWith('Insulation of ')));
 for(const l of leaves.filter(l=>l.path[1]==='Overlays'))for(const s of l.solids.filter(s=>s.kind==='cone'))assert.ok(axis(s.ends[1][0])>r0-.01,`${l.name}: ${axis(s.ends[1][0])} / ${r0}`);
 assert.ok(!readAll(await write(supported(50)))[0].leaves.some(l=>l.path[1]==='Overlays'));
});
test('another overlay needs one entry and no other change',async()=>{
 const pins={id:'test-pins',title:'Pins',on:false,appliesTo:c=>c.type==='PIPE',load:async()=>c=>[{kind:'Pin',color:'#cc0000',attributes:{NOTE:'Check'},primitives:[{kind:'sphere',centerMm:list(c.geometry.ep1),radiusMm:40},{kind:'warning_badge',centerMm:list(c.geometry.ep2),sizeMm:100},{kind:'torus_ring',centerMm:list(c.geometry.ep2),majorRadiusMm:200,tubeRadiusMm:10,normalDir:[1,0,0]},{kind:'something new'}]}]};OVERLAYS.push(pins);
 try{
  const r=await write(supported(0),{marks:true}),{read:[{leaves}]}=compare(r),pin=leaves.find(l=>l.path[2]==='Pins');assert.deepEqual(pin.path.slice(1,4),['Overlays','Pins','Pin']);assert.equal(pin.attributes.NOTE,'Check');assert.equal(colourOf(pin.colour),'#cc0000');
  assert.deepEqual(pin.solids.map(s=>s.kind),['sphere','pyramid','torus','torus']);assert.deepEqual(pin.solids[0].min.map(Math.round),[-40,-40,2960]);assert.ok(leaves.some(l=>l.name==='Support S-05 spring'));
 }finally{OVERLAYS.pop();}
});
test('the ZIP file of several files',async()=>{
 assert.equal(crc32(new TextEncoder().encode('123456789')),0xcbf43926);
 const bytes=Buffer.from(await zipFiles([{name:'Größe.rvm',data:new Uint8Array([1,2,3]).buffer},{name:'b.att',data:'hello'}],new Date(2026,11,24,12,30)).arrayBuffer()),end=bytes.length-22;
 assert.equal(bytes.readUInt32LE(end),0x06054b50);assert.equal(bytes.readUInt16LE(end+10),2);let at=bytes.readUInt32LE(end+16);const got=[];
 for(let i=0;i<2;i++){const size=bytes.readUInt32LE(at+20),name=bytes.readUInt16LE(at+28),local=bytes.readUInt32LE(at+42);assert.equal(bytes.readUInt32LE(at),0x02014b50);assert.equal(bytes.readUInt32LE(local),0x04034b50);const from=local+30+bytes.readUInt16LE(local+26),data=bytes.subarray(from,from+size);assert.equal(crc32(data),bytes.readUInt32LE(at+16));got.push([bytes.subarray(at+46,at+46+name).toString(),[...data]]);at+=46+name;}
 assert.deepEqual(got,[['Größe.rvm',[1,2,3]],['b.att',[...Buffer.from('hello')]]]);
});
