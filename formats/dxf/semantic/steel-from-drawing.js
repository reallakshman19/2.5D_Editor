// Reads selected drawing objects as steel members. The drawing is only read: the result is an
// independent engineering copy, and every object that is left out is reported with a reason.
import {nativePipingGeometry} from './native-piping-geometry.js';
import {STEEL_MEMBER,createSteelMemberRoute,STEEL_FIELDS} from '../../../core/engineering/steel-member.js';
export const MAX_STEEL_MEMBERS=5000;
/** How sheet axes become model axes. `right` is where the sheet's right-hand direction points. */
export const STEEL_SHEETS=Object.freeze([
 {id:'PLAN',label:'Plan at one level',offset:'Level of the lines (mm)'},
 {id:'ELEV+X',label:'Frame elevation, right = +X (east)',right:'x',sign:1,offset:'Frame position Y (mm)'},
 {id:'ELEV-X',label:'Frame elevation, right = −X (west)',right:'x',sign:-1,offset:'Frame position Y (mm)'},
 {id:'ELEV+Y',label:'Frame elevation, right = +Y (north)',right:'y',sign:1,offset:'Frame position X (mm)'},
 {id:'ELEV-Y',label:'Frame elevation, right = −Y (south)',right:'y',sign:-1,offset:'Frame position X (mm)'},
 {id:'MODEL',label:'Drawing is already 3D (use its XYZ)'},
].map(Object.freeze));
const MIN_LENGTH_MM=1,finite=p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.y)&&Number.isFinite(p.z??0),xyz=p=>({x:p.x,y:p.y,z:p.z??0});
const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z),tidy=v=>Math.round(v*1e6)/1e6;
const tilted=e=>{const n=e.geometry?.extrusion;return Boolean(n&&(n.x||n.y||n.z!==1));};
const pointAt={POINT:g=>g.point??g.position,CIRCLE:g=>g.center,INSERT:g=>g.insertionPoint??g.point};

/** Straight legs and column points of a selection, in drawing units. */
export function readSteelSources(entities){
 const legs=[],points=[],skipped=new Map(),skip=(reason,n=1)=>skipped.set(reason,(skipped.get(reason)||0)+n);
 for(const entity of entities||[]){
  if(!entity||entity.state?.deleted)continue;
  const type=String(entity.type||'').toUpperCase();
  if(entity.space==='paper'){skip('on a paper layout, not in the model');continue;}
  if(pointAt[type]){const p=pointAt[type](entity.geometry||{});if(!finite(p)||type!=='POINT'&&tilted(entity))skip('position cannot be read');else points.push({entity,point:xyz(p)});continue;}
  if(!['LINE','POLYLINE','LWPOLYLINE'].includes(type)){skip('object of type '+(type||'unknown')+' (cannot be a member)');continue;}
  const native=nativePipingGeometry(entity);
  if(native?.kind!=='centreline'){skip('line geometry cannot be read');continue;}
  if(native.curved){skip('polyline with curved legs');continue;}
  const v=native.vertices.map(xyz),count=v.length-(native.closed?0:1);
  for(let i=0;i<count;i++)legs.push({entity,leg:i,a:v[i],b:v[(i+1)%v.length]});
 }
 return {legs,points,skipped};
}

/** The one elevation shared by everything read, in drawing units; null when there is none. */
export function commonDrawingZ({legs,points}){
 const zs=[...legs.flatMap(l=>[l.a.z,l.b.z]),...points.map(p=>p.point.z)];
 return zs.length&&zs.every(z=>Math.abs(z-zs[0])<1e-8)?zs[0]:null;
}

function placement(options){
 const sheet=STEEL_SHEETS.find(s=>s.id===options.sheet),k=options.mmPerUnit,ox=options.originX??0,oy=options.originY??0,offset=options.offsetMm;
 if(!sheet)throw Error('Choose what the drawing shows');
 if(!(Number.isFinite(k)&&k>0))throw Error('Enter the millimetres per drawing unit');
 if(!Number.isFinite(ox)||!Number.isFinite(oy))throw Error('Enter the drawing origin as numbers');
 if(sheet.offset&&!Number.isFinite(offset))throw Error('Enter a number for: '+sheet.offset);
 const at=(x,y,z)=>({x:tidy(x),y:tidy(y),z:tidy(z)});
 const place=p=>{const u=(p.x-ox)*k,v=(p.y-oy)*k;return sheet.id==='PLAN'?at(u,v,offset):sheet.id==='MODEL'?at(u,v,p.z*k):sheet.right==='x'?at(u*sheet.sign,offset,v):at(offset,u*sheet.sign,v);};
 return {sheet,place,key:sheet.id+'@'+[offset??'',ox,oy].join(',')};
}
// End points to 0.01 mm, in either direction: the test for "the same member is already there".
const placeKey=(a,b)=>[a,b].map(p=>[p.x,p.y,p.z].map(v=>Math.round(v*100)).join(',')).sort().join('|');
const steelEnds=route=>{const s=route.segments?.length===1&&route.segments[0].kind===STEEL_MEMBER?route.segments[0]:null,n=id=>route.nodes.find(x=>x.id===id),a=s&&n(s.from),b=s&&n(s.to);return a&&b?[a,b]:null;};
const sourceKey=s=>JSON.stringify([s.documentId,s.cadEntityId,s.legIndex,s.placement]);

