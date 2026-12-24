// RVM code 11, big-endian counts and interleaved xyz/nxyz.
// Grammar: cdyk/rvmparser ParserRVM.cpp blob 6480b0a469fc2e71ba19462f13688c1a52d84509.
// One triangular polygon, one contour per input triangle; holes are already resolved.
import {validateMesh} from '../vendor/geometry-contract/geometry-contract.mjs';
export function facetBounds(primitive){
 const p=validateMesh(primitive.mesh),lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity];
 for(const i of p.indices)for(let k=0;k<3;k++){const x=p.positionsMm[3*i+k];lo[k]=Math.min(lo[k],x);hi[k]=Math.max(hi[k],x);}
 return [...lo,...hi];
}
export function facetPayload(primitive){
 const p=validateMesh(primitive.mesh),count=p.indices.length/3,bytes=new Uint8Array(4+80*count),v=new DataView(bytes.buffer);
 v.setUint32(0,count);let off=4;
 // Avoid allocating per-vertex arrays, per-triangle vector arrays and
 // repeated iterator closures. Arithmetic/float32 write order is unchanged.
 const indices=p.indices,positions=p.positionsMm;
 for(let i=0;i<indices.length;i+=3){
  const a=3*indices[i],b=3*indices[i+1],c=3*indices[i+2];
  const ax=Math.fround(positions[a]),ay=Math.fround(positions[a+1]),az=Math.fround(positions[a+2]);
  const bx=Math.fround(positions[b]),by=Math.fround(positions[b+1]),bz=Math.fround(positions[b+2]);
  const cx=Math.fround(positions[c]),cy=Math.fround(positions[c+1]),cz=Math.fround(positions[c+2]);
  const ux=bx-ax,uy=by-ay,uz=bz-az,wx=cx-ax,wy=cy-ay,wz=cz-az;
  const nx=uy*wz-uz*wy,ny=uz*wx-ux*wz,nz=ux*wy-uy*wx,l=Math.hypot(nx,ny,nz);
  if(!Number.isFinite(l)||!l)throw Error('Mesh triangle collapses in RVM float32: '+i/3);
  const x=nx/l,y=ny/l,z=nz/l;
  v.setUint32(off,1);v.setUint32(off+4,3);off+=8;
  v.setFloat32(off,ax);v.setFloat32(off+4,ay);v.setFloat32(off+8,az);
  v.setFloat32(off+12,x);v.setFloat32(off+16,y);v.setFloat32(off+20,z);
  v.setFloat32(off+24,bx);v.setFloat32(off+28,by);v.setFloat32(off+32,bz);
  v.setFloat32(off+36,x);v.setFloat32(off+40,y);v.setFloat32(off+44,z);
  v.setFloat32(off+48,cx);v.setFloat32(off+52,cy);v.setFloat32(off+56,cz);
  v.setFloat32(off+60,x);v.setFloat32(off+64,y);v.setFloat32(off+68,z);off+=72;
 }
 return bytes.buffer;
}
// Decode arbitrary contour grammar for structural validation; do not triangulate
// a native multi-contour polygon until a topology-aware reader is available.
export function decodeFacetPayload(view,offset=0){
 const end=view.byteLength,readU=()=>{if(offset+4>end)throw Error('Truncated facet count');const n=view.getUint32(offset);offset+=4;return n;};
 const readF=()=>{if(offset+4>end)throw Error('Truncated facet vertex');const n=view.getFloat32(offset);offset+=4;if(!Number.isFinite(n))throw Error('Non-finite facet value');return n;};
 const count=readU(),polygons=[];
 if(!count||count>Math.floor((end-offset)/80))throw Error('Invalid facet polygon count');
 for(let i=0;i<count;i++){
  const nc=readU(),contours=[];
  if(!nc||nc>Math.floor((end-offset)/76))throw Error('Invalid contour count');
  for(let j=0;j<nc;j++){
   const nv=readU(),vertices=[],normals=[];
   if(nv<3||nv>Math.floor((end-offset)/24))throw Error('Invalid vertex count');
   for(let k=0;k<nv;k++){vertices.push([readF(),readF(),readF()]);normals.push([readF(),readF(),readF()]);}
   contours.push({vertices,normals});
  }
  polygons.push(contours);
 }
 if(offset!==end)throw Error('Trailing facet payload bytes');
 return polygons;
}
