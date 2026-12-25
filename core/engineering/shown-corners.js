// How a pipe corner is shown. In the model its pipes run on to the corner point, and a corner is no elbow until
// one is placed: lists, checks, PCF and UXML go by that. People expect a bend there, so the views and the files
// for review show one: a curve, with the pipes ending where it starts. The same goes for an elbow that was placed
// but has no dimensions yet, for one whose pipes run on to its corner point, as in some imported files, and for
// two pipes that meet without any part between them, as when each was made from a line of a drawing.
import {componentOutsideDiameter} from './physical-dimensions.js';
import {dnToNps} from './nominal-size.js';
import {isVisualRouteCorner} from './visual-route-corner.js';

const BASIS='ENGINEERING-BEND-BASIS',SHOWN='SHOWN_CURVE',ENDS=['ep1','ep2'];
// A long radius elbow turns with one and a half times its nominal size, and with 38 mm at least (ASME B16.9).
// A pipe keeps at least REST mm between two curves.
const LONG_RADIUS=1.5,INCH=25.4,NEAR=.01,REST=2,INSULATION='INSULATION-THICKNESS';
/** What a curve between two pipes without a corner in the model has from the first of them. */
const FROM_PIPE=['SIZE','SCHEDULE','MATERIAL','PIPING-CLASS','RATING','PIPELINE-REFERENCE','ROUTE_ID','SOURCE'];
/** A corner without an elbow that is not shown as a curve either: its two pipes are all there is to draw. */
export const isBareCorner=c=>isVisualRouteCorner(c)&&c.attributes?.[BASIS]!==SHOWN;
/** A curve that is only shown: the model has no elbow there yet. */
export const isShownCurve=c=>c?.attributes?.[BASIS]===SHOWN;

const finite=p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.y)&&Number.isFinite(p.z),far=end=>end==='ep1'?'ep2':'ep1';
const span=(a,b)=>Math.hypot(b.x-a.x,b.y-a.y,b.z-a.z),near=(a,b)=>span(a,b)<=NEAR;
const toward=(a,b)=>{const l=span(a,b);return {x:(b.x-a.x)/l,y:(b.y-a.y)/l,z:(b.z-a.z)/l};},dot=(a,b)=>a.x*b.x+a.y*b.y+a.z*b.z;
const at=(p,d,s)=>({x:p.x+d.x*s,y:p.y+d.y*s,z:p.z+d.z*s});
const cell=(x,y,z)=>Math.imul(x,73856093)^Math.imul(y,19349663)^Math.imul(z,83492791);
const place=p=>cell(Math.round(p.x),Math.round(p.y),Math.round(p.z));
/** Every cell of 1 mm that the point touches, so that rounding never hides a pipe end from it. */
function places(p){const both=v=>{const a=Math.round(v-NEAR),b=Math.round(v+NEAR);return a===b?[a]:[a,b];},found=[];for(const x of both(p.x))for(const y of both(p.y))for(const z of both(p.z))found.push(cell(x,y,z));return found;}
// An elbow either has two ends of its own, or the pipes around it tell how it is shown.
const placed=c=>Boolean(finite(c.geometry.ep1)&&finite(c.geometry.ep2)&&!isVisualRouteCorner(c)),middleOf=c=>c.geometry.cp||c.geometry.origin;
const isCorner=c=>(c?.type==='ELBOW'||c?.type==='BEND')&&c.geometry&&(placed(c)?finite(c.geometry.cp):finite(middleOf(c)));
// Where one of these lies on the point, the model does have a part between the pipes, a tee without dimensions for instance.
const isFitting=c=>/\bTEE\b|OLET|VALVE|FLANGE|REDUCER|GASKET|WELD|COUPLING|UNION|CROSS/.test(c?.type)&&finite(c.geometry&&middleOf(c));
const isRun=c=>c?.type==='PIPE'&&finite(c.geometry?.ep1)&&finite(c.geometry.ep2)&&!near(c.geometry.ep1,c.geometry.ep2);
// Two corners can lie on one point: an elbow of a file, and the corner of the run that was joined there. Only one is shown.
const rank=c=>placed(c)?2:isVisualRouteCorner(c)?0:1,lead=spot=>spot.corners.length?spot.corners.reduce((a,b)=>b.rank>a.rank||b.rank===a.rank&&b.c.id<a.c.id?b:a):spot.meeting;
const isPlainPipe=c=>!c.geometry.equipmentJoint&&!c.geometry.equipmentJoints;
const wall=c=>Number(c.geometry.wallThicknessMm??c.attributes?.wallThicknessMm)||0;
const section=c=>{const od=componentOutsideDiameter(c),t=wall(c);return {...(od===null?{}:{odMm:od}),...(t>0?{wallThicknessMm:t}:{})};};
// Without an outside diameter a pipe is drawn with its bore, and without that with 25 mm.
const width=c=>componentOutsideDiameter(c)??Math.max(Number(c.geometry.bore)||25,16),nominal=c=>{const dn=Number(c.geometry.bore);return Math.max(INCH,dn>0?(dnToNps(dn)??dn/INCH)*INCH:width(c));};
const round=v=>Math.round(v*1000)/1000;
const same=(a,b)=>a===b||Boolean(a&&b)&&ENDS.every(e=>span(a.geometry[e],b.geometry[e])<1e-6)&&a.geometry.odMm===b.geometry.odMm&&a.geometry.wallThicknessMm===b.geometry.wallThicknessMm&&a.attributes?.[INSULATION]===b.attributes?.[INSULATION];
/** Stands for the corner of two pipes that meet without any part between them. A click on its curve means the first pipe. */
const meetingOf=legs=>{const [{p:{c}}]=legs;return {id:'corner:'+legs.map(l=>l.p.c.id+':'+l.end).join('|'),type:'ELBOW',geometry:{},attributes:{...Object.fromEntries(FROM_PIPE.filter(k=>c.attributes?.[k]!==undefined).map(k=>[k,c.attributes[k]])),[BASIS]:'VISUAL_CORNER_ONLY'},metadata:{cornerOf:c.id}};};

