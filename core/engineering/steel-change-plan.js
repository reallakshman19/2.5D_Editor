// Change the section, grade or facing of steel and let the members that sit on it follow.
//  - An end whose cut-back is the calculated one is cut again to the new steel. So is an end cut with a clearance.
//  - A cut-back typed by hand stays, and is listed. So is an end that was never cut.
// The list on the screen, the applied command and the tests all use this plan.
import {assignSteel,checkSteelLength,checkSteelValues,isSteelRoute,isTrayRoute,recordOf} from './steel-member-edit.js';
import {steelBody} from './steel-member.js';
import {steelEndCuts} from './steel-end-cuts.js';
import {steelJoints,isPlumb,isLevel,sub,length} from './steel-joints.js';
const SAME=.005,KEYS=['cutStartMm','cutEndMm'],mm=v=>Math.round(v*10)/10;
/** Column, beam, brace or tray: what people call the member. */
export const steelKind=m=>isTrayRoute(m.route)?'Tray':isPlumb(m.a,m.b)?'Column':isLevel(m.a,m.b)?'Beam':'Brace';
export const steelMass=({a,b,route})=>{const r=recordOf(route),body=r.section&&steelBody(a,b,r);return body?body.lengthMm/1000*(r.section.massKgM||0):0;};
/** Ends that can be touched when these members change: their own, those they meet and those they carry. */
function endsAround(joints,rows){const ends=new Set();for(const i of rows)for(const e of [2*i,2*i+1,...joints.mates(2*i),...joints.mates(2*i+1),...joints.guests(i)])ends.add(e);return ends;}
/** A clearance that several ends share was given when they were cut; one odd value was typed by hand. */
function sharedClearances(rows){const seen=new Map();for(const {now,old} of rows)if(old!==null&&now-old>SAME&&now-old<=25){const k=mm(now-old);seen.set(k,(seen.get(k)||0)+1);}return new Set([...seen].filter(([,n])=>n>=3).map(([k])=>k));}
/**
 * New cut-backs after a change, end by end. `before` and `after` are the joints of the same members.
 * Returns the values to set for each route, and every end with what happens to it.
 */
export function recutEnds(before,after,ends,{hand='KEEP',uncut='LEAVE',answers={}}={}){
 const was=steelEndCuts(before),is=steelEndCuts(after),rows=[],values=new Map();
 for(const e of ends){
  const route=before.members[e>>1].route,j=after.position.get(route.id);if(j===undefined)continue;
  const next=is.cutAt(2*j+(e&1));if(!next)continue;
  rows.push({end:e,routeId:route.id,key:KEYS[e&1],now:recordOf(route)[KEYS[e&1]],old:was.cutAt(e)?.mm??null,next:next.mm,side:next.side});
 }
 const clearances=sharedClearances(rows);
 for(const r of rows){
  const own=answers[r.routeId+':'+r.key],extra=r.old===null?null:mm(r.now-r.old);
  if(r.old!==null&&Math.abs(r.now-r.old)<=SAME)r.kind='FOLLOWS';
  else if(extra!==null&&clearances.has(extra)){r.kind='FOLLOWS';r.next=Math.round((r.next+extra)*1000)/1000;r.clearance=extra;}
  else if(Math.abs(r.now-r.next)<=SAME)r.kind='FITS';
  else if(r.now===0){r.kind=r.next>SAME?'UNCUT':'FITS';r.answer=own??uncut;}
  else{r.kind='HAND';r.answer=own??hand;}
  r.set=r.kind==='FOLLOWS'||r.answer==='CUT';
  if(r.set&&Math.abs(r.next-r.now)>5e-4){if(!values.has(r.routeId))values.set(r.routeId,{});values.get(r.routeId)[r.key]=r.next;}
 }
 return {rows,values,unknown:is.unknown,sharp:is.sharp};
}
const nameOf=route=>recordOf(route).mark||(recordOf(route).sectionId||'member')+' '+String(route.id).replace(/^steel:/,'').slice(0,8);
const listed=names=>{const list=[...new Set(names)];return list.slice(0,5).join(', ')+(list.length>5?' and '+(list.length-5)+' more':'');};
/** Applies the new cut-backs to routes that have already changed. */
export function withCuts(routes,values){return routes.map(r=>{const v=values.get(r.id);if(!v)return r;const next=assignSteel(r,v);checkSteelLength(next,nameOf(r));return next;});}

