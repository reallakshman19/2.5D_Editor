import test from 'node:test';import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';import {createHash} from 'node:crypto';import {join} from 'node:path';
import {parseProject} from '../core/engineering/project-format.js';import {routeModelToComponents} from '../editor/route-engine-utils.js';
import {captureSolidContactSnapshot} from '../js/renderer/engineering-solid-snapshot.js';import {buildMesh} from '../domains/piping/geometry-builder.js';
import {analyzeDraftContacts} from '../core/engineering/draft-solid-contacts.js';
import {createAuthoredNozzle} from '../core/engineering/authored-nozzle.js';
const dir=process.env.PR41_BENCHMARK;if(!dir)throw Error('Supply immutable PR41 benchmark directory');const raw=readFileSync(join(dir,'PR41-original.eng25d'));assert.equal(createHash('sha256').update(raw).digest('hex'),'f3519a0a8b439624ecfbbea7464d8c1d2a3b0d3d473bf4b60ccfa1228615d01a');const m=parseProject(raw.toString()).project.model,cs=routeModelToComponents(m.routes,m.components,m.guides),p=(x,y=0,z=0)=>({x,y,z});
const nozzle=createAuthoredNozzle({id:'N-WITNESS',equipment:'N-WITNESS',tag:'N1',root:p(250,0,500),face:p(450,0,500),odMm:73,wallThicknessMm:5.16,size:'65'});
const snap=await captureSolidContactSnapshot([...new Map(cs.map(c=>[c.type,c])).values(),nozzle],{name:'piping',buildMesh},null),byType=new Map(snap.entities.map(e=>[e.type,e]));
// Independent section integration on actual production triangles. Oriented
// segments give the signed section area (inner holes subtract). Between mesh
// vertex levels the area is quadratic; two-point Gauss integration is exact.
function faces(entity){const out=[];for(const {geometry,matrix:m} of entity.parts){const g=snap.geometries[geometry],p=g.positions,idx=g.indices??Array.from({length:p.length/3},(_,i)=>i);const at=i=>{const [x,y,z]=p.subarray(3*i,3*i+3);return [m[0]*x+m[4]*y+m[8]*z+m[12],m[1]*x+m[5]*y+m[9]*z+m[13],m[2]*x+m[6]*y+m[10]*z+m[14]];};for(let i=0;i<idx.length;i+=3)out.push([at(idx[i]),at(idx[i+1]),at(idx[i+2])]);}return out;}
const bounds=tri=>[...[0,1,2].map(k=>Math.min(...tri.flatMap(t=>t.map(p=>p[k])))),...[0,1,2].map(k=>Math.max(...tri.flatMap(t=>t.map(p=>p[k]))))];
function section(tri,axis,h,origin,extent){const j=(axis+1)%3,k=(axis+2)%3;let sum=0;for(const t of tri){let up,down;for(let i=0;i<3;i++){const a=t[i],b=t[(i+1)%3],d=a[axis]-h,e=b[axis]-h;if(d*e>=0)continue;const q=a.map((v,l)=>v+(b[l]-v)*d/(d-e));if(d<0)up=q;else down=q;}if(up&&down){for(const q of [up,down])assert.ok(q[j]>=extent[j]-1e-8&&q[j]<=extent[j+3]+1e-8&&q[k]>=extent[k]-1e-8&&q[k]<=extent[k+3]+1e-8,'Plate does not cover source section');sum+=(up[j]-origin[j])*(down[k]-origin[k])-(down[j]-origin[j])*(up[k]-origin[k]);}}return Math.abs(sum)/2;}
function volume(tri,axis,lo,hi,extent){const cuts=[lo,hi,...new Set(tri.flatMap(t=>t.map(p=>p[axis])).filter(x=>x>lo&&x<hi))].sort((a,b)=>a-b),origin=[0,1,2].map(i=>(extent[i]+extent[i+3])/2);let total=0;for(let i=1;i<cuts.length;i++){const l=cuts[i-1],r=cuts[i],h=(r-l)/2,c=(r+l)/2;if(h<1e-12)continue;total+=h*(section(tri,axis,c-h/Math.sqrt(3),origin,extent)+section(tri,axis,c+h/Math.sqrt(3),origin,extent));}return total;}
function plateAt(axis,center){const plate=byType.get('SUPPORT'),perm=axis===1?[0,1,2]:axis===2?[2,0,1]:[1,2,0],rot=p=>perm.map(i=>p[i]),old=bounds(faces(plate)),oldCenter=rot(old.slice(0,3).map((x,i)=>(x+old[i+3])/2));return {...plate,id:'plate',portNodeKeys:[],parts:plate.parts.map(part=>{const m=part.matrix,n=m.slice();for(let col=0;col<4;col++){const v=rot(m.slice(col*4,col*4+3));for(let i=0;i<3;i++)n[col*4+i]=v[i]+(col===3?center[i]-oldCenter[i]:0);}return {...part,matrix:n};})};}
const cases=[['PIPE',1],['GASKET',2],['VALVE',2],['REDUCER',1],['FLANGE',2],['NOZZLE',2]];
for(const [type,axis] of cases)test('Physical support plate / '+type+' ten overlap volumes vs independent section integration',async()=>{
 const source=byType.get(type);assert.ok(source?.volumeEligible);const tri=faces(source),b=bounds(tri),length=b[axis+3]-b[axis],center=b.slice(0,3).map((x,i)=>(x+b[i+3])/2);
 for(let n=0;n<10;n++){
  center[axis]=type==='FLANGE'?b[axis+3]-.007-.0015*n:type==='GASKET'?b[axis]+length*.5-.006+.012*n/9:b[axis]+length*(.2+.6*n/9);
  const plate=plateAt(axis,center),pb=bounds(faces(plate)),lo=Math.max(pb[axis],b[axis]),hi=Math.min(pb[axis+3],b[axis+3]);assert.ok(hi>lo);
  const expected=volume(tri,axis,lo,hi,pb);assert.ok(expected>0);const r=await analyzeDraftContacts({...snap,entities:[{...source,id:'fitting',portNodeKeys:[]},plate],connectionPairs:[],excluded:[]},['fitting'],2,{tolerance:1e-7,maxTriangleTests:2000000,maxVolumeWork:2000000,maxSignedVolumeWork:10000000,maxEstimateWork:2000000});const row=r.rows[0];
  console.log('B04_PENETRATION',JSON.stringify({type,n,expected,actual:row?.intersectionVolumeM3,assessment:row?.assessment,partial:r.partial,unchecked:r.volumeUnchecked}));
  assert.equal(r.rows.length,1);assert.equal(r.partial,false);assert.equal(r.volumeUnchecked,0);assert.equal(row.assessment,'MATERIAL_OVERLAP');assert.ok(Number.isFinite(row.intersectionVolumeM3));assert.ok(Math.abs(row.intersectionVolumeM3-expected)<=Math.max(1e-10,expected*1e-3));
 }
});
test('GF separated actual plate is not reported as material overlap; original source mesh retained',async()=>{
 const source=byType.get('PIPE'),before=JSON.stringify(source),b=bounds(faces(source)),center=b.slice(0,3).map((x,i)=>(x+b[i+3])/2);center[1]=b[4]+.1;const plate=plateAt(1,center),r=await analyzeDraftContacts({...snap,entities:[{...source,id:'fitting',portNodeKeys:[]},plate],connectionPairs:[],excluded:[]},['fitting'],2,{tolerance:1e-7});assert.equal(r.rows.length,0);assert.equal(JSON.stringify(source),before);
});
test('GF reversed changed-owner order retains the same exact intersection volume',async()=>{
 const source=byType.get('GASKET'),tri=faces(source),b=bounds(tri),center=b.slice(0,3).map((x,i)=>(x+b[i+3])/2),plate=plateAt(2,center),fixture={...snap,entities:[{...source,id:'fitting',portNodeKeys:[]},plate],connectionPairs:[],excluded:[]},opts={tolerance:1e-7,maxSignedVolumeWork:10000000};
 const a=await analyzeDraftContacts(fixture,['fitting'],2,opts),c=await analyzeDraftContacts(fixture,['plate'],2,opts);assert.equal(a.rows.length,1);assert.equal(c.rows.length,1);assert.equal(a.rows[0].assessment,'MATERIAL_OVERLAP');assert.equal(c.rows[0].assessment,'MATERIAL_OVERLAP');assert.ok(Math.abs(a.rows[0].intersectionVolumeM3-c.rows[0].intersectionVolumeM3)<1e-10);
});
