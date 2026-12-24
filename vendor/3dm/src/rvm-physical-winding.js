// Export representation only: retain the source asset/hash. Use connected
// indexed shells and a translated signed volume (no global-origin cancellation).
// Never flip a possible cavity merely because its signed volume is negative.
import {cross} from '../vendor/geometry-contract/geometry-contract.mjs';
const axis=[0,1,2],sub=(a,b)=>a.map((x,i)=>x-b[i]);
const contains=(a,b)=>axis.every(i=>a[i]<=b[i]&&a[i+3]>=b[i+3]);
const overlaps=(a,b)=>axis.every(i=>a[i]<=b[i+3]&&b[i]<=a[i+3]);
export function orientPhysicalMesh(mesh){
 if(mesh.topology!=='closed')return {mesh,reversedShells:0,warnings:[]};
 const {indices,positionsMm}=mesh,n=indices.length/3,parents=Array.from({length:n},(_,i)=>i),edges=new Map();
 const root=i=>{while(parents[i]!==i){parents[i]=parents[parents[i]];i=parents[i];}return i;};
 for(let i=0;i<n;i++)for(let j=0;j<3;j++){
  const a=indices[3*i+j],b=indices[3*i+(j+1)%3],key=Math.min(a,b)+':'+Math.max(a,b);
  if(edges.has(key))parents[root(i)]=root(edges.get(key));else edges.set(key,i);
 }
 const groups=new Map(),point=i=>positionsMm.slice(3*i,3*i+3);
 for(let i=0;i<n;i++){
  const r=root(i);let g=groups.get(r);
  if(!g){g={faces:[],origin:point(indices[3*i]),bounds:[Infinity,Infinity,Infinity,-Infinity,-Infinity,-Infinity],volume:0,correction:0};groups.set(r,g);}
  const pts=indices.slice(3*i,3*i+3).map(point);g.faces.push(i);
  for(const p of pts)for(const k of axis){g.bounds[k]=Math.min(g.bounds[k],p[k]);g.bounds[k+3]=Math.max(g.bounds[k+3],p[k]);}
  const [a,b,c]=pts.map(p=>sub(p,g.origin)),v=cross(b,c),term=a.reduce((s,x,k)=>s+x*v[k],0)/6;
  const y=term-g.correction,sum=g.volume+y;g.correction=(sum-g.volume)-y;g.volume=sum;
 }
 const shells=[...groups.values()],warnings=[],reversed=[];
 for(const shell of shells){
  if(!Number.isFinite(shell.volume)||shell.volume===0)throw Error('Closed physical shell has unresolved signed volume');
  if(shell.volume>0)continue;
  const neighbors=shells.filter(other=>other!==shell&&overlaps(other.bounds,shell.bounds));
  if(neighbors.some(other=>contains(other.bounds,shell.bounds))){
   warnings.push('Negative nested-shell winding retained as possible cavity; material nesting not certified by orientation check');continue;
  }
  if(neighbors.length)throw Error('Negative exterior winding with overlapping shell bounds; material ownership ambiguous; source retained');
  reversed.push(shell);
 }
 if(!reversed.length)return {mesh,reversedShells:0,warnings};
 const reindexed=Array.from(indices);
 for(const shell of reversed)for(const i of shell.faces)[reindexed[3*i+1],reindexed[3*i+2]]=[reindexed[3*i+2],reindexed[3*i+1]];
 return {mesh:{...mesh,indices:reindexed},reversedShells:reversed.length,warnings};
}
