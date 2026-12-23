// Where steel members meet, read from their end points. Nothing is stored: two ends within the
// tolerance are one joint, and an end on the line of another member is carried by that member.
import {isSteelRoute} from './steel-member-edit.js';
export const JOINT_TOLERANCE_MM=1;
const PLUMB=1e-3,CELL=50; // plumb: the same 1 in 1000 used for the section direction
export const sub=(a,b)=>({x:a.x-b.x,y:a.y-b.y,z:a.z-b.z}),length=v=>Math.hypot(v.x,v.y,v.z);
export const isPlumb=(a,b)=>{const d=sub(b,a);return Math.hypot(d.x,d.y)<PLUMB*length(d);};
export const isLevel=(a,b)=>{const d=sub(b,a);return Math.abs(d.z)<=PLUMB*length(d);};
/** Distance along a-b (from a) and distance off it, for a point beside the member. */
export function stationOn(a,b,p){const d=sub(b,a),n=length(d),v=sub(p,a),s=n?(v.x*d.x+v.y*d.y+v.z*d.z)/n:0;return {s,n,off:Math.hypot(v.x-d.x/n*s,v.y-d.y/n*s,v.z-d.z/n*s)};}

/** Points in square cells, so that "what is at this point" does not scan the model. */
export function createPointIndex(tolerance=JOINT_TOLERANCE_MM){
 const cells=new Map(),cell=v=>Math.floor(v/CELL);
 return {
  add(point,value){const k=cell(point.x)+','+cell(point.y)+','+cell(point.z),row=cells.get(k);if(row)row.push([point,value]);else cells.set(k,[[point,value]]);},
  at(p){const out=[],t=tolerance;for(let x=cell(p.x-t);x<=cell(p.x+t);x++)for(let y=cell(p.y-t);y<=cell(p.y+t);y++)for(let z=cell(p.z-t);z<=cell(p.z+t);z++)for(const [q,value] of cells.get(x+','+y+','+z)||[])if(length(sub(p,q))<=t)out.push(value);return out;},
 };
}

/** An end is 2 × member index, plus 1 for the end node. */
export function steelJoints(routes){
 const members=(routes||[]).filter(isSteelRoute).map(route=>{const s=route.segments[0],node=id=>route.nodes.find(n=>n.id===id);return {route,a:node(s.from),b:node(s.to)};}).filter(m=>m.a&&m.b);
 const position=new Map(members.map((m,i)=>[m.route.id,i])),point=e=>e&1?members[e>>1].b:members[e>>1].a,index=createPointIndex(),mateCache=new Map(),guestCache=new Map();let slabs=null,hosts=null;
 for(let e=0;e<members.length*2;e++)index.add(point(e),e);
 /** Every other end at the same point. */
 const mates=e=>{let r=mateCache.get(e);if(!r)mateCache.set(e,r=index.at(point(e)).filter(x=>x!==e));return r;};
 /** Ends that sit on the line of member i, away from its own two ends. */
 function guests(i){
  let r=guestCache.get(i);if(r)return r;
  slabs??=Object.fromEntries(['x','y','z'].map(k=>[k,Array.from({length:members.length*2},(_,e)=>e).sort((p,q)=>point(p)[k]-point(q)[k])]));
  const {a,b}=members[i],t=JOINT_TOLERANCE_MM,range=k=>{const list=slabs[k],find=v=>{let lo=0,hi=list.length;while(lo<hi){const m=lo+hi>>1;if(point(list[m])[k]<v)lo=m+1;else hi=m;}return lo;};return [list,find(Math.min(a[k],b[k])-t),find(Math.max(a[k],b[k])+t+1e-9)];};
  const [list,from,to]=['x','y','z'].map(range).sort((p,q)=>p[2]-p[1]-(q[2]-q[1]))[0];r=[];
  for(let j=from;j<to;j++){const e=list[j];if(e>>1===i)continue;const p=point(e),o=stationOn(a,b,p);if(o.off<=t&&o.s>0&&o.s<o.n&&length(sub(p,a))>t&&length(sub(p,b))>t)r.push(e);}
  guestCache.set(i,r);return r;
 }
 /** Members whose line carries this end. */
 function hostsOf(e){if(!hosts){hosts=new Map();members.forEach((_,i)=>{for(const g of guests(i)){if(!hosts.has(g))hosts.set(g,[]);hosts.get(g).push(i);}});}return hosts.get(e)||[];}
 return {members,position,point,mates,guests,hostsOf};
}

/** The members one edit can apply to, for the choice in the panel. */
export function steelScopes(joints,routeId,selectedIds=[]){
 const {members,position,mates,guests,hostsOf}=joints,start=position.get(routeId),out={ONE:[routeId],SELECTED:[],LEVEL:[],FRAME:[]};if(start===undefined)return out;
 const picked=new Set(selectedIds),me=members[start],plumb=isPlumb(me.a,me.b),levels=m=>[m.a.z,m.b.z].sort((p,q)=>p-q),mine=levels(me),near=(p,q)=>Math.abs(p-q)<=JOINT_TOLERANCE_MM;
 out.SELECTED=members.filter(m=>picked.has(m.route.id)).map(m=>m.route.id);
 if(plumb||isLevel(me.a,me.b))out.LEVEL=members.filter(m=>{const z=levels(m);return isPlumb(m.a,m.b)===plumb&&near(z[0],mine[0])&&near(z[1],mine[1]);}).map(m=>m.route.id);
 const seen=new Set([start]),queue=[start];for(const i of queue)for(const n of [...[2*i,2*i+1].flatMap(e=>[...mates(e).map(x=>x>>1),...hostsOf(e)]),...guests(i).map(x=>x>>1)])if(!seen.has(n)){seen.add(n);queue.push(n);}
 out.FRAME=[...seen].map(i=>members[i].route.id);return {...out,plumb};
}

/** Ends and midpoints of steel members, in the form the shared point picker uses. */
export function steelPointFeatures(routes){
 return steelJoints(routes).members.flatMap(({route,a,b})=>{const ownerId='route:'+route.id+':seg:'+route.segments[0].id,row=(role,p)=>({key:JSON.stringify([ownerId,role]),ownerId,sourceId:route.id,role,point:{x:p.x,y:p.y,z:p.z}});
  return [row('EP1',a),row('EP2',b),row('MIDPOINT',{x:(a.x+b.x)/2,y:(a.y+b.y)/2,z:(a.z+b.z)/2})];});
}
