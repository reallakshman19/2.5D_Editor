// RVM and ATT files from the finished solids of the model. The bytes come from the writer of the 3DM
// project (vendor/3dm); this module only turns the solids into its geometry records. Runs in a worker.
import {makeBody,envelope,meshTopology,FRAME,IDENTITY_BASIS} from '../../vendor/3dm/vendor/geometry-contract/geometry-contract.mjs';
import {compileGeometryRvm} from '../../vendor/3dm/src/geometry-rvm-compiler.js';
const PLACEMENT_MM=.5,PROGRAM='2.5D Editor';
// The scene is in metres with Y up; the files are in millimetres with Z up.
const model=(m,x,y,z)=>{const a=m[0]*x+m[4]*y+m[8]*z+m[12],b=m[1]*x+m[5]*y+m[9]*z+m[13],c=m[2]*x+m[6]*y+m[10]*z+m[14];return [a*1000,-c*1000,b*1000];};
const unit=v=>{const l=Math.hypot(...v);return v.map(x=>x/l);},cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const corners=(b,m)=>[0,1,2,3,4,5,6,7].map(i=>model(m,b[i&1?3:0],b[i&2?4:1],b[i&4?5:2]));

/** A straight pipe is one cylinder, as in the review files of plant systems. */
function cylinder(entity){
 const m=entity.parts[0].matrix,start=model(m,0,-.5,0),end=model(m,0,.5,0),d=end.map((v,i)=>v-start[i]),length=Math.hypot(...d),z=d.map(v=>v/length);
 const x=unit(cross(Math.abs(z[1])<.9?[0,1,0]:[1,0,0],z)),y=cross(z,x);
 return {transform:{originMm:start.map((v,i)=>v+d[i]/2),basis:{x,y,z}},asset:{kind:'cylinder',frame:FRAME,parameters:{radius:Math.hypot(m[0],m[1],m[2])*1000,length}}};
}
/** Every other part is one closed mesh, or several that stay apart, around its own middle. */
function mesh(entity,geometries){
 const lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity];
 for(const p of entity.parts)for(const q of corners(geometries[p.geometry].bounds,p.matrix))for(let k=0;k<3;k++){lo[k]=Math.min(lo[k],q[k]);hi[k]=Math.max(hi[k],q[k]);}
 const origin=lo.map((v,k)=>Math.round((v+hi[k])/2)),positionsMm=[],indices=[];
 for(const part of entity.parts){
  const {positions,indices:list}=geometries[part.geometry],seen=new Map(),at=new Int32Array(positions.length/3).fill(-1),own=[];
  const vertex=i=>{
   if(at[i]>=0)return at[i];
   // To a thousandth of a millimetre, so that faces that share an edge share its points.
   const q=model(part.matrix,positions[3*i],positions[3*i+1],positions[3*i+2]).map((v,k)=>Math.round((v-origin[k])*1000)/1000+0),key=q.join();
   let n=seen.get(key);if(n===undefined){n=positionsMm.length/3;seen.set(key,n);positionsMm.push(...q);}return at[i]=n;
  };
  const point=n=>[0,1,2].map(k=>Math.fround(positionsMm[3*n+k])),n=list?list.length:positions.length/3;
  for(let i=0;i<n;i+=3){
   const [a,b,c]=[0,1,2].map(k=>vertex(list?list[i+k]:i+k));if(a===b||b===c||a===c)continue;
   const p=point(a),area=cross(point(b).map((v,k)=>v-p[k]),point(c).map((v,k)=>v-p[k]));if(Math.hypot(...area)>1e-6)own.push(a,b,c);
  }
  // Seen from outside, faces turn left. A mirrored part would be inside out.
  if(own.length&&meshTopology({indices:own}).topology==='closed'){
   const o=point(own[0]);let volume=0;for(let i=0;i<own.length;i+=3){const [a,b,c]=[0,1,2].map(k=>point(own[i+k]).map((v,j)=>v-o[j])),x=cross(b,c);volume+=a[0]*x[0]+a[1]*x[1]+a[2]*x[2];}
   if(volume<0)for(let i=0;i<own.length;i+=3)[own[i+1],own[i+2]]=[own[i+2],own[i+1]];
  }
  for(const i of own)indices.push(i);
 }
 if(!indices.length)throw Error('no surface');
 return {transform:{originMm:origin,basis:IDENTITY_BASIS},asset:{kind:'mesh',frame:FRAME,parameters:{positionsMm,indices,topology:meshTopology({indices}).topology}}};
}
/**
 * @param {Object} input {name, geometries, files:[{name, parts:[{entity, review, cylinder}]}]}
 * @returns {{files:Object[], left:string[], open:number, coarseMm:number}} `left` names parts without a shape, `open` counts
 *  parts whose surface is not closed, `coarseMm` is the largest rounding of a position when it is worth a warning.
 */
export function writeReviewFiles({name,geometries,files}){
 const left=[],out=[];let open=0,coarseMm=0;
 for(const file of files){
  const components=[];
  for(const {entity,review,cylinder:round} of file.parts){
   const {discipline,attributes,...place}=review;
   try{const body=makeBody({id:'solid',role:'physical',provenance:PROGRAM+' finished solid',...(round?cylinder(entity):mesh(entity,geometries))});if(body.asset.parameters.topology&&body.asset.parameters.topology!=='closed')open++;
    components.push({id:entity.id,type:entity.type,review:place,derived:{engineeringAttributes:attributes,geometryExchange:envelope([body])}});}
   catch(e){left.push(review.name+' ('+e.message+')');}
  }
  const {rvm,att,audit}=compileGeometryRvm({components},{originMm:[0,0,0],roles:['physical'],profile:'hybrid',materialId:0,placementToleranceMm:PLACEMENT_MM,file:{program:PROGRAM,user:PROGRAM,project:name,name:file.name}}),names=new Map(file.parts.map(p=>[p.entity.id,p.review.name]));
  for(const r of audit.ledger){if(r.placementRoundoffBoundMm)coarseMm=Math.max(coarseMm,r.placementRoundoffBoundMm);if(!['written','source-warning','excluded-role'].includes(r.status))left.push((names.get(r.uid)||r.uid)+' ('+(r.message||r.status)+')');}
  if(rvm)out.push({name:file.name,rvm,att,parts:audit.counts.written});
 }
 return {files:out,left,open,coarseMm};
}
