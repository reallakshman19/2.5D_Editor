// Square end cut-backs: how far the steel stops short of the joint, worked out from the real sections.
//  - An end carried on the line of another member is cut to the face of that member.
//  - Where ends meet, the plumb member runs through; a level member is cut to it, and a sloping one to both.
//  - Two members of the same kind that meet with neither running through are left for the user to decide.
//  - Steel and cable tray are not cut to each other.
// "Face" is the first contact: a beam that fits between column flanges runs up to the web.
import {steelFrame} from './steel-member.js';
import {assignSteel,checkSteelLength,isTrayRoute,recordOf} from './steel-member-edit.js';
import {placedSteelOutline} from './steel-section-outline.js';
import {isPlumb,isLevel} from './steel-joints.js';
const MIN_ANGLE=Math.sin(10*Math.PI/180),STRAIGHT=Math.sin(1*Math.PI/180),SKIN=.02; // mm
const dot=(a,b)=>a.x*b.x+a.y*b.y+a.z*b.z,cross=(a,b)=>({x:a.y*b.z-a.z*b.y,y:a.z*b.x-a.x*b.z,z:a.x*b.y-a.y*b.x});
const rank=m=>isPlumb(m.a,m.b)?0:isLevel(m.a,m.b)?1:2;
/** Largest s at which two edges touch, where each is a pair of [s,t] points and the guest edge moves along s. */
function touch([h1,h2],[g1,g2]){
 // Host less guest is a parallelogram; its largest s at t = 0 lies on one of its sides.
 const p=[[h1,g1],[h1,g2],[h2,g2],[h2,g1]].map(([h,g])=>[h[0]-g[0],h[1]-g[1]]);let best=-Infinity;
 for(let i=0;i<4;i++){const [s1,t1]=p[i],[s2,t2]=p[(i+1)%4];if(Math.abs(t1)<1e-9)best=Math.max(best,s1);else if(t1<0!==t2<0&&Math.abs(t2)>=1e-9)best=Math.max(best,s1+(s2-s1)*t1/(t1-t2));}
 return best;
}
const known=new Map();
const edges=points=>points.map((p,i)=>[p,points[(i+1)%points.length]]);
/**
 * Distance from the joint, along the guest, to the square cut that just clears the host; negative when the
 * member line already starts clear of it, and undefined when they do not touch.
 * Both are seen along the host, so the host is its section outline and the guest a moving outline.
 */
export function steelFaceDistance(guest,host,atEnd){
 const f=guest.frame,h=host.frame,into=atEnd?{x:-f.axis.x,y:-f.axis.y,z:-f.axis.z}:f.axis,sine=Math.hypot(...Object.values(cross(into,h.axis)));
 if(sine<MIN_ANGLE)return {straight:sine<STRAIGHT};
 const seen=v=>[dot(v,h.right),dot(v,h.up)],run=seen(into),u=[run[0]/sine,run[1]/sine],st=([x,y])=>[x*u[0]+y*u[1],y*u[0]-x*u[1]];
 const right=seen(f.right),up=seen(f.up),wide=guest.outline.outer.map(([x,y])=>st([right[0]*x+up[0]*y,right[1]*x+up[1]*y])),sides=wide.map(p=>p[1]),low=Math.min(...sides),high=Math.max(...sides);
 // A member that only lies against the other, such as a purlin on a beam, is not cut: its sides are drawn in by a hair.
 const inset=1-2*SKIN/(high-low),shape=wide.map(([s,t])=>[s,(low+high)/2+(t-(low+high)/2)*inset]);
 // The host may be off its own line by up to the joint tolerance, so its position is taken from the joint.
 const line=st(seen({x:host.at.x-guest.at.x,y:host.at.y-guest.at.y,z:host.at.z-guest.at.z})),face=host.outline.outer.map(p=>{const q=st(p);return [q[0]+line[0],q[1]+line[1]];});
 // A frame repeats a few joints many times over, so the result is kept for the same two sections in the same position.
 const key=guest.key&&host.key?[guest.key,host.key,...u,...wide.flat(),...line].map(v=>typeof v==='number'?Math.round(v*1e6)/1e6:v).join('|'):null;if(key&&known.has(key))return {distance:known.get(key)/sine};
 let best=-Infinity;const moving=edges(shape);for(const h of edges(face))for(const g of moving)best=Math.max(best,touch(h,g));
 if(best===-Infinity)return {straight:true};
 if(key){if(known.size>=5000)known.clear();known.set(key,best);}return {distance:best/sine};
}

