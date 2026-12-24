// RVM and ATT: every finished solid of the model comes back in the same place, with the same size,
// a readable name, its group and its properties.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,readdirSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {routeModelToComponents} from '../editor/route-engine-utils.js';
import {captureSolidContactSnapshot} from '../js/renderer/engineering-solid-snapshot.js';
import {canBatchPipe} from '../js/renderer/engineering-pipe-batches.js';
import {buildMesh} from '../domains/piping/geometry-builder.js';
import {createSteelMemberRoute} from '../core/engineering/steel-member.js';
import {DISCIPLINES,reviewInsulation,reviewParts} from '../core/engineering/review-parts.js';
import {namedMaterial} from '../core/engineering/named-materials.js';
import {writeReviewFiles} from '../formats/rvm/review-files.js';
import {crc32,zipFiles} from '../formats/zip-store.js';
import {readAtt,readRvm} from './rvm-read-back.mjs';
const file=p=>new URL(p,import.meta.url),frame=JSON.parse(readFileSync(file('fixtures/steel/portal-frame.eng25d'))).model,piping=JSON.parse(gunzipSync(readFileSync(file('fixtures/pr41-benchmark/R22-final.eng25d.gz')))).model;
const P=(x,y,z)=>({x,y,z}),tray=(id,a,b)=>createSteelMemberRoute({id,section:'TRAY 300x50x1.5',start:a,end:b,grade:'Galvanised steel',insertionPoint:'BOTTOM-CENTRE'});
async function write(model,{each=false,shift=0,extra=[]}={}){
 const components=[...routeModelToComponents(model.routes||[],model.guides||[]),...(model.components||[]),...extra],snap=await captureSolidContactSnapshot(components,{name:'piping',buildMesh},null,{engineeringModel:model});
 if(shift)for(const e of snap.entities)for(const p of e.parts)p.matrix[12]+=shift;
 const parts=reviewParts(components,{namedMaterial}),by=new Map(parts.map(p=>[p.c.id,p])),rows=snap.entities.map(entity=>{const p=by.get(entity.id);return {entity,review:p?p.review:reviewInsulation(by.get(entity.ownerId)),cylinder:Boolean(p&&canBatchPipe(p.c))};});
 const files=each?DISCIPLINES.filter(d=>rows.some(r=>r.review.discipline===d)).map(d=>({name:'Test '+d,parts:rows.filter(r=>r.review.discipline===d)})):[{name:'Test',parts:rows}];
 return {components,snap,rows,...writeReviewFiles({name:'Test',geometries:snap.geometries,files})};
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
function compare(result,fileOf=()=>0){
 const read=result.files.map(f=>({rvm:readRvm(f.rvm),att:readAtt(f.att)})),leaves=read.flatMap(r=>r.rvm.nodes.filter(n=>n.solids.length).map(n=>({...n,rvm:r.rvm,attributes:r.att.get(n.path.join('/'))})));
 assert.equal(leaves.length,result.rows.length);assert.equal(new Set(leaves.map(l=>l.name)).size,leaves.length,'every name once');
 for(const {entity,review,cylinder} of result.rows){
  const leaf=leaves.find(l=>l.attributes.SOURCE_UID===entity.id);assert.ok(leaf,review.name);assert.equal(leaf.solids.length,1);const [solid]=leaf.solids,want=truth(entity,result.snap.geometries);
  assert.deepEqual(leaf.path.slice(1,-1),review.groups);assert.equal(leaf.rvm.colours.get(leaf.material),review.color);for(let k=0;k<3;k++)assert.ok(leaf.origin[k]>=want.min[k]-1&&leaf.origin[k]<=want.max[k]+1,'the reference point is in the part');
  for(let k=0;k<3;k++)for(const side of ['min','max'])assert.ok(Math.abs(solid[side][k]-want[side][k])<(cylinder?solid.radius*.02+.5:.5),`${review.name} ${side} ${k}: ${solid[side][k]} / ${want[side][k]}`);
  if(cylinder)assert.equal(solid.kind,'cylinder');else assert.ok(Math.abs(solid.volume-want.volume)<=want.volume*2e-3+1,`${review.name}: ${solid.volume} / ${want.volume}`);
 }
 return {read,leaves};
}
test('the writer in vendor/3dm is an unchanged copy of the recorded commit',()=>{
 const root=file('../vendor/3dm/'),{files,commit}=JSON.parse(readFileSync(new URL('SOURCE.json',root)));assert.match(commit,/^[0-9a-f]{40}$/);
 const found=readdirSync(root,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()&&e.name!=='SOURCE.json').length;assert.equal(found,Object.keys(files).length);
 for(const [name,sha] of Object.entries(files))assert.equal(createHash('sha256').update(readFileSync(new URL(name,root),'utf8').replaceAll('\r\n','\n')).digest('hex'),sha,name);
});
test('steel and cable tray: place, size, shape, name, group, colour and properties',async()=>{
 const r=await write({...frame,routes:[...frame.routes,tray('steel:0fadc432-2f47-46ce-9c01-cf0e00ca4f39',P(0,1000,4700),P(6000,1000,4700)),tray('steel:0fadc432-2f47-46ce-9c01-cf0e00ca4f38',P(6000,1000,4700),P(6000,3000,5200))]}),{read,leaves}=compare(r);
 assert.deepEqual(r.left,[]);assert.equal(r.open,0);assert.equal(r.coarseMm,0);assert.deepEqual(read[0].rvm.model,['Test','Test']);assert.equal(read[0].rvm.head[0],'2.5D Editor');
 assert.ok(leaves.every(l=>l.solids[0].closed&&l.solids[0].volume>0));
 const c1=leaves.find(l=>l.name.startsWith('C1 '));assert.deepEqual(c1.path,['Test','Steel','UC 203x203x46','C1 UC 203x203x46']);assert.equal(c1.attributes.STEEL_SECTION,'UC 203x203x46');assert.equal(c1.attributes.STEEL_MARK,'C1');assert.equal(c1.attributes.LENGTH_MM,'4500');assert.equal(c1.attributes.WEIGHT_KG,String(Math.round(4500*46.1)/1000));
 assert.deepEqual(read[0].rvm.nodes.filter(n=>n.path.length===2).map(n=>n.name),['Steel','Cable tray']);
 assert.deepEqual(leaves.filter(l=>l.path[1]==='Cable tray').map(l=>l.name),['TRAY 300x50x1.5 1','TRAY 300x50x1.5 2']);
});
test('a pipe line with fittings, flanges, valve and supports',async()=>{
 const r=await write(piping),{read,leaves}=compare(r),kinds=new Set(r.rows.map(x=>x.entity.type));for(const k of ['PIPE','ELBOW','FLANGE','VALVE','TEE','REDUCER','SUPPORT'])assert.ok(kinds.has(k),k);
 assert.ok(leaves.filter(l=>l.solids[0].kind==='cylinder').length>=8);assert.deepEqual(read[0].rvm.nodes.filter(n=>n.path.length===2).map(n=>n.name),['Piping','Supports']);
 // A name or a property never shows an ID of this app; only SOURCE_UID holds one, to find the part again.
 const uuid=/[0-9a-f]{8}-[0-9a-f]{4}-/i;for(const n of read[0].rvm.nodes)assert.doesNotMatch(n.name,uuid);for(const l of leaves)for(const [k,v] of Object.entries(l.attributes))if(k!=='SOURCE_UID')assert.doesNotMatch(v,uuid,k);
 for(const l of leaves)for(const k of Object.keys(l.attributes))assert.doesNotMatch(k,/^(END|NEW|ATTR_X)/);
});
test('insulation, equipment and walls have their own groups; a mirrored part is not inside out',async()=>{
 const pipe={id:'L-7',spec:{pipeline:'L-7',size:150,odMm:168.3,wallThicknessMm:7.11,insulationThickness:50},nodes:[{id:'A',...P(0,3000,0)},{id:'B',...P(2000,3000,900)}],segments:[{id:'S',from:'A',to:'B',kind:'PIPE'}]};
 const vessel={id:'V-1',type:'EQUIPMENT-SHELL',fixed:true,geometry:{ep1:P(5000,0,0),ep2:P(5000,0,3000),odMm:1000,wallThicknessMm:20},attributes:{TAG:'V-1'}},wall={id:'shape:w',type:'SHAPE',geometry:{kind:'WALL',origin:P(0,0,0),xAxis:P(1,0,0),zAxis:P(0,0,1),lengthMm:3000,heightMm:2700,thicknessMm:150,openings:[],ends:{start:[75,-75],end:[75,-75]}},attributes:{NAME:'South wall',GROUP:'Unit 1/Walls',MATERIAL:'Plaster'}};
 const model={routes:[pipe],components:[vessel,wall],guides:[]},r=await write(model),{leaves}=compare(r),path=n=>leaves.find(l=>l.name===n)?.path.slice(1,-1);assert.deepEqual(r.left,[]);
 const cover=leaves.find(l=>l.name.startsWith('Insulation of '));assert.deepEqual(cover.path.slice(1,-1),['Piping','Insulation']);assert.equal(cover.attributes.INSULATION_THICKNESS,'50');assert.ok(cover.solids[0].closed);
 assert.deepEqual(path('South wall'),['Civil and other','Unit 1','Walls']);assert.deepEqual(leaves.find(l=>/V-1/.test(l.name)).path.slice(1,-1),['Equipment']);assert.ok(leaves.some(l=>l.path[2]==='L-7'));
 // Mirrored in the scene: the faces are turned back, so the volume stays positive.
 const {snap,rows}=await write(frame),[row]=rows,m=row.entity.parts[0].matrix.slice();for(const k of [0,4,8,12])m[k]*=-1;
 const out=writeReviewFiles({name:'T',geometries:snap.geometries,files:[{name:'T',parts:[{...row,entity:{...row.entity,parts:[{geometry:row.entity.parts[0].geometry,matrix:m}]}}]}]}),[solid]=readRvm(out.files[0].rvm).nodes.find(n=>n.solids.length).solids;assert.ok(solid.closed&&solid.volume>0);
});
test('one file for each discipline holds the same parts as one file for all',async()=>{
 const model={...frame,routes:[...frame.routes,...piping.routes,tray('steel:t',P(0,0,5000),P(3000,0,5000))]};
 const all=await write(model),each=await write(model,{each:true});compare(each);assert.deepEqual(each.files.map(f=>f.name),['Test Piping','Test Steel','Test Cable tray','Test Supports']);
 assert.equal(each.files.reduce((n,f)=>n+f.parts,0),all.files[0].parts);
});
test('far from the origin the rounding is reported, and a part without a shape is named',async()=>{
 const r=await write(frame,{shift:200000.123});assert.ok(r.coarseMm>.5&&r.coarseMm<8,String(r.coarseMm));assert.deepEqual(r.left,[]);
 const {snap,rows}=await write(frame),bad=[{...rows[0],entity:{...rows[0].entity,parts:[{geometry:snap.geometries.length,matrix:rows[0].entity.parts[0].matrix}]}},...rows.slice(1)],flat={positions:new Float64Array(9),indices:null,bounds:[0,0,0,0,0,0]},out=writeReviewFiles({name:'T',geometries:[...snap.geometries,flat],files:[{name:'T',parts:bad}]});
 assert.equal(out.files[0].parts,rows.length-1);assert.equal(out.left.length,1);assert.match(out.left[0],/^C1 .*no surface/);
});
test('the ZIP file of several files',async()=>{
 assert.equal(crc32(new TextEncoder().encode('123456789')),0xcbf43926);
 const bytes=Buffer.from(await zipFiles([{name:'Größe.rvm',data:new Uint8Array([1,2,3]).buffer},{name:'b.att',data:'hello'}],new Date(2026,11,24,12,30)).arrayBuffer()),end=bytes.length-22;
 assert.equal(bytes.readUInt32LE(end),0x06054b50);assert.equal(bytes.readUInt16LE(end+10),2);let at=bytes.readUInt32LE(end+16);const got=[];
 for(let i=0;i<2;i++){const size=bytes.readUInt32LE(at+20),name=bytes.readUInt16LE(at+28),local=bytes.readUInt32LE(at+42);assert.equal(bytes.readUInt32LE(at),0x02014b50);assert.equal(bytes.readUInt32LE(local),0x04034b50);const from=local+30+bytes.readUInt16LE(local+26),data=bytes.subarray(from,from+size);assert.equal(crc32(data),bytes.readUInt32LE(at+16));got.push([bytes.subarray(at+46,at+46+name).toString(),[...data]]);at+=46+name;}
 assert.deepEqual(got,[['Größe.rvm',[1,2,3]],['b.att',[...Buffer.from('hello')]]]);
});
