// Geometry exchange v1. Canonical millimetres, right-handed +Z, independent of category.
// Vendored byte-identically in both consumers; digest checked in conformance receipt.
export const SCHEMA = 'uxml-geometry/1';
export const FRAME = 'RH_Z_UP_MM';
export const IDENTITY_BASIS = Object.freeze({x:Object.freeze([1,0,0]),y:Object.freeze([0,1,0]),z:Object.freeze([0,0,1])});
const fail = m => { throw new Error(m); };
const finite = (n, label) => typeof n==='number' && Number.isFinite(n) ? n : fail(label+' must be finite');
const vector = (v,n,label) => Array.isArray(v)&&v.length===n ? v.map(x=>finite(x,label)) : fail(label+' must have '+n+' coordinates');
const positive = (n,label,zero=false) => finite(n,label) >= (zero?0:Number.MIN_VALUE) ? n : fail(label+' outside positive range');
const nonempty=(v,label)=>typeof v==='string'&&v.trim()?v:fail(label+' required');
const dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0);
export const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const sub=(a,b)=>a.map((x,i)=>x-b[i]);
export function validateTransform(t) {
 const center=vector(t?.originMm,3,'originMm'), basis={};
 for(const k of ['x','y','z'])basis[k]=vector(t?.basis?.[k],3,'basis.'+k);
 const {x,y,z}=basis, eps=1e-6; // numerical orthonormality invariant, not modelling tolerance
 if([x,y,z].some(v=>Math.abs(dot(v,v)-1)>eps)||[dot(x,y),dot(y,z),dot(z,x)].some(v=>Math.abs(v)>eps)||Math.abs(dot(cross(x,y),z)-1)>eps)fail('basis must be right-handed orthonormal');
 return {originMm:center,basis};
}
export function canonicalJson(v) {
 if(v===null||typeof v==='string'||typeof v==='boolean')return JSON.stringify(v);
 if(typeof v==='number')return JSON.stringify(finite(v,'canonical value'));
 if(Array.isArray(v))return '['+v.map(canonicalJson).join(',')+']';
 if(v&&Object.getPrototypeOf(v)===Object.prototype)return '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonicalJson(v[k])).join(',')+'}';
 fail('unsupported canonical JSON value');
}
// SHA-256 over canonical UTF-8, synchronous and dependency-free (FIPS 180-4).
const K=Uint32Array.from([0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2]);
const rot=(v,n)=>(v>>>n)|(v<<(32-n));
export function hashText(str) {
 const msg=new TextEncoder().encode(str), bytes=new Uint8Array(Math.ceil((msg.length+9)/64)*64);
 bytes.set(msg);bytes[msg.length]=128;const view=new DataView(bytes.buffer);
 view.setUint32(bytes.length-8,Math.floor(msg.length/0x20000000));view.setUint32(bytes.length-4,msg.length*8);
 const h=Uint32Array.from([0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19]),w=new Uint32Array(64);
 for(let p=0;p<bytes.length;p+=64){
  for(let i=0;i<16;i++)w[i]=view.getUint32(p+4*i);
  for(let i=16;i<64;i++){let a=w[i-15],b=w[i-2];w[i]=w[i-16]+(rot(a,7)^rot(a,18)^(a>>>3))+w[i-7]+(rot(b,17)^rot(b,19)^(b>>>10));}
  let [a,b,c,d,e,f,g,j]=h;
  for(let i=0;i<64;i++){const t1=(j+(rot(e,6)^rot(e,11)^rot(e,25))+((e&f)^(~e&g))+K[i]+w[i])>>>0,t2=((rot(a,2)^rot(a,13)^rot(a,22))+((a&b)^(a&c)^(b&c)))>>>0;
   j=g;g=f;f=e;e=(d+t1)>>>0;d=c;c=b;b=a;a=(t1+t2)>>>0;}
  [a,b,c,d,e,f,g,j].forEach((n,i)=>{h[i]+=n;});
 }
 return [...h].map(v=>v.toString(16).padStart(8,'0')).join('');
}
export function validateAsset(a) {
 if(!a||a.frame!==FRAME)fail('asset frame must be '+FRAME);
 const p=a.parameters;
 switch(a.kind){
 case 'box':vector(p?.lengths,3,'lengths').forEach(x=>positive(x,'length'));break;
 case 'cylinder':positive(p?.radius,'radius');positive(p?.length,'length');break;
 case 'sphere':positive(p?.diameter,'diameter');break;
 case 'pyramid':vector(p?.bottom,2,'bottom').forEach(x=>positive(x,'bottom'));vector(p?.top,2,'top').forEach(x=>positive(x,'top'));vector(p?.offset,2,'offset');positive(p?.height,'height');break;
 case 'snout':positive(p?.radiusBottom,'radiusBottom',true);positive(p?.radiusTop,'radiusTop',true);if(!(p.radiusBottom+p.radiusTop))fail('zero radii');positive(p.height,'height');finite(p.offsetX,'offsetX');finite(p.offsetY,'offsetY');break;
 case 'elbow':positive(p?.bendRadius,'bendRadius');positive(p?.tubeRadius,'tubeRadius');positive(p?.sweepAngleRad,'sweepAngleRad');if(p.sweepAngleRad>2*Math.PI||p.bendRadius<=p.tubeRadius)fail('invalid torus');break;
 case 'mesh':validateMesh(p);break;
 default:fail('unsupported geometry kind '+a.kind);
 }
 return a;
}
export function validateMesh(p) {
 if(!Array.isArray(p?.positionsMm)||p.positionsMm.length<9||p.positionsMm.length%3)fail('mesh positions must be xyz triplets');
 if(!Array.isArray(p.indices)||p.indices.length<3||p.indices.length%3)fail('mesh indices must be triangles');
 p.positionsMm.forEach(x=>finite(x,'mesh coordinate'));
 const count=p.positionsMm.length/3;
 for(const i of p.indices)if(!Number.isInteger(i)||i<0||i>=count)fail('mesh index out of range');
 if(!['closed','surface','unknown'].includes(p.topology))fail('mesh topology must be explicit');
 for(let i=0;i<p.indices.length;i+=3){
  const [a,b,c]=p.indices.slice(i,i+3).map(j=>p.positionsMm.slice(j*3,j*3+3));
  const n=cross(sub(b,a),sub(c,a));if(!Number.isFinite(Math.hypot(...n))||!Math.hypot(...n))fail('degenerate triangle '+i/3);
 }
 if(p.topology==='closed'&&meshTopology(p).topology!=='closed')fail('declared closed mesh has unbalanced edges');
 return p;
}
// Indexed edge incidence, no tolerance welding or invented topology. A closed
// result certifies edge balance, not absence of self-intersection.
export function meshTopology(p){
 const edges=new Map();
 for(let i=0;i<p.indices.length;i+=3)for(let k=0;k<3;k++){
  const a=p.indices[i+k],b=p.indices[i+(k+1)%3],key=Math.min(a,b)+':'+Math.max(a,b);
  const v=edges.get(key)||[0,0];v[0]++;v[1]+=a<b?1:-1;edges.set(key,v);
 }
 let boundary=0,nonmanifold=0,orientation=0;
 for(const [count,balance] of edges.values()){if(count===1)boundary++;else if(count!==2)nonmanifold++;else if(balance)orientation++;}
 return {boundary,nonmanifold,orientation,topology:nonmanifold||orientation?'unknown':boundary?'surface':'closed'};
}
export function assetHash(asset){return 'sha256:'+hashText(canonicalJson(validateAsset(asset)));}
export function makeBody({id,role,transform,asset,provenance}) {
 nonempty(id,'body id');if(!['physical','reference','annotation'].includes(role))fail('body role required');
 nonempty(provenance,'provenance');
 return {id,role,transform:validateTransform(transform),asset,geometryRef:assetHash(asset),provenance};
}
function validateBodyWithCache(body,cache){
 nonempty(body.id,'body id');if(!['physical','reference','annotation'].includes(body.role))fail('body role required');
 nonempty(body.provenance,'provenance');const transform=validateTransform(body.transform),asset=body.asset;
 let geometryRef=cache?.get(asset);if(!geometryRef){geometryRef=assetHash(asset);if(cache)cache.set(asset,geometryRef);}
 const checked={id:body.id,role:body.role,transform,asset,geometryRef,provenance:body.provenance};
 if(checked.geometryRef!==body.geometryRef)fail('geometry hash mismatch');
 return checked;
}
export function validateBody(body){return validateBodyWithCache(body,null);}
export function collectGeometry(doc){
 const bodies=[],issues=[],owners=new Set(),assetCache=new WeakMap();
 for(const c of doc?.components||[]){
  const uid=String(c.id??''),v=c.derived?.geometryExchange;
  if(!uid||owners.has(uid)){issues.push({uid,status:'invalid-owner',message:'missing or duplicate component identity'});continue;}
  owners.add(uid);
  if(!v){issues.push({uid,status:'legacy-no-geometry'});continue;}
  if(v.schema!==SCHEMA||v.frame!==FRAME||!Array.isArray(v.bodies)){issues.push({uid,status:'invalid-contract'});continue;}
  const ids=new Set();
  for(const body of v.bodies){try{
   const b=validateBodyWithCache(body,assetCache);if(ids.has(b.id))fail('duplicate body id');ids.add(b.id);
   bodies.push({uid,body:b,classification:c.type,attributes:c.derived?.engineeringAttributes||c.rawAttributes||{}});
  }catch(e){issues.push({uid,bodyId:body?.id,status:'invalid-body',message:e.message});}}
  if(!v.bodies.length)issues.push({uid,status:'no-body',message:String(v.warning||'No resolved body')});
  else if(v.warning)issues.push({uid,status:'source-warning',message:String(v.warning)});
 }
 return {bodies,issues};
}
export function envelope(bodies,warning){return {schema:SCHEMA,frame:FRAME,bodies,...(warning?{warning}: {})};}