export class ShownCorners{
 constructor(){this.clear();}
 // A spot is a point where pipes end, or a corner or fitting lies: {at, ends:[{p,end}], corners:[k], fittings, meeting:k or null}.
 // spots: cell to spots; pipes: id to {c, ep1:spot, ep2:spot, shown}; corners: id to {c, at, spot, shown, ...}; fittings: id to spot.
 clear(){this.spots=new Map();this.pipes=new Map();this.corners=new Map();this.fittings=new Map();}
 /** The part as it is shown: the part itself, or a copy of it with other ends. */
 shown(c){const x=this.corners.get(c.id)||this.pipes.get(c.id);return x?.c===c&&x.shown||c;}
 /** The curves between two pipes where the model has no corner. They are shown besides its parts. */
 extra(){const found=[];for(const p of this.pipes.values())for(const e of ENDS){const {meeting:k}=p[e];if(k?.shown&&k.legs[0].p===p)found.push(k.shown);}return found;}
 /** The curves of that kind which belong to these pipes. */
 along(ids){return ids.flatMap(id=>{const p=this.pipes.get(id);return p?ENDS.map(e=>p[e].meeting).filter(k=>k?.shown&&k.c.metadata.cornerOf===id).map(k=>k.c.id):[];});}

 /** Takes the whole model. */
 load(components=[]){
  this.clear();const spots=new Set();for(const c of components)for(const s of this._put(c))spots.add(s);
  this._shape(spots);return this;
 }
 /**
  * Takes a change of the model.
  * @param {{added?:Object[],updated?:Object[],removedIds?:string[]}} diff
  * @returns {{redraw:Object[],gone:string[]}} parts outside the change that look different now, with the curves
  *  between two pipes among them, and the ids of such curves that are no longer there
  */
 change({added=[],updated=[],removedIds=[]}={}){
  const fresh=[...updated,...added].filter(Boolean),own=new Set(removedIds),changed=new Set();for(const c of fresh)own.add(c.id);
  for(const id of own)for(const s of this._takeOut(id))changed.add(s);
  for(const c of fresh)for(const s of this._put(c))changed.add(s);
  // What a corner takes of a pipe also depends on the corner at the other end of that pipe.
  const spots=new Set(changed),before=new Map(),curves=[new Map(),new Map()];for(const s of changed)for(const {p} of s.ends)for(const e of ENDS)spots.add(p[e]);
  const list=i=>{for(const {meeting:k} of spots)if(k?.shown)curves[i].set(k.c.id,k.shown);};
  for(const s of spots)for(const x of [...s.corners,...s.ends.map(e=>e.p)])before.set(x,x.shown);
  list(0);this._shape(spots);list(1);
  for(const s of changed)if(!s.ends.length&&!s.corners.length&&!s.fittings)for(const key of places(s.at)){const rest=(this.spots.get(key)||[]).filter(x=>x!==s);if(rest.length)this.spots.set(key,rest);else this.spots.delete(key);}
  const [old,now]=curves;
  return {redraw:[...[...before].filter(([x,was])=>!own.has(x.c.id)&&!same(was,x.shown)).map(([x])=>x.c),...[...now].filter(([id,c])=>!same(old.get(id),c)).map(([,c])=>c)],gone:[...old.keys()].filter(id=>!now.has(id))};
 }

