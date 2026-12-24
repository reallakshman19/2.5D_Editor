// One command for walls, slabs, extrusions and placed objects: add, move, turn, scale, copy, stretch,
// set values, openings and delete, for any number of them, as one undo step. Walls that meet a changed
// wall follow it, openings keep their distance from the end that stays, and all corners are made anew.
import {rotationTransform} from './network-rigid-transform.js';
import {isShape,isWall,wallLine,shapeProblem,solidAxes,SHAPE_WORDS,OPENING_WORDS,OPENING_KINDS,MIN_MM} from './shape-solid.js';
import {isPlaced,placedProblem,placedScale} from './placed-object.js';
import {joinWalls,wallRows,hostOf,SAME_POINT_MM} from './wall-joins.js';
export const SOLID_EDITS=Object.freeze(['add','translate','rotate','scale','copy','stretch','set','opening','openings','delete']);
export const MAX_SOLIDS_PER_EDIT=5000;
export const isSolidRecord=c=>isShape(c)||isPlaced(c);
export const solidName=c=>String(c.attributes?.NAME||c.label||(isPlaced(c)?'Object':SHAPE_WORDS[c.geometry?.kind])||c.id);
const KEYS=['x','y','z'],finite=p=>p&&KEYS.every(k=>Number.isFinite(p[k])),near=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)<=SAME_POINT_MM,plus=(a,b)=>({x:a.x+b.x,y:a.y+b.y,z:a.z+b.z});
const words=(n,w)=>n+' '+w+(n===1?'':'s'),clean=v=>String(v??'').trim();
/** Wall, Wall 2, Wall 3: the first name that is still free. */
export function freeName(taken,base){if(!taken.has(base))return base;const stem=base.replace(/ \d+$/,'');for(let n=2;;n++)if(!taken.has(stem+' '+n))return stem+' '+n;}
const renamed=(c,name)=>({...c,label:name,attributes:{...c.attributes,NAME:name}});
function check(c){
 const problem=isPlaced(c)?placedProblem(c):shapeProblem(c);if(problem)throw Error(solidName(c)+': '+problem);
 if(!finite(c.geometry.origin)||KEYS.some(k=>Math.abs(c.geometry.origin[k])>1e9))throw Error(solidName(c)+': the position is out of range');return c;
}
/** A wall between two new points. The end that stays keeps the distance to every opening. */
function relined(c,a,b,stays){
 const g=c.geometry,d={x:b.x-a.x,y:b.y-a.y},l=Math.hypot(d.x,d.y);if(!(l>=MIN_MM))throw Error(solidName(c)+' would become shorter than 1 mm');if(Math.abs(b.z-a.z)>SAME_POINT_MM)throw Error('Both ends of '+solidName(c)+' must stay at one level');
 const by=stays==='end'?l-g.lengthMm:0;
 return {...c,geometry:{...g,origin:{...a},xAxis:{x:d.x/l,y:d.y/l,z:0},lengthMm:l,...(by&&g.openings?.length?{openings:g.openings.map(o=>({...o,alongMm:o.alongMm+by}))}:{})}};
}
const moved=(c,d)=>({...c,geometry:{...c.geometry,origin:plus(c.geometry.origin,d)}});
function turned(c,tr){const g=c.geometry,tidy=v=>{const l=Math.hypot(v.x,v.y,v.z);return Object.fromEntries(KEYS.map(k=>[k,Math.abs(v[k])<1e-12?0:v[k]/l]));};return {...c,geometry:{...g,origin:tr.point(g.origin),xAxis:tidy(tr.vector(g.xAxis??{x:1,y:0,z:0})),zAxis:tidy(tr.vector(g.zAxis??{x:0,y:0,z:1}))}};}
function scaled(c,pivot,k){
 const g=c.geometry,origin=Object.fromEntries(KEYS.map(x=>[x,pivot[x]+(g.origin[x]-pivot[x])*k])),ring=r=>r.map(p=>p.map(v=>v*k));
 if(isPlaced(c))return {...c,geometry:{...g,origin,scale:placedScale(g).map(v=>v*k)}};
 const {ends,...rest}=g;return {...c,geometry:{...rest,origin,heightMm:g.heightMm*k,...(g.kind==='WALL'?{lengthMm:g.lengthMm*k,thicknessMm:g.thicknessMm*k,openings:(g.openings||[]).map(o=>({...o,alongMm:o.alongMm*k,widthMm:o.widthMm*k,sillMm:o.sillMm*k,heightMm:o.heightMm*k}))}:{outline:ring(g.outline),...(g.holes?{holes:g.holes.map(ring)}:{})})}};
}
/** Copies along a direction, in a grid, or turned about a point: every step after the first one. */
function copySteps(p){
 if(p.around){const {pivot,axis='Z',angle,count}=p.around;if(!Number.isInteger(count)||count<1||!Number.isFinite(angle)||!angle)throw Error('Enter a number of copies and an angle');return Array.from({length:count},(_,i)=>{const tr=rotationTransform(pivot,axis,angle*(i+1));return c=>turned(c,tr);});}
 const rows=p.grid?.length?p.grid:[{delta:p.delta,count:p.count??1}];let steps=[{x:0,y:0,z:0}];
 for(const {delta,count} of rows){if(!finite(delta)||!Number.isInteger(count)||count<0||count&&!Math.hypot(delta.x,delta.y,delta.z))throw Error('Enter a distance and a number of copies');if(steps.length*(count+1)>MAX_SOLIDS_PER_EDIT)throw Error('At most '+MAX_SOLIDS_PER_EDIT+' copies at a time');steps=Array.from({length:count+1},(_,i)=>steps.map(s=>plus(s,{x:delta.x*i,y:delta.y*i,z:delta.z*i}))).flat();}
 return steps.slice(1).map(d=>c=>moved(c,d));
}
const SIZES={WALL:['heightMm','thicknessMm'],SLAB:['heightMm'],EXTRUSION:['heightMm']};
function assigned(c,values){
 let g=c.geometry,attributes=c.attributes,label=c.label;
 for(const [key,v] of Object.entries(values)){
  if(key==='name'){const name=clean(v);if(!name)throw Error('Enter a name');attributes={...attributes,NAME:name};label=name;}
  else if(key==='group'){const path=clean(v).split('/').map(clean).filter(Boolean).join('/');if(!path)throw Error('Enter a group');attributes={...attributes,GROUP:path};}
  else if(key==='material'){const {MATERIAL,...rest}=attributes;attributes=clean(v)?{...rest,MATERIAL:clean(v)}:rest;}
  else if(key==='levelMm'){if(!Number.isFinite(v))throw Error('Enter a level');g={...g,origin:{...g.origin,z:v}};}
  else if(key==='scale'){if(!isPlaced(c))continue;if(!(v>0)||!Number.isFinite(v))throw Error('Enter a scale above 0');g={...g,scale:[v,v,v]};}
  else if(['heightMm','thicknessMm'].includes(key)){if(!isShape(c)||!SIZES[g.kind].includes(key))continue;if(!(v>=MIN_MM))throw Error('Enter a size of 1 mm or more');g={...g,[key]:v};}
  else throw Error('Unknown value: '+key);
 }
 return {...c,label,geometry:g,attributes};
}
function openings(c,p){
 if(!isWall(c))throw Error('Openings belong in a wall');const list=[...(c.geometry.openings||[])],i=list.findIndex(o=>o.id===p.openingId);
 if(p.remove){if(i<0)throw Error('The opening no longer exists');list.splice(i,1);}
 else{const o={...(i<0?{id:p.openingId}:list[i]),...p.values};if(!o.id||!OPENING_KINDS.includes(o.kind))throw Error('Choose a door, a window or an opening');if(i<0)list.push(o);else list[i]=o;}
 return {...c,geometry:{...c.geometry,openings:list}};
}
/** The walls joined to changed walls go along: shared ends move, and ends on a line stay on it. */
function follow(before,next,chosen){
 const old=wallRows(before.filter(isWall)),byId=new Map(old.map(r=>[r.id,r])),now=new Map(wallRows([...next.values()].filter(c=>chosen.has(c.id))).map(r=>[r.id,r])),changed=[...chosen].filter(id=>byId.has(id)&&now.has(id)),notes=new Set();
 if(!changed.length)return notes;
 const shared=[];for(const id of changed)for(const k of ['a','b'])if(!near(byId.get(id)[k],now.get(id)[k]))shared.push([byId.get(id)[k],now.get(id)[k]]);
 const picked=new Set(changed);
 for(const row of old){
  if(chosen.has(row.id))continue;const to={a:row.a,b:row.b};
  for(const k of ['a','b']){
   const hit=shared.find(([p])=>near(p,row[k]));if(hit){to[k]=hit[1];continue;}
   const host=hostOf(old,row,row[k]);if(!host||!picked.has(host.id))continue;
   const h=now.get(host.id),n=row.d.x*h.d.y-row.d.y*h.d.x;if(Math.abs(n)<.02)continue;const t=((h.a.x-row[k].x)*h.d.y-(h.a.y-row[k].y)*h.d.x)/n;to[k]={x:row[k].x+row.d.x*t,y:row[k].y+row.d.y*t,z:row[k].z+(h.a.z-host.a.z)};
  }
  const A=!near(to.a,row.a),B=!near(to.b,row.b);if(!A&&!B)continue;
  // Raising one of two joined walls leaves the other one where it is.
  if(Math.abs(to.a.z-to.b.z)>SAME_POINT_MM)continue;
  next.set(row.id,relined(next.get(row.id),to.a,to.b,A&&!B?'end':'start'));notes.add(row.id);
 }
 return notes;
}
/** What an edit changes: records to put in place, records to add, ids to remove, and a line of text. */
export function planSolidEdit(components,p){
 if(!SOLID_EDITS.includes(p?.operation))throw Error('Unknown edit');
 const rows=(components||[]).filter(isSolidRecord),byId=new Map(rows.map(c=>[c.id,c])),op=p.operation,ids=[...new Set(p.ids||[])];
 const next=new Map(byId),added=[],removed=new Set(),chosen=new Set();let text='',along=0;
 if(op==='add'){
  if(!p.components?.length)throw Error('Nothing to add');if(p.components.length>MAX_SOLIDS_PER_EDIT)throw Error('At most '+MAX_SOLIDS_PER_EDIT+' at a time');const names=new Set(rows.map(solidName)),used=new Set((components||[]).map(c=>c.id));
  for(const c of p.components){if(!isSolidRecord(c)||!c.id||used.has(c.id))throw Error('Invalid or duplicate part: '+c?.id);used.add(c.id);const name=freeName(names,solidName(c));names.add(name);const r=name===solidName(c)?c:renamed(c,name);added.push(r);next.set(r.id,r);}
  text=added.length===1?solidName(added[0])+' added':words(added.length,'part')+' added';
 }else if(op==='openings'){
  // Doors and windows from a drawing: many walls, one undo step.
  if(!p.list?.length||p.list.length>MAX_SOLIDS_PER_EDIT)throw Error('Nothing to add');
  for(const row of p.list){const c=next.get(row.id);if(!c)throw Error('The wall no longer exists');if(c.fixed||c.locked)throw Error(solidName(c)+' is locked');next.set(row.id,openings(c,row));}
  text=words(p.list.length,'opening')+' added';
 }else{
  if(!ids.length)throw Error('Select a wall, a slab or an object');
  for(const id of ids){const c=byId.get(id);if(!c)throw Error('The selected part no longer exists');if(c.fixed||c.locked)throw Error(solidName(c)+' is locked');chosen.add(id);}
  const what=ids.length===1?solidName(byId.get(ids[0])):words(ids.length,'part'),each=f=>{for(const id of ids)next.set(id,f(next.get(id)));};
  if(op==='delete'){for(const id of ids){next.delete(id);removed.add(id);}text=what+' deleted';}
  else if(op==='copy'){
   const names=new Set(rows.map(solidName));let n=0;if(!p.copyId)throw Error('Copy identity missing');
   for(const step of copySteps(p))for(const id of ids){if(++n>MAX_SOLIDS_PER_EDIT)throw Error('At most '+MAX_SOLIDS_PER_EDIT+' copies at a time');const c=step(byId.get(id)),name=freeName(names,solidName(c)),r={...renamed(c,name),id:id.split('~')[0]+'~'+p.copyId+'-'+n};names.add(name);if(byId.has(r.id))throw Error('Duplicate copy');if(isWall(r)&&r.geometry.ends){const {ends,...g}=r.geometry;r.geometry=g;}added.push(r);next.set(r.id,r);}
   if(!n)throw Error('Enter a number of copies');text=what+' copied'+(n>ids.length?' '+n/ids.length+' times':'');
  }
  else if(op==='translate'){if(!finite(p.delta))throw Error('Enter a distance');each(c=>moved(c,p.delta));text=what+' moved';}
  else if(op==='rotate'){if(!finite(p.pivot)||!Number.isFinite(p.angle))throw Error('Enter an angle and a point');const tr=rotationTransform(p.pivot,p.axis??'Z',p.angle);each(c=>turned(c,tr));text=what+' rotated';}
  else if(op==='scale'){if(!finite(p.pivot)||!(p.factor>0)||!Number.isFinite(p.factor))throw Error('Enter a scale above 0');each(c=>scaled(c,p.pivot,p.factor));text=what+' scaled';}
  else if(op==='set'){each(c=>assigned(c,p.values||{}));text=what+' changed';}
  else if(op==='opening'){if(ids.length!==1)throw Error('Select one wall');each(c=>openings(c,p));text=(OPENING_WORDS[p.values?.kind]||'Opening')+(p.remove?' removed from ':byId.get(ids[0]).geometry.openings?.some(o=>o.id===p.openingId)?' changed in ':' added to ')+what;}
  else if(op==='stretch'){
   const c=byId.get(ids[0]),line=ids.length===1&&isWall(c)&&wallLine(c);if(!line||Math.abs((c.geometry.zAxis?.z??1)-1)>1e-9)throw Error('Select one upright wall to stretch');if(!finite(p.delta))throw Error('Enter a distance');
   const k=p.end==='start'?0:1,d={...p.delta,z:0};line[k]=plus(line[k],d);next.set(c.id,relined(c,line[0],line[1],k?'start':'end'));text=what+' stretched';
  }
  if(['translate','rotate','stretch'].includes(op)&&p.follow!==false)along=follow(rows,next,chosen).size;
 }
 for(const [id,ends] of joinWalls([...next.values()])){const c=next.get(id),{ends:_,...g}=c.geometry;next.set(id,{...c,geometry:ends?{...g,ends}:g});}
 const changed=[];for(const [id,c] of next)if(byId.has(id)&&byId.get(id)!==c)changed.push(check(c));
 const fresh=added.map(c=>check(next.get(c.id)));
 return {changed,added:fresh,removed:[...removed],followed:along,text:text+(along?' · '+words(along,'joined wall')+' follow'+(along===1?'s':''):'')};
}
export function applySolidPlan(components,plan){
 const changed=new Map(plan.changed.map(c=>[c.id,c])),removed=new Set(plan.removed),rows=(components||[]).filter(c=>!removed.has(c.id)).map(c=>changed.get(c.id)||c);
 return plan.added.length?[...rows,...plan.added]:rows;
}
