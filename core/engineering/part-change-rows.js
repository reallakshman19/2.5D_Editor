// The before/after list of a parts change, in words for people. See part-change-plan.js.
import {kindName,partName,routeName} from './part-names.js';
import {recordText} from './part-change-plan.js';
import {partRef,elbowTangent} from './part-change-geometry.js';
import {routeDependencies,routeNode,routeSegment} from './route-dependencies.js';
const mm=v=>(Math.round(v*10)/10).toLocaleString('en',{maximumFractionDigits:1,useGrouping:false}),m=v=>(v/1000).toFixed(2),list=set=>[...set].join(', '),dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
const lengthOf=(route,s)=>{const index=routeDependencies(route),a=routeNode(route,s.from,index),b=routeNode(route,s.to,index);return a&&b?dist(a,b):0;};
const sch=v=>v===null||v===undefined||v===''?'':/^\d/.test(String(v))?'S'+v:String(v);
export function pieceName(v){
 const {piece}=v;if(typeof v==='string')return v;
 if(/SET$/.test(piece.type)){const e=piece.rows[piece.middle];return piece.type==='BLIND_SET'?'Blind end set':kindName(e.type,e.payload)+' set';}
 return kindName(piece.type==='END'?piece.record.type:piece.type,piece.record.payload);
}
const ORDER=['PIPE','ELBOW','SET','BLIND_SET','VALVE','FLANGE','GASKET','END','TEE','OLET','REDUCER','DROP','ADD'],both=g=>{const a=list(g.was),b=list(g.is);return a===b?a:a+' → '+b;};
export function changeRows(plan,geometry){
 const rise=plan.rise?mm(Math.abs(plan.rise))+' mm '+(plan.rise>0?'up':'down'):'';
 const rows=[],groups=new Map(),next=new Map((geometry.after||[]).map(r=>[r.id,r])),put=(key,seed)=>{let g=groups.get(key);if(!g){g={key,status:'OK',count:0,parts:[],was:new Set(),is:new Set(),...seed};groups.set(key,g);rows.push(g);}g.count++;return g;};
 for(const p of plan.pipes.values()){
  if(!p.changed)continue;const from='DN '+(p.size||'?')+' '+sch(p.old.schedule),to='DN '+p.row.size+' '+sch(p.row.schedule),g=put('PIPE:'+from+':'+to,{what:'Pipe',change:from+' → '+to,mm:0,left:0});
  const r=next.get(p.route.id)||p.route,s=routeSegment(r,p.segment.id,routeDependencies(r));g.mm+=lengthOf(p.route,p.segment);g.left+=s?lengthOf(r,s):0;g.parts.push({routeId:p.route.id,id:p.segment.id});if(geometry.after)g.effect=m(g.mm)+' → '+m(g.left)+' m';
 }
 for(const v of plan.pieces.values()){
  if(!v.changed)continue;const {piece}=v,name=pieceName(v),sizes=v.ends.map(e=>e.size).join('x')+':'+v.ends.map(e=>e.next).join('x');
  if(piece.type==='ELBOW'){
   const angle=piece.record.payload.angle??90,from=sch(piece.identity.schedule),to=sch(v.row.schedule),plain=sizes.split(':'),g=put('ELBOW:'+sizes+from+to,{what:'Elbow',angles:new Set(),effect:rise||(geometry.moved?'corners move':'corners stay')});
   g.angles.add(Math.round(angle)+'°');g.was.add(mm(dist(piece.pts[0],piece.pts[2])));g.is.add(mm(elbowTangent(v.row,angle)));g.parts.push(partRef(piece));g.what='Elbow '+list(g.angles);g.change=(plain[0]===plain[1]&&from!==to?from+' → '+to+', ':'')+both(g)+' mm';continue;
  }
  if(['SET','BLIND_SET','VALVE','FLANGE','GASKET','END'].includes(piece.type)){
   const isSet=Boolean(v.assembly),e=isSet?piece.rows[piece.middle]:piece.record,row=isSet?v.assembly.valve||v.assembly.lineBlank||v.assembly.blind||v.assembly.flange:v.row,text=recordText(e.type,{...e.payload,size:v.ends[0].size,branchSize:'',schedule:''})+' → '+recordText(e.type,{...row,branchSize:'',schedule:''});
   const g=put(piece.type+':'+name+':'+text,{what:row.subtype&&e.payload.subtype&&row.subtype!==e.payload.subtype?name+' → '+kindName(e.type,row).toLowerCase():name,effect:rise||geometry.moved?rise||'moved':piece.type==='FLANGE'||piece.type==='BLIND_SET'?'gasket faces stay':piece.type==='END'?'the pipe end stays':'centres stay'}),old=isSet?setLength({...v.assembly,...oldRows(piece)}):piece.pts[1]?dist(piece.pts[0],piece.pts[1]):Number(e.payload.length)||0;
   const own=e.type==='VALVE'&&row.length?[Number(e.payload.length),Number(row.length)]:null;if(own){(g.own||={was:new Set(),is:new Set()}).was.add(mm(own[0]));g.own.is.add(mm(own[1]));}
   g.was.add(mm(old));g.is.add(mm(isSet?setLength(v.assembly):piece.type==='GASKET'?old:Number(row.length??row.endFittingLengthMm??row.flangeThicknessMm)||0));g.parts.push(partRef(piece));g.change=piece.type==='GASKET'?text:both(g)+' mm long';if(g.own)g.detail='valve '+list(g.own.was)+' → '+list(g.own.is)+' mm';continue;
  }
  const S=sch(piece.identity.schedule)!==sch(v.row.schedule),text=r=>recordText(piece.type,{...r,subtype:'',...(S?{}:{schedule:''}),angle:null,rating:'',facing:''}),from=text(piece.identity),to=text(v.row);
  const branch=piece.type==='TEE'?neighbour(plan,piece):null,g=put(piece.type+':'+from+':'+to,{what:name+(branch?' to '+routeName(branch.route):''),change:from+' → '+to});g.parts.push(partRef(piece));if(g.count>1){g.what=name;delete g.effect;}
  if(piece.type==='REDUCER')g.effect=mm(v.row.length)+' mm';
  if(branch&&g.count===1&&geometry.after){const r=next.get(branch.route.id)||branch.route,s=r.segments.find(x=>x.id===branch.segment.id),d=lengthOf(r,s)-lengthOf(branch.route,branch.segment);if(Math.abs(d)>.05)g.effect=routeName(branch.route)+': '+mm(Math.abs(d))+' mm '+(d<0?'less':'more');}
 }
 const dropped=[...plan.pieces.values()].filter(v=>v.dropped);if(dropped.length)rows.push({key:'DROP',status:'OK',what:'Reducer',count:dropped.length,parts:dropped.map(v=>partRef(v.piece)),change:'removed, same size on both sides',effect:'the pipe closes the gap'});
 for(const a of plan.adds){if(!a.text)continue;const g=put(a.key,{status:'ADD',what:'Reducer at '+jointName(plan,a),change:a.text,choices:[['CONCENTRIC','concentric'],['ECCENTRIC','eccentric'],['LEAVE','leave out']],answer:/ECC/.test(a.row.subtype)?'ECCENTRIC':'CONCENTRIC'});g.parts.push({routeId:a.routeId,id:a.segmentId});if(g.count>1)g.what='Reducer';}
 rows.sort((a,b)=>ORDER.indexOf(a.key.split(':')[0])-ORDER.indexOf(b.key.split(':')[0]));
 for(const g of rows)for(const k of ['was','is','own','mm','left','angles'])delete g[k];
 for(const a of plan.asks){const row={...a,what:typeof a.what==='string'?a.what.charAt(0).toUpperCase()+a.what.slice(1):pieceName(a.what)};
  if(a.key.startsWith('SUPPORT:')&&a.answer==='KEEP')row.note=a.count+' support'+(a.count===1?'':'s')+' made for DN '+a.key.slice(8)+' kept: check them';
  else if(a.answer==='LEAVE')row.note=row.what+' left as it is: '+row.change;rows.push(row);}
 return rows;
}
const setLength=a=>a.kind==='TERMINAL_BLIND'?a.flange.length+a.installedGasketMm+a.blind.flangeThicknessMm:2*a.flange.length+(a.valve||a.lineBlank?2:1)*a.installedGasketMm+(a.valve?.length||a.lineBlank?.lineBlankThicknessMm||0);
/** The lengths of a set as it is now. */
const oldRows=piece=>{const out={};for(const e of piece.rows){const p=e.payload;if(e.type==='GASKET')out.installedGasketMm=p.length;else if(e.type==='VALVE')out.valve=p;else if(e.type==='LINE_BLANK')out.lineBlank=p;else if(/BLIND/.test(p.assemblyRole))out.blind=p;else out.flange=p;}return out;};
/** The pipe on the branch of a tee. */
function neighbour(plan,piece){const own=piece.routeId;return plan.net.spans(piece.groups[2]).find(s=>s.route.id!==own)||null;}
/** Where a new reducer goes: the line or the nozzle on the other side. */
function jointName(plan,a){
 const [rid,nid]=JSON.parse(a.joint),g=plan.net.at(rid,nid),other=plan.net.spans(g).find(s=>s.route.id!==a.routeId),nozzle=[...(plan.net.components.get(g.id)||[])].find(c=>c.type==='NOZZLE');
 return nozzle?partName(null,nozzle.id,nozzle):other?routeName(other.route):routeName(plan.net.records.get(a.routeId));
}
/** What stops the change, with the part by name. */
export function problemRows(plan,geometry){
 const {net}=geometry,components=plan.model.components||[];
 return (geometry.problems||[]).map((p,i)=>{const names=p.parts.map(x=>x.routeId?partName(net.records.get(x.routeId),x.assemblyId||x.id):partName(null,x.id,components.find(c=>c.id===x.id))).filter(Boolean);
  return {key:'PROBLEM:'+i,status:'STOP',what:names.join(' and ')||'Change',count:Math.max(1,p.parts.length),parts:p.parts,change:p.text,shortBy:p.shortBy};});
}