 /** The spot at this point, a new one if there is none yet. */
 _spot(p){
  for(const s of this.spots.get(place(p))||[])if(near(s.at,p))return s;
  const s={at:p,ends:[],corners:[],fittings:0,meeting:null};for(const key of places(p)){const all=this.spots.get(key);if(all)all.push(s);else this.spots.set(key,[s]);}return s;
 }
 /** Notes a part, if it is a pipe, a corner or a fitting, and gives its spots. */
 _put(c){
  if([this.pipes,this.corners,this.fittings].some(m=>m.has(c?.id)))this._takeOut(c.id); // the same id twice in a file
  if(isCorner(c)){const k={c,at:middleOf(c),spot:this._spot(middleOf(c)),rank:rank(c),placed:placed(c),want:0,legs:null,cuts:null,shown:null};k.spot.corners.push(k);this.corners.set(c.id,k);return [k.spot];}
  if(isFitting(c)){const s=this._spot(middleOf(c));s.fittings++;this.fittings.set(c.id,s);return [s];}
  if(!isRun(c))return [];
  const p={c,shown:null};for(const end of ENDS){p[end]=this._spot(c.geometry[end]);p[end].ends.push({p,end});}this.pipes.set(c.id,p);return [p.ep1,p.ep2];
 }
 _takeOut(id){
  const k=this.corners.get(id),p=this.pipes.get(id),f=this.fittings.get(id);for(const m of [this.corners,this.pipes,this.fittings])m.delete(id);if(f)f.fittings--;
  if(k)k.spot.corners=k.spot.corners.filter(x=>x!==k);if(p)for(const e of ENDS)p[e].ends=p[e].ends.filter(x=>x.p!==p);
  return [...(k?[k.spot]:[]),...(p?[p.ep1,p.ep2]:[]),...(f?[f]:[])];
 }
 /** How much of its pipes the corner at a spot takes if they are long enough. */
 _measure(s){
  for(const k of s.corners){k.want=0;k.legs=null;}s.meeting=null;
  if(!s.ends.length||s.ends.length>2)return; // with a third pipe it is a branch, not a bend
  // The curve starts at the pipe with the lower id, whatever came first.
  const ends=s.ends.length>1&&s.ends[1].p.c.id<s.ends[0].p.c.id?[s.ends[1],s.ends[0]]:s.ends,k=lead(s),middle=k?k.at:ends[0].p.c.geometry[ends[0].end];
  const legs=ends.map(({p,end})=>({p,end,length:span(p.c.geometry.ep1,p.c.geometry.ep2),along:toward(middle,p.c.geometry[far(end)])}));
  if(k?.placed){
   // An elbow has its own ends. They cut the pipes that run through them.
   const ports=ENDS.map(e=>k.c.geometry[e]).filter(q=>!near(q,k.at));
   for(const leg of legs){leg.port=ports.find(q=>dot(toward(k.at,q),leg.along)>1-1e-6);leg.cut=leg.port?span(k.at,leg.port):0;}
   k.legs=legs;return;
  }
  if(legs.length!==2||!k&&s.fittings||legs.some(l=>!isPlainPipe(l.p.c)))return;
  const turn=Math.PI-Math.acos(Math.max(-1,Math.min(1,dot(legs[0].along,legs[1].along))));if(turn<.01||turn>3.1)return;
  const start=k?.c.geometry.ep1;if(finite(start)&&!near(start,k.at)&&dot(legs[1].along,toward(k.at,start))>dot(legs[0].along,toward(k.at,start)))legs.reverse(); // or where the corner says so
  const [a,b]=legs.map(l=>l.p.c);if(!k&&Math.abs(width(a)-width(b))>1)return; // pipes of two sizes do not bend into each other by themselves
  const x=k||(s.meeting={c:meetingOf(legs),at:middle,rank:-1,placed:false,cuts:null,shown:null}),given=Number(isVisualRouteCorner(x.c)?x.c.metadata?.source?.bendRadiusMm:x.c.geometry.bendRadiusMm);
  x.legs=legs;x.pipe=width(b)<width(a)?b:a;x.turn=turn;x.half=Math.tan(turn/2);x.want=(given>0?given:LONG_RADIUS*nominal(x.pipe))*x.half;
 }
 /** What a corner may take of a leg. Two corners share a leg that is too short for both. */
 _room(k,{p,end,length}){
  const next=lead(p[far(end)]),free=length-REST;if(!next?.legs)return free;
  if(next.placed)return free-(next.legs.find(l=>l.p===p)?.cut||0);
  return k.want+next.want<=free?free:free*k.want/(k.want+next.want);
 }
 _shape(spots){
  const pipes=new Set();for(const s of spots)this._measure(s);
  for(const s of spots){
   for(const k of s.corners){k.shown=null;k.cuts=null;}for(const {p} of s.ends)pipes.add(p);
   const k=lead(s);if(k?.legs)(k.placed?this._elbow:this._curve).call(this,k);
  }
  for(const p of pipes){
   const g=p.c.geometry;let [ep1,ep2]=ENDS.map(e=>lead(p[e])?.cuts?.get(p)||g[e]);
   if(ep1===g.ep1&&ep2===g.ep2){p.shown=null;continue;}
   // Two elbows of a file can overlap on a short pipe. What is left of it lies inside them.
   const along=toward(g.ep1,g.ep2),middle={x:(ep1.x+ep2.x)/2,y:(ep1.y+ep2.y)/2,z:(ep1.z+ep2.z)/2};
   if(dot({x:ep2.x-ep1.x,y:ep2.y-ep1.y,z:ep2.z-ep1.z},along)<REST*.99)[ep1,ep2]=[at(middle,along,-REST/2),at(middle,along,REST/2)];
   p.shown={...p.c,geometry:{...g,ep1,ep2,origin:middle}};
  }
 }
 _elbow(k){
  k.cuts=new Map(k.legs.filter(l=>l.cut&&l.length>l.cut&&isPlainPipe(l.p.c)).map(l=>[l.p,l.port]));
  // Such an elbow often comes without an outside diameter. Its pipe has one.
  const {c}=k,pipe=k.legs.find(l=>l.port&&(!c.geometry.bore||l.p.c.geometry.bore===c.geometry.bore))?.p.c;
  if(pipe&&componentOutsideDiameter(c)===null&&componentOutsideDiameter(pipe)!==null)k.shown={...c,geometry:{...c.geometry,...section(pipe)}};
 }
 _curve(k){
  const cut=Math.min(k.want,...k.legs.map(l=>this._room(k,l))),radius=cut/k.half;if(!(radius>width(k.pipe)*.55))return; // too short to bend
  const [ep1,ep2]=k.legs.map(l=>at(k.at,l.along,cut)),{odMm,wallThicknessMm,...rest}=k.c.geometry,mm=round(radius);k.cuts=new Map([[k.legs[0].p,ep1],[k.legs[1].p,ep2]]);
  k.shown={...k.c,derived:undefined,geometry:{...rest,origin:k.at,ep1,ep2,cp:k.at,bore:k.pipe.geometry.bore,...section(k.pipe),bendRadiusMm:mm},
   attributes:{...k.c.attributes,[INSULATION]:k.pipe.attributes?.[INSULATION],[BASIS]:SHOWN,ANGLE:String(round(k.turn*180/Math.PI)),'BEND-RADIUS-MM':String(mm),NOTE:'Shown as a bend of '+mm+' mm radius. '+(isVisualRouteCorner(k.c)?'The model has no elbow here yet.':'The elbow has no dimensions yet.')}};
 }
}
/**
 * The parts of a whole model for a file that people look at. A corner that stays sharp is no part: its two pipes
 * are all there is. A pipe that ends at a curve also tells its length to the corner, as the lists give it.
 */
export function shownParts(components){
 const corners=new ShownCorners().load(components),extra=corners.extra();if(!corners.corners.size&&!extra.length)return components;
 return [...components.filter(Boolean).map(c=>{
  const s=corners.shown(c);if(s===c||c.type!=='PIPE')return s;
  return {...s,attributes:{...s.attributes,'LENGTH-TO-CORNER-MM':Math.round(span(c.geometry.ep1,c.geometry.ep2)*10)/10}};
 }).filter(c=>!isBareCorner(c)),...extra];
}
