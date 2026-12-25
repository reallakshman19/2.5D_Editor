// What is different between two states of a project: which parts are new, gone, changed or moved. Parts are the same
// part when they have the same identity, so a renamed line or a moved column is still found.
import {isSteelRoute,recordOf} from './steel-member-edit.js';
import {steelKind} from './steel-change-plan.js';
import {effectivePipeSpecification} from './connected-pipe-specification.js';
import {dnText} from './part-change-records.js';
import {kindName,routeName} from './part-names.js';
const WELDED=new Set(['ELBOW','TEE','REDUCER','CAP','OLET']),SAME_MM=.5,isPipe=s=>!s.kind||s.kind==='PIPE',present=v=>v!==undefined&&v!==null&&v!=='',far=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
const dn=v=>{const n=dnText(v);return n?'DN '+n:'';},sch=v=>present(v)?(/^\d/.test(v)?'S':'')+v:'',rating=v=>present(v)?'CL'+String(v).replace(/^CL/i,''):'';
/** Every part of a project as {kind, value, at: points, line}. */
function partsOf(model){
 const out=new Map();
 for(const r of model.routes||[]){
  const point=new Map(r.nodes.map(n=>[n.id,n])),line=routeName(r);
  if(isSteelRoute(r)){const s=r.segments[0],a=point.get(s.from),b=point.get(s.to),v=recordOf(r);out.set(r.id,{steel:true,kind:steelKind({route:r,a,b}),name:v.mark||'',line:'Steel',value:[v.sectionId,v.grade].filter(Boolean).join(' '),at:[a,b],cut:[v.cutStartMm||0,v.cutEndMm||0]});continue;}
  for(const s of r.segments)if(isPipe(s)){const p=effectivePipeSpecification(r,s);out.set(r.id+'/'+s.id,{kind:'Pipe',line,value:[dn(p.size),sch(p.schedule)].filter(Boolean).join(' '),at:[point.get(s.from),point.get(s.to)]});}
  for(const e of r.engineering||[]){const p=e.payload||{},kind=kindName(e.type,p),size=dn(p.size)+(present(p.branchSize)&&['TEE','REDUCER','OLET'].includes(e.type)?'x'+dnText(p.branchSize):'');
   const ends=Object.values(e.ports||{}).map(id=>point.get(id)).filter(Boolean);out.set(r.id+'/'+e.id,{kind,line,value:e.type==='SUPPORT'?String(p.subtype||p.supportType||'').toLowerCase():[size,sch(p.schedule),WELDED.has(e.type)?'':rating(p.rating)].filter(Boolean).join(' '),inSet:Boolean(p.assemblyId)&&e.type!=='VALVE',at:e.type==='SUPPORT'&&e.lastPoint?[e.lastPoint]:ends.length?ends:[e.lastPoint].filter(Boolean),length:ends.length>1?far(ends[0],ends[1]):null});}
 }
 for(const c of model.components||[]){const g=c.geometry||{};out.set('*/'+c.id,{kind:kindName(c.type,{subtype:c.attributes?.SUBTYPE}),line:c.attributes?.['PIPELINE-REFERENCE']||'',value:[dn(c.attributes?.SIZE),rating(c.attributes?.RATING)].filter(Boolean).join(' '),at:[g.ep1,g.ep2,g.origin].filter(Boolean)});}
 return out;
}
/** Rows {line, what, count, change}: like changes of like parts are one row. */
export function compareProjects(before,after){
 const old=partsOf(before),now=partsOf(after),rows=new Map(),put=(p,change,mm=null)=>{const key=[p.line,p.kind,change].join('|');if(!rows.has(key))rows.set(key,{line:p.line,what:p.kind,count:0,change,mm:mm===null?null:0,names:[]});const r=rows.get(key);r.count++;if(mm!==null)r.mm+=mm;if(p.name)r.names.push(p.name);};
 for(const [id,p] of now){
  const was=old.get(id);if(!was){put(p,('new'+(p.value?', '+p.value:'')));continue;}
  if(was.kind!==p.kind||was.value!==p.value)put({...p,kind:was.kind},was.kind!==p.kind?'now '+p.kind.toLowerCase()+(p.value!==was.value?', '+was.value+' → '+p.value:''):was.value+' → '+p.value);
  if(was.line!==p.line)put({...p,line:was.line},'now in '+p.line);
  const moves=p.at.length===was.at.length?p.at.map((q,i)=>({x:q.x-was.at[i].x,y:q.y-was.at[i].y,z:q.z-was.at[i].z})):[];if(!moves.some(v=>Math.hypot(v.x,v.y,v.z)>SAME_MM)){if(p.cut&&p.cut.some((v,i)=>Math.abs(v-was.cut[i])>.05))put(p,'ends cut again');continue;}
  // Flanges and gaskets of a valve go with it: a new size already says that.
  if(p.inSet&&was.value!==p.value)continue;
  const together=moves.every(v=>far(v,moves[0])<=SAME_MM),line=p.kind==='Pipe'||p.steel;
  if(line&&!together){const d=far(p.at[0],p.at[1])-far(was.at[0],was.at[1]);put(p,Math.abs(d)<=SAME_MM?'turned':d>0?'longer':'shorter',Math.abs(d)<=SAME_MM?null:Math.abs(d));}
  else if(together){const [v]=moves;put(p,'moved '+['x','y','z'].filter(k=>Math.abs(v[k])>SAME_MM).map(k=>k.toUpperCase()+' '+(v[k]>0?'+':'')+Math.round(v[k]*10)/10).join(', ')+' mm');}
  // The ends of a fitting move when its size changes; that is said by its size.
  else if(was.value===p.value)put(p,'moved or turned');
 }
 for(const [id,p] of old)if(!now.has(id))put(p,'deleted'+(p.value?', '+p.value:''));
 return [...rows.values()].map(r=>({line:r.line,what:r.what,count:r.count,change:r.change+(r.mm?', '+Math.round(r.mm)+' mm in all':''),names:r.names})).sort((a,b)=>a.line.localeCompare(b.line,'en',{numeric:true})||b.count-a.count);
}
/** Text for a spreadsheet: every field in quotes, and nothing that a spreadsheet would run as a formula. */
export function csv(rows){const cell=v=>{let s=String(v??'');if(/^[=+\-@\t]/.test(s)&&!/^[+-]?\d+([.,]\d+)?$/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"';};return '\ufeff'+rows.map(r=>r.map(cell).join(',')).join('\r\n')+'\r\n';}
