// Move, stretch, set length, rotate, copy, cut back ends and delete for steel. The preview and the applied
// command both use this plan, so what is shown is what is stored.
//  - Members that meet at a joint move together; their far ends stay where they are.
//  - A plumb column gives its height, never its base level: raising a beam lengthens the column.
//    Sideways it moves in one piece and stays plumb, unless COLUMNS is LEAN (then its base holds).
//  - An end carried on the line of another member follows it, and never bends or moves it.
import {STEEL_FIELDS,readSteelMember,steelFrame} from './steel-member.js';
import {assignSteel,checkSteelLength,isSteelRoute} from './steel-member-edit.js';
import {fitMembers} from './steel-end-cuts.js';
import {recutTurned} from './steel-change-plan.js';
import {JOINT_TOLERANCE_MM,createPointIndex,steelJoints,stationOn,isPlumb,isLevel,sub,length} from './steel-joints.js';
import {rotationTransform} from './network-rigid-transform.js';
export const STEEL_EDITS=Object.freeze(['move','stretch','length','rotate','copy','fit','delete']);
export const MAX_STEEL_COPIES=5000;
const EPS=1e-6,finite=p=>p&&[p.x,p.y,p.z].every(Number.isFinite),plus=(p,d)=>({...p,x:p.x+d.x,y:p.y+d.y,z:p.z+d.z}),same=(a,b)=>length(sub(a,b))<=EPS;
export const steelName=route=>route.spec?.custom?.[STEEL_FIELDS.mark]||(route.spec?.custom?.[STEEL_FIELDS.section]||'member')+' '+String(route.id).replace(/^steel:/,'').slice(0,8);
const names=rows=>{const list=[...new Set(rows)];return list.slice(0,5).join(', ')+(list.length>5?' and '+(list.length-5)+' more':'');};
const count=(n,one,many=one+'s')=>n+' '+(n===1?one:many);
const dot=(a,b)=>a.x*b.x+a.y*b.y+a.z*b.z,cross=(a,b)=>({x:a.y*b.z-a.z*b.y,y:a.z*b.x-a.x*b.z,z:a.x*b.y-a.y*b.x});

/** Ends the edit itself moves (seeds) and ends it must leave alone (held). */
function seedEnds(joints,command){
 const {members,position,point}=joints,{operation}=command,seeds=new Map(),held=new Set(),rows=command.routeIds.map(id=>position.get(id));
 const vector=()=>{const d=command.delta;if(!finite(d)||length(d)<=EPS)throw Error('Enter a move that is not zero');return {x:d.x,y:d.y,z:d.z};};
 if(operation==='move'){const d=vector();for(const i of rows){seeds.set(2*i,d);seeds.set(2*i+1,d);}}
 else if(operation==='stretch'){if(!['start','end'].includes(command.end))throw Error('Choose the end to move');const d=vector(),k=command.end==='end'?1:0;for(const i of rows){seeds.set(2*i+k,d);held.add(2*i+1-k);}}
 else if(operation==='length'){
  const n=command.lengthMm;if(!Number.isFinite(n)||n<1)throw Error('Enter a length of at least 1 mm');if(!['start','end'].includes(command.fixedEnd))throw Error('Choose the end that stays');
  const k=command.fixedEnd==='end'?1:0;for(const i of rows){const from=point(2*i+k),to=point(2*i+1-k),v=sub(to,from),f=n/length(v)-1;held.add(2*i+k);if(Math.abs(f*length(v))>EPS)seeds.set(2*i+1-k,{x:v.x*f,y:v.y*f,z:v.z*f});}
  if(!seeds.size)throw Error('The member already has this length');
 }else{
  if(!Number.isFinite(command.angle)||!(Math.abs(command.angle)%360>1e-9))throw Error('Enter a rotation angle');const {point:turn}=rotationTransform(command.pivot,command.axis,command.angle);
  for(const i of rows)for(const e of [2*i,2*i+1])seeds.set(e,sub(turn(point(e)),point(e)));
 }
 return {members,seeds,held};
}

