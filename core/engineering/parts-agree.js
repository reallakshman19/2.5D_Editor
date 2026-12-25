// Do the parts agree? Looks at every joint, corner, support and steel end of the lines, also in older projects.
// It only reads. Each finding names its parts and says in words what differs:
//   SIZE, WALL, RATING  the two sides of a joint        GAP, LENGTH  what is drawn against the catalogue length
//   CORNER, BRANCH      a turn without elbow, a branch without tee or outlet
//   SUPPORT             made for another size           CUT          a beam end that does not suit what it sits on
import {partNetwork,partRef,elbowTangent} from './part-change-geometry.js';
import {effectivePipeSpecification} from './connected-pipe-specification.js';
import {resolvePipeSection} from './pipe-section.js';
import {nominalDn} from './nominal-size.js';
import {partName,kindName} from './part-names.js';
import {isSteelRoute,recordOf} from './steel-member-edit.js';
import {steelJoints} from './steel-joints.js';
import {steelEndCuts} from './steel-end-cuts.js';
const isPipe=s=>!s.kind||s.kind==='PIPE',sub=(a,b)=>({x:a.x-b.x,y:a.y-b.y,z:a.z-b.z}),mag=v=>Math.hypot(v.x,v.y,v.z),dot=(a,b)=>a.x*b.x+a.y*b.y+a.z*b.z,mm=v=>Math.round(v*10)/10,present=v=>v!==null&&v!==undefined&&v!=='';
const dn=v=>{const n=nominalDn(v);return n===null?'':String(n);},bare=v=>String(v??'').trim().toUpperCase().replace(/^(CL(ASS)?|SCH(EDULE)?)\s*/,'').replace(/#$/,'');
/** Pipes and catalogue parts of one nominal size list slightly different diameters: 168.275 and 168.3, 47.6 and 48.3. */
export const SAME_OD_MM=1;
export const STEEL_CUT_TOLERANCE_MM=.1;
const wallOf=(size,schedule,given)=>given>0?given:present(schedule)&&size?resolvePipeSection({size,schedule})?.wallThicknessMm??null:null;
/** What a fitting offers at one of its ends. */
function endOf(piece,i){
 const isSet=/SET$/.test(piece.type),e=isSet?i===0||piece.type==='BLIND_SET'?piece.rows[0]:piece.rows.at(-1):piece.record,p=e.payload||{};
 if(piece.type==='TEE'&&i===2)return {size:dn(p.branchSize||p.size),od:p.branchOdMm,schedule:p.schedule,wall:p.branchWallThicknessMm};
 if(piece.type==='REDUCER')return i===0?{size:dn(p.size),od:p.odMm,schedule:p.schedule,wall:p.wallThicknessMm}:{size:dn(p.branchSize),od:p.reducerSmallOdMm,schedule:p.smallSchedule||p.schedule,wall:p.reducerSmallWallThicknessMm};
 if(piece.type==='OLET')return {size:dn(p.branchSize||p.size)};
 const welded=['ELBOW','TEE'].includes(piece.type)||e.type==='CAP';
 return {size:dn(p.size),od:welded?p.odMm:null,...(welded?{schedule:p.schedule,wall:p.wallThicknessMm}:{}),...(['FLANGE','VALVE','GASKET','LINE_BLANK'].includes(e.type)?{rating:bare(p.rating),facing:bare(p.facing),kind:e.type}:{})};
}
function compare(a,b){
 if(a.size&&b.size&&a.size!==b.size)return ['SIZE','DN '+a.size,'DN '+b.size];
 if(a.od>0&&b.od>0&&Math.abs(a.od-b.od)>(a.size&&b.size?SAME_OD_MM:.51))return ['SIZE',mm(a.od)+' mm outside',mm(b.od)+' mm outside'];
 const wa=wallOf(a.size,a.schedule,a.wall),wb=wallOf(b.size,b.schedule,b.wall);
 if(wa&&wb&&Math.abs(wa-wb)>.05)return present(a.schedule)&&present(b.schedule)&&bare(a.schedule)!==bare(b.schedule)?['WALL','schedule '+bare(a.schedule),'schedule '+bare(b.schedule)]:['WALL',mm(wa)+' mm wall',mm(wb)+' mm wall'];
 if(a.rating&&b.rating&&![a.rating,b.rating].includes('RTJ')){if(a.rating!==b.rating)return ['RATING','CL'+a.rating,'CL'+b.rating];if(a.facing&&b.facing&&a.facing!==b.facing&&![a.facing,b.facing].includes('NA'))return ['RATING',a.facing,b.facing];}
 return null;
}
/**
 * All findings of the lines, or only of those in `routeIds`.
 * @returns {{kind:string,level:'warn'|'note',text:string,parts:{routeId:string,id:string}[],key:string}[]}
 */
export function partsAgree(model,{routeIds=null,steel=true,openEnds=false}={}){
 const pipes=model.routes.filter(r=>!isSteelRoute(r)),wanted=routeIds&&new Set(routeIds),net=partNetwork({originals:pipes,components:model.components||[],links:model.connections||[]}),out=[],seen=new Set(),inScope=refs=>!wanted||refs.some(r=>!r.routeId||wanted.has(r.routeId));
 const byComponent=new Map((model.components||[]).map(c=>[c.id,c])),name=ref=>ref.routeId?partName(net.records.get(ref.routeId),ref.assemblyId||ref.id):partName(null,ref.id,byComponent.get(ref.id));
 const add=(kind,parts,text,level='warn')=>{if(!inScope(parts))return;const key=kind+':'+parts.map(p=>p.routeId+'/'+p.id).sort().join('|');if(seen.has(key))return;seen.add(key);out.push({kind,level,text,parts,key});};
 const groups=new Map(),pieces=new Set();
 for(const r of pipes){
  for(const s of r.segments){if(!isPipe(s))continue;const spec=effectivePipeSpecification(r,s),end={size:dn(spec.size),od:spec.odMm,schedule:spec.schedule,wall:spec.wallThicknessMm},ref={routeId:r.id,id:s.id};
   for(const [n,other] of [[s.from,s.to],[s.to,s.from]]){const g=net.at(r.id,n);if(!groups.has(g.id))groups.set(g.id,{g,sides:[]});const a=net.point(r.id,n),b=net.point(r.id,other);groups.get(g.id).sides.push({ref,end,pipe:true,way:a&&b?sub(b,a):null});}}
  for(const e of r.engineering||[]){const piece=net.pieceOf(r.id,e.id);if(piece)pieces.add(piece);
   if(e.type==='SUPPORT'&&present(e.payload?.madeForSize)){const s=r.segments.find(s=>s.id===e.anchor?.segmentId),size=s&&dn(effectivePipeSpecification(r,s).size);if(size&&size!==dn(e.payload.madeForSize))add('SUPPORT',[{routeId:r.id,id:e.id}],name({routeId:r.id,id:e.id})+' is made for DN '+dn(e.payload.madeForSize)+', the pipe is DN '+size);}}
 }
 for(const set of net.components.values())for(const c of set){const piece=net.pieceOf('',c.id);if(piece)pieces.add(piece);}
 const corners=new Set();
 for(const piece of pieces){
  const ref=partRef(piece),isSet=/SET$/.test(piece.type);if(piece.type==='ELBOW')corners.add(piece.groups[2].id);
  const ends=piece.type==='SET'?[0,piece.groups.length-1]:piece.type==='TEE'?[0,1,2]:['OLET','END','BLIND_SET'].includes(piece.type)?[0]:[0,1];
  for(const i of ends){const g=piece.groups[i];if(!groups.has(g.id))groups.set(g.id,{g,sides:[]});groups.get(g.id).sides.push({ref,end:endOf(piece,i),piece});}
  if(isSet){const rows=piece.rows;for(let i=1;i<rows.length;i++){const d=compare({...endOf({type:rows[i-1].type,record:rows[i-1]},0),od:null},{...endOf({type:rows[i].type,record:rows[i]},0),od:null});if(d)add(d[0],[ref],name(ref)+': '+kindName(rows[i-1].type,rows[i-1].payload).toLowerCase()+' '+d[1]+', '+kindName(rows[i].type,rows[i].payload).toLowerCase()+' '+d[2]);}}
  for(const x of drawnLengths(piece))add('LENGTH',[ref],name(ref)+' is drawn '+mm(x.drawn)+' mm, its '+x.what+' is '+mm(x.wanted)+' mm');
 }
 for(const {g,sides} of groups.values()){
  for(let i=0;i<sides.length;i++)for(let j=i+1;j<sides.length;j++){const a=sides[i],b=sides[j],d=compare(a.end,b.end);if(d&&!(a.pipe&&b.pipe&&sides.length>2))add(d[0],[a.ref,b.ref],name(a.ref)+' is '+d[1]+', '+name(b.ref)+' is '+d[2]);}
  const own=sides.filter(s=>s.pipe&&s.way),fitting=sides.some(s=>s.piece)||corners.has(g.id);
  if(!fitting&&own.length===2){const [a,b]=own,c=dot(a.way,b.way)/(mag(a.way)*mag(b.way)),turn=180-Math.acos(Math.max(-1,Math.min(1,c)))*180/Math.PI;if(turn>.5)add('CORNER',[a.ref,b.ref],'No elbow between '+name(a.ref)+' and '+name(b.ref)+' ('+Math.round(turn)+'° turn)');}
  if(!fitting&&own.length>2)add('BRANCH',own.map(s=>s.ref),'No tee where '+own.length+' pipes meet: '+own.map(s=>name(s.ref)).join(', '));
  if(openEnds&&sides.length===1&&!(net.components.get(g.id)?.size))add('OPEN',[sides[0].ref],name(sides[0].ref)+' ends open','note');
  const [first,...rest]=g.ports;for(const [rid,nid] of rest){const gap=mag(sub(net.point(...first),net.point(rid,nid)));if(gap>.01)add('GAP',[sides[0]?.ref??{routeId:first[0],id:first[1]},sides.at(-1)?.ref??{routeId:rid,id:nid}],mm(gap)+' mm gap between '+name(sides[0]?.ref??{routeId:first[0],id:first[1]})+' and '+name(sides.at(-1)?.ref??{routeId:rid,id:nid}));}
 }
 if(steel)steelEnds(model,wanted,out);
 return out;
}
/** The drawn size of a fitting against the length in its record. */
function drawnLengths(piece){
 const p=piece.record.payload||{},d=(i,j)=>mag(sub(piece.pts[i],piece.pts[j])),out=[],put=(drawn,wanted,what)=>{if(wanted>0&&Math.abs(drawn-wanted)>.5)out.push({drawn,wanted,what});};
 if(piece.type==='SET'){for(const [i,e] of piece.rows.entries())put(d(i,i+1),Number(e.payload.length),kindName(e.type,e.payload).toLowerCase()+' length');return out.slice(0,1);}
 if(piece.type==='ELBOW'){const wanted=Number(p.centerToEnd)>0&&p.catalogueRecordId?elbowTangent({centerToEnd:Number(p.centerToEnd),angle:p.angle},Number(p.angle)):0;put(Math.max(d(0,2),d(1,2)),wanted,'centre to end');}
 else if(piece.type==='TEE'){put(d(0,1),Number(p.length),'length');put(mag(sub(piece.pts[2],piece.ref)),Number(p.branchCenterToEnd??p.branchLength),'branch length');}
 else if(['VALVE','FLANGE'].includes(piece.type)||piece.type==='REDUCER'&&!/ECC/i.test(p.subtype||''))put(d(0,1),Number(p.length),'length');
 return out.slice(0,1);
}
function steelEnds(model,wanted,out){
 const joints=steelJoints(model.routes);if(!joints.members.length)return;const cuts=steelEndCuts(joints),groups=new Map();
 joints.members.forEach((m,i)=>{if(wanted&&!wanted.has(m.route.id))return;const r=recordOf(m.route);
  for(const [k,key] of ['cutStartMm','cutEndMm'].entries()){const cut=cuts.cutAt(2*i+k);if(!cut||Math.abs(cut.mm-r[key])<=STEEL_CUT_TOLERANCE_MM)continue;const text=(r[key]?'cut '+mm(r[key])+' mm':'never cut')+', '+mm(cut.mm)+' mm would fit',g=groups.get(text)||{parts:[],marks:[]};groups.set(text,g);g.parts.push({routeId:m.route.id,id:m.route.id});g.marks.push(r.mark||r.sectionId||'a member');}});
 for(const [text,g] of groups){const marks=[...new Set(g.marks)];out.push({kind:'CUT',level:'warn',key:'CUT:'+text,text:marks.slice(0,3).join(', ')+(marks.length>3?' and '+(marks.length-3)+' more':'')+': '+g.parts.length+' end'+(g.parts.length===1?'':'s')+' '+text,parts:g.parts});}
}
/** What a change leaves behind that was not there before. */
export function newFindings(before,after,options){const old=new Set(partsAgree(before,options).map(f=>f.key+f.text));return partsAgree(after,options).filter(f=>!old.has(f.key+f.text));}
/** The same for a change that renumbers the parts, as a new fitting in a pipe does: only the kinds of which there are more than before. */
export function addedFindings(before,after,options){const count=m=>{const n={};for(const f of partsAgree(m,options))n[f.kind]=(n[f.kind]||0)+1;return n;},was=count(before),now=count(after);return newFindings(before,after,options).filter(f=>now[f.kind]>(was[f.kind]||0));}
