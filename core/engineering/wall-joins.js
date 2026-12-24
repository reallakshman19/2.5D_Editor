// Where walls meet: two ends at one point make a mitred corner, and an end on the line of another
// wall stops at its face. The result is stored with each wall, as how far each face runs past the
// line of the wall, so a wall is drawn and exported without looking at its neighbours.
import {isWall,wallLine,wallEnds} from './shape-solid.js';
export const SAME_POINT_MM=1;
const LIMIT=4,flat=c=>{const z=c.geometry.zAxis;return !z||z.z>1-1e-9;};
const far=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
/** Where the line through p along d meets the line through q along e: the distance along d. */
function meets(p,d,q,e){const n=d.x*e.y-d.y*e.x;return Math.abs(n)<1e-9?null:((q.x-p.x)*e.y-(q.y-p.y)*e.x)/n;}
export function wallRows(components){
 const rows=[];
 for(const c of components){
  if(!isWall(c)||!flat(c))continue;const line=wallLine(c);if(!line)continue;const g=c.geometry,l=g.lengthMm,d={x:(line[1].x-line[0].x)/l,y:(line[1].y-line[0].y)/l};
  rows.push({c,id:c.id,a:line[0],b:line[1],d,l,half:g.thicknessMm/2,z0:g.origin.z,z1:g.origin.z+g.heightMm});
 }
 return rows;
}
const levels=(u,v)=>u.z0<v.z1-1e-6&&v.z0<u.z1-1e-6;
/** The wall whose line this point lies on, away from its ends. */
export function hostOf(rows,row,p,skip=new Set()){
 let best=null;
 for(const w of rows){
  if(w===row||skip.has(w.id)||!levels(row,w))continue;const s=(p.x-w.a.x)*w.d.x+(p.y-w.a.y)*w.d.y,off=Math.abs((p.x-w.a.x)*-w.d.y+(p.y-w.a.y)*w.d.x);
  if(s<=SAME_POINT_MM||s>=w.l-SAME_POINT_MM||off>w.half+SAME_POINT_MM||Math.abs(row.d.x*w.d.y-row.d.y*w.d.x)<.02)continue;
  if(!best||off<best.off)best={wall:w,off};
 }
 return best?.wall??null;
}
const left=d=>({x:-d.y,y:d.x}),shift=(p,n,k)=>({x:p.x+n.x*k,y:p.y+n.y*k});
/** [right, left] seen along the wall, at the end where it is left in direction `out`. */
function mitre(row,p,out,other,into){
 // Going out along this wall and on along the other one, each side runs to the same side.
 const on={x:-into.x,y:-into.y},limit=LIMIT*Math.max(row.half,other.half)*2,n=left(out),m=left(on);
 if(out.x*on.x+out.y*on.y>1-1e-6)return [0,0];
 const ext=[-1,1].map(s=>meets(shift(p,n,s*row.half),out,shift(p,m,s*other.half),on));
 return ext.some(e=>e===null||Math.abs(e)>limit)?[0,0]:ext;
}
function stop(row,p,out,host){
 const n=left(host.d),side=((p.x-out.x*row.l)-host.a.x)*n.x+((p.y-out.y*row.l)-host.a.y)*n.y>0?1:-1,face=shift(host.a,n,side*host.half),m=left(out);
 const ext=[-1,1].map(s=>meets(shift(p,m,s*row.half),out,face,host.d));
 return ext.some(e=>e===null||Math.abs(e)>LIMIT*Math.max(row.half,host.half)*2)?[0,0]:ext;
}
const turn=(a,b)=>a.x*b.x+a.y*b.y;
/** New end shapes for every wall whose ends change: Map id → ends, or null for square ends. */
export function joinWalls(components){
 const rows=wallRows(components),grid=new Map(),key=(x,y)=>x+':'+y,changed=new Map();
 const ends=rows.flatMap(row=>[{row,p:row.a,out:{x:-row.d.x,y:-row.d.y},end:'start'},{row,p:row.b,out:row.d,end:'end'}]);
 for(const e of ends){const k=key(Math.round(e.p.x/10),Math.round(e.p.y/10));if(!grid.has(k))grid.set(k,[]);grid.get(k).push(e);}
 const near=e=>{const x=Math.round(e.p.x/10),y=Math.round(e.p.y/10),out=[];for(let i=-1;i<2;i++)for(let j=-1;j<2;j++)for(const o of grid.get(key(x+i,y+j))||[])if(o.row!==e.row&&far(o.p,e.p)<=SAME_POINT_MM&&levels(o.row,e.row))out.push(o);return out;};
 const found=new Map(rows.map(r=>[r.id,{}]));
 for(const e of ends){
  const others=near(e);let ext=[0,0];
  if(others.length===1)ext=mitre(e.row,e.p,e.out,others[0].row,others[0].out);
  else if(others.length>1){
   // More than two: the two that run on straightest go through, the others stop at them.
   const all=[e,...others];let pair=null,best=2;for(let i=0;i<all.length;i++)for(let j=0;j<i;j++){const t=turn(all[i].out,all[j].out);if(t<best-1e-9){best=t;pair=[all[i],all[j]];}}
   const mate=pair.find(o=>o!==e);if(pair.includes(e))ext=mitre(e.row,e.p,e.out,mate.row,mate.out);
   else if(best<-Math.cos(Math.PI/180))ext=stop(e.row,e.p,e.out,{...pair[0].row,half:Math.max(pair[0].row.half,pair[1].row.half)});
  }else{const host=hostOf(rows,e.row,e.p);if(host)ext=stop(e.row,e.p,e.out,host);}
  // Leaving through the start, left and right are the other way round.
  found.get(e.row.id)[e.end]=(e.end==='start'?[ext[1],ext[0]]:ext).map(v=>Math.round(v*1e6)/1e6+0);
 }
 for(const row of rows){
  const next=found.get(row.id),was=wallEnds(row.c.geometry),same=['start','end'].every(k=>next[k].every((v,i)=>Math.abs(v-was[k][i])<1e-6));
  if(!same)changed.set(row.id,['start','end'].every(k=>next[k].every(v=>v===0))?null:next);
 }
 return changed;
}