/** Spreads the seeds through the joints. Plan and height parts are kept apart, see the rules above. */
function spread(joints,seeds,{follow,plumbColumns,stretched}){
 const {members,mates,guests,point}=joints,plan=new Map(),height=new Map(),value=e=>({x:plan.get(e)?.x||0,y:plan.get(e)?.y||0,z:height.get(e)||0});
 let queue=[];
 function put(e,{h,v},strict){
  let changed=false;
  if(h){const old=plan.get(e);if(!old){plan.set(e,h);changed=true;}else if(strict&&Math.hypot(old.x-h.x,old.y-h.y)>EPS)conflict(e);}
  if(v!==undefined){const old=height.get(e);if(old===undefined){height.set(e,v);changed=true;}else if(strict&&Math.abs(old-v)>EPS)conflict(e);}
  if(changed)queue.push(e);
 }
 const conflict=e=>{throw Error('The joint at '+steelName(members[e>>1].route)+' would be pulled to two different places. Select all the members that should move, or leave joined members where they are');};
 const settle=strict=>{for(let q=0;q<queue.length;q++){const e=queue[q],i=e>>1,h=plan.get(e),v=height.get(e);for(const m of mates(e))put(m,{h,v},strict);if(h&&plumbColumns&&!stretched.has(i)&&isPlumb(members[i].a,members[i].b))put(e^1,{h},strict);}queue=[];};
 for(const [e,d] of seeds)put(e,{h:{x:d.x,y:d.y},v:d.z},true);
 if(!follow)return value;
 settle(true);
 const ownPlan=new Map(plan),ownHeight=new Map(height);let carried=new Map();
 for(let pass=0;pass<50;pass++){
  const next=new Map(),touched=new Set([...plan.keys(),...height.keys()].map(e=>e>>1));
  for(const i of touched){
   const {a,b}=members[i],da=value(2*i),db=value(2*i+1);if(length(da)<=EPS&&length(db)<=EPS)continue;
   const v=sub(b,a),n=length(v),u={x:v.x/n,y:v.y/n,z:v.z/n},aa=dot(da,u),ab=dot(db,u),slide=Math.abs(aa-ab)<=EPS?aa:0,plumb=isPlumb(a,b),a1=plus(a,da),b1=plus(b,db);
   for(const g of guests(i)){
    const p=point(g),s=stationOn(a,b,p).s,run=n+ab-aa,f=run>EPS?(s+slide-aa)/run:-1;if(f<-EPS||f>1+EPS)continue; // no longer beside the member
    // Along the member the end keeps its place; across it, it stays on the moved line.
    const off=stationOn(a,b,p),keep={x:p.x-a.x-u.x*off.s,y:p.y-a.y-u.y*off.s,z:p.z-a.z-u.z*off.s},q={x:a1.x+(b1.x-a1.x)*f+keep.x,y:a1.y+(b1.y-a1.y)*f+keep.y,z:a1.z+(b1.z-a1.z)*f+keep.z},d=sub(q,p);
    if(length(d)>EPS)next.set(g,{h:{x:d.x,y:d.y},...(plumb&&Math.abs(d.z)<=EPS?{}:{v:d.z})});
   }
  }
  const stable=next.size===carried.size&&[...next].every(([e,d])=>{const o=carried.get(e);return o&&Math.hypot(o.h.x-d.h.x,o.h.y-d.h.y)<=EPS&&Math.abs((o.v||0)-(d.v||0))<=EPS;});
  if(stable)return value;
  carried=next;plan.clear();height.clear();for(const [e,h] of ownPlan)plan.set(e,h);for(const [e,v] of ownHeight)height.set(e,v);queue=[];
  for(const [e,d] of carried)put(e,d,false);settle(false);
 }
 throw Error('The joined members pull against each other. Select all the members that should move, or leave joined members where they are');
}

/** Roll that keeps the section facing the same way when the plumb rule or a rotation would turn it. */
function facingRoll(route,from,to,turn){
 const roll=readSteelMember({...route.spec?.custom,...route.segments[0].properties?.custom}).rollDeg??0,before=steelFrame(from[0],from[1],roll),base=steelFrame(to[0],to[1],0);if(!before||!base)return roll;
 let up;if(turn)up=turn(before.up);else{
  if(isPlumb(...from)===isPlumb(...to))return roll;
  const w=cross(before.axis,base.axis),c=dot(before.axis,base.axis);if(1+c<1e-6)return roll;const p=cross(w,before.up),q=cross(w,p);up={x:before.up.x+p.x+q.x/(1+c),y:before.up.y+p.y+q.y/(1+c),z:before.up.z+p.z+q.z/(1+c)};
 }
 const next=Math.round(Math.atan2(dot(up,base.right),dot(up,base.up))*180/Math.PI*1e6)/1e6;
 return Math.abs(((next-roll)%360+540)%360-180)<1e-5?roll:next||0;
}

