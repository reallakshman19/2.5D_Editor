import {guideStyleAttributes,matchGuideStyle} from './engineering-guide-style.js';
import {solveGuideCorner} from './engineering-guide-corner.js';
import {sampleConicGuide} from './engineering-conic-guide.js';
import {cross3} from './cad/affine3d.js';
// Source-specific construction edits; no proximity-based pressure topology.
import {createPathGuide,samplePathGuide} from './engineering-path-guide.js';
const finite=p=>p&&[p.x,p.y,p.z].every(Number.isFinite);
const sub=(a,b)=>({x:a.x-b.x,y:a.y-b.y,z:a.z-b.z}),dot=(a,b)=>a.x*b.x+a.y*b.y+a.z*b.z,add=(a,b)=>({x:a.x+b.x,y:a.y+b.y,z:a.z+b.z}),mul=(a,k)=>({x:a.x*k,y:a.y*k,z:a.z*k}),dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
const EPS=1e-6; // numerical coordinate comparison in mm, not physical gap healing
export const LINE_GUIDE_EDITS=['stretch','trim','extend','break','offset','join','explode','fillet','chamfer','matchprop','style'];
const line=g=>{if(g?.path?.kind!=='LINE'||g.path.definition.length!==2)throw Error('Select an exact construction LINE');return g.path.definition;};
function make(g,type,points,id=g.id){const path=createPathGuide(type,points),{conic,planar,...rest}=g;return {...rest,id,type,path,points:samplePathGuide(path),attributes:{...g.attributes,guideType:type}};}
function copyAttrs(g,id){const {attributes,...rest}=g;const a={...attributes};for(const k of ['SOURCE-ID','CREF','ROUTE_ID','SEGMENT_ID'])delete a[k];return {...rest,id,attributes:{...a,SOURCE:'guide-layer'}};}
function uniqueIds(rows,ids,n){if(!Array.isArray(ids)||ids.length!==n||new Set(ids).size!==n||ids.some(id=>typeof id!=='string'||!id||rows.some(g=>g.id===id)))throw Error('Unique new guide identities required');}
function station(a,b,p){if(!finite(p))throw Error('Enter finite XYZ');const d=sub(b,a),t=dot(sub(p,a),d)/dot(d,d),q=add(a,mul(d,t));if(dist(p,q)>EPS)throw Error('Selected point is not on the exact line');return {t,q};}
export function planLineGuideEdit(rows,g,payload){
 const op=payload.transform,kind=op.kind,replace=(next,removed=null,extra=[])=>[...rows.filter(x=>x.id!==removed).map(x=>x===g?next:x),...extra];
 if(kind==='style')return replace({...g,attributes:guideStyleAttributes(g.attributes,op.style||{})});
 if(kind==='matchprop'){const other=rows.find(x=>x.id===op.otherId);if(!other||other===g)throw Error('Choose distinct source guide');return replace({...g,attributes:matchGuideStyle(g.attributes,other.attributes)});}
 if(kind==='explode'){
  const pts=g.planar?[...g.planar.vertices,g.planar.vertices[0]]:g.path?.kind==='POLYLINE'?g.path.definition:null;if(!pts||pts.length<3)throw Error('Select a polyline, rectangle or polygon to explode');
  uniqueIds(rows,payload.copyIds,pts.length-2);const parts=pts.slice(1).map((p,i)=>make(i?copyAttrs(g,payload.copyIds[i-1]):g,'LINE',[pts[i],p]));return replace(parts[0],null,parts.slice(1));
 }
 const [a,b]=line(g),len=dist(a,b);
 if(kind==='fillet'||kind==='chamfer'){
  const other=rows.find(x=>x.id===op.otherId);if(!other||other===g)throw Error('Choose a distinct construction line');uniqueIds(rows,payload.copyIds,1);const result=solveGuideCorner([a,b],line(other),op),seed=copyAttrs(g,payload.copyIds[0]);let corner;
  if(result.conic){const {path,planar,...rest}=seed;corner={...rest,type:'ARC',conic:result.conic,points:sampleConicGuide(result.conic),attributes:{...seed.attributes,guideType:'ARC'}};}else corner=make(seed,'LINE',result.tangents);
  return [...rows.map(x=>x===g?make(g,'LINE',result.first):x===other?make(other,'LINE',result.second):x),corner];
 }
 if(kind==='offset'){if(!Number.isFinite(op.distance)||!op.distance)throw Error('Enter signed offset in mm');if(Math.abs(a.z-b.z)>EPS)throw Error('Offset requires an XY construction line');const d=sub(b,a),n={x:-d.y/len*op.distance,y:d.x/len*op.distance,z:0};return replace(make(g,'LINE',[add(a,n),add(b,n)]));}
 if(kind==='join'){
  const other=rows.find(x=>x.id===op.otherId);if(!other||other===g)throw Error('Choose distinct exact line owner');const [c,d]=line(other);const matches=[[a,b,c,d],[a,b,d,c],[b,a,c,d],[b,a,d,c]].filter(([,p,q])=>dist(p,q)<=EPS);if(matches.length!==1)throw Error('Lines must share one unambiguous endpoint; no gap closure');const [start,p,,end]=matches[0];if(dist(start,end)<=EPS)throw Error('Join would collapse into overlapping geometry');return replace(make(g,'POLYLINE',[start,p,end]),other.id);
 }
 if(kind==='break'){const {t,q}=station(a,b,op.point);if(t*len<=EPS||(1-t)*len<=EPS)throw Error('Break point must be strictly inside the line');uniqueIds(rows,payload.copyIds,1);return replace(make(g,'LINE',[a,q]),null,[make(copyAttrs(g,payload.copyIds[0]),'LINE',[q,b])]);}
 if(![0,1].includes(op.endpoint)||!finite(op.point))throw Error('Choose endpoint 0 or 1 and finite XYZ');const old=op.endpoint===0?a:b,anchor=op.endpoint===0?b:a;let target=op.point;
 if(kind!=='stretch'){const {t,q}=station(anchor,old,target);if(kind==='trim'&&!(t>EPS/len&&t<1-EPS/len))throw Error('Trim point must shorten selected endpoint');if(kind==='extend'&&!(t>1+EPS/len))throw Error('Extend point must lengthen selected endpoint');target=q;}
 if(dist(anchor,target)<=EPS)throw Error('Line would collapse');return replace(make(g,'LINE',op.endpoint===0?[target,b]:[a,target]));
}
export function guideMeasurement(g,kind){
 if(kind==='dist'){if(g.path?.kind!=='LINE')throw Error('Distance requires an exact LINE');return {value:dist(...g.path.definition),unit:'mm'};}
 if(kind!=='area')throw Error('Unknown measurement');
 if(g.conic?.kind==='CIRCLE')return {value:Math.PI*g.conic.radius**2,unit:'mm²'};
 if(g.conic?.kind==='ELLIPSE')return {value:Math.PI*dot(g.conic.majorAxis,g.conic.majorAxis)*g.conic.ratio,unit:'mm²'};
 const p=g.planar?.vertices||(g.path?.kind==='POLYLINE'&&g.path.closed?g.path.definition.slice(0,-1):null);
 if(!p||p.length<3||!p.every(finite))throw Error('Area requires a closed planar primitive');
 // Work in local WCS to avoid large-origin cancellation. Select a stable
 // normal from the longest radial chord and its widest perpendicular chord.
 const local=p.map(q=>sub(q,p[0])),length=q=>Math.hypot(q.x,q.y,q.z);
 let axis=local[0],span=0;for(const q of local){const d=length(q);if(d>span){axis=q;span=d;}}
 if(!span)return {value:0,unit:'mm²'};
 const u=mul(axis,1/span);let n={x:0,y:0,z:0},height=0;for(const q of local){const c=cross3(u,q),d=length(c);if(d>height){height=d;n=c;}}
 if(!height)return {value:0,unit:'mm²'};
 const normal=mul(n,1/height),tol=Math.max(EPS,span*16*Number.EPSILON);
 if(local.some(q=>Math.abs(dot(q,normal))>tol))throw Error('Area requires a closed planar primitive; selected vertices are noncoplanar');
 let twice=0,compensation=0;
 for(let i=0;i<local.length;i++){const term=dot(cross3(local[i],local[(i+1)%local.length]),normal)-compensation,next=twice+term;compensation=(next-twice)-term;twice=next;}
 return {value:Math.abs(twice)/2,unit:'mm²'};
}