export function planSteelChange(routes,{routeIds,values,recut=true,hand,uncut,answers,keep}={}){
 const {ids}=checkSteelValues(routeIds,values),before=steelJoints(routes),rows=[...ids].map(id=>before.position.get(id));
 if(rows.some(i=>i===undefined))throw Error([...ids].some(id=>routes.some(r=>r.id===id&&!isSteelRoute(r)))?'Not a steel member: '+[...ids].find(id=>!before.position.has(id)):'A selected steel member no longer exists');
 let changed=before.members.filter(m=>ids.has(m.route.id)).map(m=>{const next=assignSteel(m.route,values),{problems}=recordOf(next);if(problems.length)throw Error(problems.join('; '));return next;});
 if(keep==='TOP')changed=keepTop(before,changed,rows);
 const swap=new Map(changed.map(r=>[r.id,r])),shapes=['section','rollDeg','insertionPoint'].some(k=>Object.hasOwn(values,k));
 let ends={rows:[],values:new Map(),unknown:new Set(),sharp:new Set()};const all=routes.map(r=>swap.get(r.id)??r);
 if(recut&&shapes){
  ends=recutEnds(before,steelJoints(all),endsAround(before,rows),{hand,uncut,answers});
  for(const id of ends.values.keys())if(!swap.has(id))swap.set(id,before.members[before.position.get(id)].route);
  changed=withCuts([...swap.values()],ends.values);
 }
 const after=new Map(changed.map(r=>[r.id,r])),by=kind=>ends.rows.filter(r=>r.kind===kind),route=r=>before.members[before.position.get(r.routeId)].route,warnings=[];
 const kept=by('HAND').filter(r=>!r.set),open=by('UNCUT').filter(r=>!r.set);
 if(kept.length)warnings.push(kept.length+' cut-back'+(kept.length===1?'':'s')+' typed by hand kept: '+listed(kept.map(r=>nameOf(route(r)))));
 if(open.length)warnings.push(open.length+' end'+(open.length===1?' was':'s were')+' never cut back: '+listed(open.map(r=>nameOf(route(r)))));
 const followed=new Set(ends.rows.filter(r=>r.set).map(r=>r.routeId).filter(id=>!ids.has(id)));
 return {routes:changed,removedRouteIds:[],warnings,notes:[ids.size+' member'+(ids.size===1?'':'s')+' changed'+(followed.size?', '+followed.size+' cut again':'')],ends:ends.rows,after,before,ids};
}

/** Top of steel stays: a level beam that is drawn on its centre goes down by half of what the depth gains. The braces that
 *  meet it go along with that end; columns and other beams stay. The numbers of the members that moved are added to rows. */