function moveMembers(joints,command,connections){
 const {members,point,mates,hostsOf,guests}=joints,{seeds,held}=seedEnds(joints,command),{operation}=command,explicit=new Set([...seeds.keys()].map(e=>e>>1));
 const follow=command.joined!=='STAY',value=spread(joints,seeds,{follow,plumbColumns:command.columns!=='LEAN',stretched:operation==='move'||operation==='rotate'?new Set():explicit});
 for(const e of held)if(length(value(e))>EPS)throw Error('The other end of '+steelName(members[e>>1].route)+' would move too, because the frame joins it to the end you are moving. Leave joined members where they are, or move the members together');
 const turn=operation==='rotate'?rotationTransform(command.pivot,command.axis,command.angle).vector:null,rows=new Map(),moved=new Map(),routes=[],warnings=[],notes=[],rolled=[],sloping=[],leaning=[],reversed=[];
 members.forEach(({route,a,b},i)=>{
  const da=value(2*i),db=value(2*i+1);const turned=turn&&explicit.has(i); // on the axis the ends stay, but the section still turns
  if(!turned&&length(da)<=EPS&&length(db)<=EPS)return;const name=steelName(route);
  for(const [n,d] of [[a,da],[b,db]])if(length(d)>EPS&&(n.fixed||n.locked))throw Error('An end of '+name+' is locked');
  const a1=plus(a,da),b1=plus(b,db);if(length(sub(a1,b1))<1)throw Error(name+' would become shorter than 1 mm');
  let next={...route,nodes:route.nodes.map(n=>n===a?a1:n===b?b1:n)};
  const roll=facingRoll(route,[a,b],[a1,b1],turned?turn:null),old=readSteelMember({...route.spec?.custom,...route.segments[0].properties?.custom}).rollDeg??0;
  checkSteelLength(next,name);
  if(Math.abs(roll-old)>1e-9){next=assignSteel(next,{rollDeg:roll});rolled.push(name);}
  if(!explicit.has(i)){if(isLevel(a,b)&&!isLevel(a1,b1))sloping.push(name);if(isPlumb(a,b)&&!isPlumb(a1,b1))leaning.push(name);}
  if(!turn&&dot(sub(b,a),sub(b1,a1))<0)reversed.push(name);
  rows.set(i,[a1,b1]);moved.set(route.id,route);routes.push(next);
 });
 const at=e=>rows.get(e>>1)?.[e&1]??point(e),opened=new Set(),label=(x,y)=>[steelName(members[x].route),steelName(members[y].route)].sort().join('–');
 for(const i of rows.keys()){
  for(const e of [2*i,2*i+1]){for(const m of mates(e))if(length(sub(at(e),at(m)))>JOINT_TOLERANCE_MM+EPS)opened.add(label(i,m>>1));for(const h of hostsOf(e))if(!carries(at(2*h),at(2*h+1),at(e)))opened.add(label(i,h));}
  for(const g of guests(i))if(!carries(at(2*i),at(2*i+1),at(g)))opened.add(label(i,g>>1));
 }
 if(opened.size)warnings.push(count(opened.size,'joint')+' no longer '+(opened.size===1?'meets':'meet')+': '+names(opened));
 if(sloping.length)warnings.push(count(sloping.length,'level member')+' now '+(sloping.length===1?'slopes':'slope')+': '+names(sloping));
 if(leaning.length)warnings.push(count(leaning.length,'plumb column')+' now '+(leaning.length===1?'leans':'lean')+': '+names(leaning));
 if(reversed.length)warnings.push(count(reversed.length,'member')+' now '+(reversed.length===1?'runs':'run')+' the other way, which changes the hand of channels and angles: '+names(reversed));
 const gaps=(connections||[]).filter(l=>{const ends=[l.a,l.b].map(r=>{const m=members[joints.position.get(r?.routeId)];return m?joints.position.get(r.routeId)*2+(m.b.id===r.nodeId?1:0):null;});const d=ends.map(e=>e===null?{x:0,y:0,z:0}:value(e));return !same(d[0],d[1]);}).length;
 if(gaps)warnings.push(count(gaps,'saved connection')+' to other objects now '+(gaps===1?'has':'have')+' a gap');
 if(rolled.length)notes.push('roll adjusted to keep '+names(rolled)+' facing the same way');
 const joined=routes.length-explicit.size;notes.unshift(count(explicit.size,'member')+(operation==='length'?' set to '+command.lengthMm+' mm':operation==='stretch'?' stretched':operation==='rotate'?' rotated':' moved')+(joined>0?', '+count(joined,'joined member')+' adjusted':''));
 return {routes,removedRouteIds:[],warnings,notes};
}
const carries=(a,b,p)=>{const o=stationOn(a,b,p);return o.off<=JOINT_TOLERANCE_MM+EPS&&o.s>=-JOINT_TOLERANCE_MM&&o.s<=o.n+JOINT_TOLERANCE_MM;};

