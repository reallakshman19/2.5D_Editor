import {selectSolidContactPair} from './solid-pair-snapshot.js';
// Use only the actual captured material triangles, not nominal envelopes or
// source-centreline surrogates. Projection is in the renderer's world basis.
export function solidPairProjection(snapshot,a,b,plane){
 const axes={XY:[0,1],XZ:[0,2],YZ:[1,2]}[plane];if(!axes)throw Error('Choose a physical projection plane');
 const pair=selectSolidContactPair(snapshot,a,b),bounds=[Infinity,Infinity,-Infinity,-Infinity],records=[];
 for(const e of pair.entities){const parts=[];
  for(const p of e.parts){const g=pair.geometries[p.geometry],m=p.matrix;if(!g?.positions||!m||m.length!==16||!m.every(Number.isFinite)||g.positions.length%3)throw Error('Invalid captured physical mesh');
   const n=g.positions.length/3,points=new Float64Array(n*2),indices=g.indices??null;if((indices?indices.length:n)%3)throw Error('Invalid captured triangle topology');
   for(let i=0;i<n;i++){const x=g.positions[3*i],y=g.positions[3*i+1],z=g.positions[3*i+2];for(let k=0;k<2;k++){const j=axes[k],v=m[j]*x+m[4+j]*y+m[8+j]*z+m[12+j];if(!Number.isFinite(v))throw Error('Invalid captured triangle coordinate');points[2*i+k]=v;bounds[k]=Math.min(bounds[k],v);bounds[k+2]=Math.max(bounds[k+2],v);}}
   if(indices&&indices.some(i=>!Number.isSafeInteger(i)||i<0||i>=n))throw Error('Invalid captured triangle index');parts.push({points,indices,triangles:(indices?indices.length:n)/3});
  }
  records.push({id:e.id,ownerId:e.ownerId??e.id,physical:e.volumeEligible!==false,parts});
 }
 if(!bounds.every(Number.isFinite))throw Error('No projected physical mesh');return {plane,bounds,records};
}