function keepTop(before,changed,rows){
 const next=new Map(changed.map(r=>[r.id,r])),down=new Map();
 for(const i of [...rows]){
  const m=before.members[i],was=recordOf(m.route),is=recordOf(next.get(m.route.id)),d=((is.section?.D??0)-(was.section?.D??0))/2;if(!isLevel(m.a,m.b)||!d||(is.insertionPoint||'CENTROID')!=='CENTROID'||Math.abs((is.rollDeg||0)%180)>1e-6)continue;
  down.set(2*i,d);down.set(2*i+1,d);
  for(const e of [...before.mates(2*i),...before.mates(2*i+1),...before.guests(i)]){const x=before.members[e>>1];if(!next.has(x.route.id)&&!isPlumb(x.a,x.b)&&!isLevel(x.a,x.b)||down.has(e))down.set(e,Math.max(d,down.get(e)??-Infinity));}
 }
 for(const [e,d] of down){const i=e>>1,m=before.members[i],node=(e&1?m.b:m.a).id,r=next.get(m.route.id)??m.route;next.set(r.id,{...r,nodes:r.nodes.map(n=>n.id===node?{...n,z:n.z-d}:n)});if(!rows.includes(i))rows.push(i);}
 return [...next.values()];
}
const plural=(n,word)=>n===1?word:word==='Brace'?'Braces':word+'s';
/** The rows of the before/after list. */
export function steelChangeRows(plan){
 const {before,ids,after,ends}=plan,rows=[],groups=new Map(),put=(key,seed)=>{if(!groups.has(key))groups.set(key,{...seed,count:0,parts:[]});const g=groups.get(key);g.count++;return g;};
 for(const id of ids){
  const m=before.members[before.position.get(id)],next={...m,route:after.get(id)},was=recordOf(m.route),is=recordOf(next.route),kind=steelKind(m);
  const g=put(['M',kind,was.sectionId,is.sectionId].join('|'),{status:'OK',what:kind,from:was.section?.massKgM??null,to:is.section?.massKgM??null,unit:'kg/m',oldKg:0,newKg:0});
  g.parts.push(id);g.oldKg+=steelMass(m);g.newKg+=steelMass(next);
 }
 for(const g of groups.values()){g.change=g.from===g.to?'same section':(g.from??'?')+' → '+(g.to??'?')+' kg/m';g.effect=Math.round(g.oldKg)+' → '+Math.round(g.newKg)+' kg';rows.push(g);}
 groups.clear();const shorter=new Map(),long=(route,a,b)=>steelBody(a,b,recordOf(route))?.lengthMm??0;
 for(const r of ends)if(r.set&&after.has(r.routeId)&&!shorter.has(r.routeId)){const m=before.members[before.position.get(r.routeId)],now=after.get(r.routeId),n=id=>now.nodes.find(x=>x.id===id);shorter.set(r.routeId,long(m.route,m.a,m.b)-long(now,n(m.a.id),n(m.b.id)));}
 for(const r of ends){
  if(r.kind==='FITS'||r.kind==='FOLLOWS'&&mm(r.next)===mm(r.now))continue;
  const m=before.members[before.position.get(r.routeId)],kind=steelKind(m),where=kind==='Brace'||r.side==='other'?'':' on '+r.side;
  if(r.kind==='FOLLOWS'){const g=put(['F',kind,r.side].join('|'),{status:'OK',what:kind+' end'+where,now:new Set(),next:new Set(),lengths:new Set()});g.parts.push(r.routeId);g.now.add(mm(r.now));g.next.add(mm(r.next));g.lengths.add(mm(shorter.get(r.routeId)));}
  else{const g=put([r.kind,kind,mm(r.now),r.answer].join('|'),{status:'ASK',what:kind+' end'+(r.kind==='HAND'?', cut by hand':', never cut'),change:r.kind==='HAND'?'cut '+mm(r.now)+', calculated '+mm(r.next)+' mm':'calculated '+mm(r.next)+' mm',choices:r.kind==='HAND'?[['KEEP','keep'],['CUT','cut again']]:[['LEAVE','leave'],['CUT','cut back']],answer:r.answer,ends:[]});g.parts.push(r.routeId);g.ends.push(r.routeId+':'+r.key);}
 }
 for(const g of groups.values()){
  if(g.lengths){const [d]=g.lengths,span=s=>{const v=[...s];return v.length===1?String(v[0]):Math.min(...v)+' to '+Math.max(...v);};g.change='cut '+span(g.now)+' → '+span(g.next)+' mm';g.effect=g.lengths.size===1&&d?Math.abs(d)+' mm '+(d>0?'shorter':'longer'):'';for(const k of ['lengths','now','next'])delete g[k];}
  g.parts=[...new Set(g.parts)];rows.push(g);
 }
 return rows.map(({from,to,unit,oldKg,newKg,...r})=>({...r,what:r.count>1&&!/ end/.test(r.what)?plural(r.count,r.what):r.what,...(oldKg===undefined?{}:{oldKg,newKg})}));
}
/** After a move: cut again where a member turned. Without a turn every cut-back still fits. */
export function recutTurned(before,routes,changed){
 const next=new Map(changed.map(r=>[r.id,r])),dir=(a,b)=>{const d=sub(b,a),n=length(d);return {x:d.x/n,y:d.y/n,z:d.z/n};},turned=[];
 for(const r of changed){const i=before.position.get(r.id);if(i===undefined)continue;const m=before.members[i],n=id=>r.nodes.find(x=>x.id===id),d=sub(dir(m.a,m.b),dir(n(m.a.id),n(m.b.id)));if(length(d)>1e-9)turned.push(i);}
 if(!turned.length)return {routes:changed,warnings:[]};
 const all=routes.map(r=>next.get(r.id)??r),{values,rows}=recutEnds(before,steelJoints(all),endsAround(before,turned));
 if(!values.size)return {routes:changed,warnings:[]};
 for(const id of values.keys())if(!next.has(id))next.set(id,before.members[before.position.get(id)].route);
 const kept=rows.filter(r=>r.kind==='HAND').length;
 return {routes:withCuts([...next.values()],values),warnings:kept?[kept+' cut-back'+(kept===1?'':'s')+' typed by hand kept']:[],notes:[values.size+' member'+(values.size===1?'':'s')+' cut again']};
}