/** First free number for marks such as B1, B2, from the marks already in the model. */
export function nextSteelMark(routes,prefix){
 let last=0;for(const r of routes||[]){const m=r.spec?.custom?.[STEEL_FIELDS.mark];if(typeof m==='string'&&m.startsWith(prefix)&&/^\d+$/.test(m.slice(prefix.length)))last=Math.max(last,Number(m.slice(prefix.length)));}
 return last+1;
}

/**
 * Members from drawing objects. `use` is 'LINES' (one member per straight leg) or 'COLUMNS'
 * (one plumb member per point, circle centre or block insertion point, bottom to top).
 */
export function planSteelFromDrawing(entities,options){
 const {use,documentId,revision,sourceName,existing=[],what='steel member'}=options,read=readSteelSources(entities),{sheet,place,key}=placement({...options,...(use==='COLUMNS'?{offsetMm:options.bottomMm}:{})});
 const skipped=new Map(),skip=reason=>skipped.set(reason,(skipped.get(reason)||0)+1),members=[];
 const there=new Set(),converted=new Set();
 for(const r of existing){const ends=steelEnds(r);if(!ends)continue;there.add(placeKey(...ends));if(r.nativeSource)converted.add(sourceKey(r.nativeSource));}
 const drawn=new Set(),add=(start,end,entity,legIndex)=>{
  const nativeSource={documentId,sourceRevision:revision,sourceName:sourceName??null,cadEntityId:entity.id,handle:entity.handle??null,rawType:entity.type,mmPerSourceUnit:options.mmPerUnit,copyOnly:true,legIndex,placement:key};
  const k=placeKey(start,end);
  if(!(dist(start,end)>=MIN_LENGTH_MM))return skip('shorter than '+MIN_LENGTH_MM+' mm');
  if(there.has(k)||converted.has(sourceKey(nativeSource)))return skip('already a '+what);
  if(drawn.has(k))return skip('drawn twice at the same place');
  drawn.add(k);members.push({start,end,nativeSource});
 };
 if(use==='COLUMNS'){
  if(sheet.id!=='PLAN')throw Error('Columns from points need a plan drawing');
  if(!Number.isFinite(options.topMm))throw Error('Enter the top level of the columns');
  if(!(options.topMm-options.bottomMm>=MIN_LENGTH_MM))throw Error('The top level must be above the bottom level');
  for(const {entity,point} of read.points){const p=place(point);add(p,{...p,z:tidy(options.topMm)},entity,0);}
 }else if(use==='LINES'){
  for(const [reason,n] of read.skipped)skipped.set(reason,n);
  for(const {entity,leg,a,b} of read.legs){
   if(sheet.id!=='MODEL'&&Math.abs(a.z-b.z)>1e-8){skip('slopes in the drawing; use its XYZ instead');continue;}
   add(place(a),place(b),entity,leg);
  }
 }else throw Error('Choose lines or column points');
 if(members.length>MAX_STEEL_MEMBERS)throw Error(members.length+' members selected; convert at most '+MAX_STEEL_MEMBERS+' at a time');
 return {members,skipped,lengthMm:members.reduce((n,m)=>n+dist(m.start,m.end),0)};
}

export function steelRoutesFromPlan(plan,{section,grade,rollDeg,insertionPoint,markPrefix='',existing=[],newId}){
 let n=markPrefix?nextSteelMark(existing,markPrefix):0;
 return plan.members.map(m=>({...createSteelMemberRoute({id:newId(),section,start:m.start,end:m.end,grade,rollDeg,insertionPoint,mark:markPrefix?markPrefix+n++:undefined}),nativeSource:m.nativeSource}));
}