/**
 * The calculated cut-back of any end, with the members it could not be worked out for.
 * `side` says what the end meets: 'flange', 'web' or 'other'.
 */
export function steelEndCuts(joints,{clearanceMm=0}={}){
 const {members,point,mates,hostsOf}=joints,unknown=new Set(),open=new Set(),sharp=new Set();
 const cache=new Map(),solid=i=>{if(!cache.has(i)){const m=members[i],r=recordOf(m.route),frame=steelFrame(m.a,m.b,r.rollDeg??0);cache.set(i,r.problems.length||!frame?null:{frame,at:m.a,key:r.sectionId?r.sectionId+' '+(r.insertionPoint??''):null,shape:r.section.shape,outline:placedSteelOutline(r.section,r.insertionPoint)});}return cache.get(i);};
 /** The members that this end is cut to. */
 function hosts(e){
  const i=e>>1,mine=rank(members[i]),tray=isTrayRoute(members[i].route),alike=j=>isTrayRoute(members[j].route)===tray,meeting=mates(e).map(x=>x>>1).filter(alike);
  return {meeting,mine,through:new Set([...hostsOf(e).filter(alike),...meeting.filter(j=>rank(members[j])<mine)])};
 }
 const sideOf=(guest,host)=>{if(host.shape!=='I')return 'other';const d=guest.frame.axis;return Math.abs(dot(d,host.frame.up))>=Math.abs(dot(d,host.frame.right))?'flange':'web';};
 function cutAt(e){
  const i=e>>1,{meeting,mine,through}=hosts(e);let far=-Infinity,side='other';
  if(!through.size){const me=solid(i);if(me&&meeting.some(j=>{const o=solid(j);return o&&rank(members[j])===mine&&Math.hypot(...Object.values(cross(me.frame.axis,o.frame.axis)))>=STRAIGHT;}))open.add(i);return null;}
  for(const j of through){
   const g=solid(i),h=solid(j);if(!g||!h){unknown.add(g?j:i);continue;}
   const r=steelFaceDistance({...g,at:point(e)},h,Boolean(e&1));
   if(r.distance===undefined){if(!r.straight)sharp.add(i);continue;}
   if(r.distance>far){far=r.distance;side=sideOf(g,h);}
  }
  return far===-Infinity?null:{mm:Math.round(Math.max(0,far+clearanceMm)*1000)/1000,side};
 }
 return {cutAt,hosts:e=>hosts(e).through,unknown,open,sharp};
}

export function fitMembers(joints,command,nameOf){
 const {members,position}=joints,clearance=command.clearanceMm??0,remove=command.cuts==='NONE';
 if(!remove&&!(Number.isFinite(clearance)&&clearance>=0))throw Error('Enter a clearance of 0 mm or more');
 const routes=[],{cutAt,unknown,open,sharp}=steelEndCuts(joints,{clearanceMm:clearance});let ends=0;
 for(const id of command.routeIds){
  const i=position.get(id),{route}=members[i],now=recordOf(route),values={};
  for(const [key,e] of [['cutStartMm',2*i],['cutEndMm',2*i+1]]){const v=remove?0:cutAt(e)?.mm??null;if(v===null)continue;if(!remove)ends++;if(Math.abs(v-now[key])>5e-4)values[key]=v;}
  if(!Object.keys(values).length)continue;
  const next=assignSteel(route,values);checkSteelLength(next,nameOf(route));routes.push(next);
 }
 const list=set=>{const n=[...new Set([...set].map(i=>nameOf(members[i].route)))];return n.slice(0,5).join(', ')+(n.length>5?' and '+(n.length-5)+' more':'');},warnings=[],s=n=>n===1?'':'s';
 if(unknown.size)warnings.push('Not fitted to members without a catalogue section: '+list(unknown));
 if(sharp.size)warnings.push('Not fitted where members meet at less than 10 degrees: '+list(sharp));
 if(open.size)warnings.push('Left as drawn where no member runs through, enter these cut-backs by hand: '+list(open));
 if(!routes.length)throw Error([remove?'These members have no cut-backs':ends?'The ends already fit':'No end here runs into a member that passes through',...warnings].join('; '));
 return {routes,removedRouteIds:[],warnings,notes:[remove?'cut-backs removed from '+routes.length+' member'+s(routes.length):'ends cut back on '+routes.length+' member'+s(routes.length)]};
}