function copyMembers(joints,command){
 const {members,position}=joints,{delta:d,count:n=1,copyId,newMarks=true}=command;
 if(!finite(d)||length(d)<=EPS)throw Error('Enter a copy distance that is not zero');if(!Number.isInteger(n)||n<1)throw Error('Enter a whole number of copies');if(!copyId)throw Error('Copy identity is missing');
 if(n*command.routeIds.length>MAX_STEEL_COPIES)throw Error('One copy can add at most '+MAX_STEEL_COPIES+' members');
 const index=createPointIndex(),taken=(a,b)=>{const there=new Set(index.at(b));return index.at(a).some(id=>there.has(id));},put=(id,a,b)=>{index.add(a,id);index.add(b,id);},marks=new Map(),routes=[];let skipped=0,dropped=0;
 for(const m of members){put(m.route.id,m.a,m.b);const [,prefix,digits]=/^(.*?)(\d+)$/.exec(m.route.spec?.custom?.[STEEL_FIELDS.mark]||'')||[];if(digits)marks.set(prefix,Math.max(marks.get(prefix)||0,Number(digits)));}
 for(let k=1;k<=n;k++)for(const id of command.routeIds){
  const {route,a,b}=members[position.get(id)],shift={x:d.x*k,y:d.y*k,z:d.z*k},a1=plus(a,shift),b1=plus(b,shift);
  if(taken(a1,b1)){skipped++;continue;}
  const {nativeSource,engineering,...rest}=route,newId='steel:'+copyId+'-'+(routes.length+1);let next={...structuredClone(rest),id:newId};if(engineering)next.engineering=[];if(engineering?.length)dropped+=engineering.length;
  next.nodes=next.nodes.map(x=>x.id===a.id?{...x,...a1}:x.id===b.id?{...x,...b1}:x);if(next.spec?.routeId===route.id)next.spec.routeId=newId;
  const [,prefix,digits]=/^(.*?)(\d+)$/.exec(route.spec?.custom?.[STEEL_FIELDS.mark]||'')||[];
  if(newMarks&&digits){const m=marks.get(prefix)+1;marks.set(prefix,m);next=assignSteel(next,{mark:prefix+String(m).padStart(digits.length,'0')});}
  put(newId,a1,b1);routes.push(next);
 }
 if(!routes.length)throw Error('Every copy would lie on a member that is already there');
 return {routes,removedRouteIds:[],warnings:dropped?[count(dropped,'attached item')+' not copied']:[],notes:[count(routes.length,'member')+' copied',...(skipped?[count(skipped,'copy','copies')+' left out where a member already is']:[])]};
}

function deleteMembers(joints,command){
 const {members,position,mates,hostsOf,guests}=joints,gone=new Set(command.routeIds.map(id=>position.get(id))),loose=new Set();
 for(const i of gone)for(const e of [...mates(2*i),...mates(2*i+1),...guests(i)])if(!gone.has(e>>1)&&!mates(e).some(m=>!gone.has(m>>1))&&!hostsOf(e).some(h=>!gone.has(h)))loose.add(steelName(members[e>>1].route));
 return {routes:[],removedRouteIds:[...command.routeIds],warnings:loose.size?[count(loose.size,'member')+' left with a free end: '+names(loose)]:[],notes:[count(gone.size,'member')+' deleted']};
}

// A brace that turns with the edit gets the cut-back of its new angle, unless its cut was typed by hand.
function recut(routes,joints,command,plan){
 if(command.recut===false||!plan.routes.length)return plan;
 const cut=recutTurned(joints,routes,plan.routes);return {...plan,routes:cut.routes,warnings:[...plan.warnings,...cut.warnings],notes:[...plan.notes,...(cut.notes||[])]};
}
export function planSteelEdit(model,command){
 if(!STEEL_EDITS.includes(command?.operation))throw Error('Unknown steel operation: '+command?.operation);
 const routeIds=[...new Set(command.routeIds||[])];if(!routeIds.length)throw Error('No steel members selected');
 const joints=steelJoints(model.routes);for(const id of routeIds)if(!joints.position.has(id))throw Error((model.routes||[]).some(r=>r.id===id&&!isSteelRoute(r))?'Not a single steel member: '+id:'A selected steel member no longer exists');
 const next={...command,routeIds};return command.operation==='copy'?copyMembers(joints,next):command.operation==='delete'?deleteMembers(joints,next):command.operation==='fit'?fitMembers(joints,next,steelName):recut(model.routes,joints,next,moveMembers(joints,next,model.connections));
}
/** The route list after a plan. Untouched routes keep their identity and order. */
export function applySteelPlan(routes,plan){
 const changed=new Map(plan.routes.map(r=>[r.id,r])),gone=new Set(plan.removedRouteIds),out=[];
 for(const r of routes||[]){if(gone.has(r.id))continue;out.push(changed.get(r.id)??r);changed.delete(r.id);}
 return [...out,...changed.values()];
}
