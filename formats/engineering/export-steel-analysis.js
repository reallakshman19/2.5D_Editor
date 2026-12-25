// Steel frame as a SteelSections 3D Workbench model ("steel-sections/workbench-v2" JSON): metres, X as here, Y up,
// Z = minus our Y. Only what the model knows is written. Joints come from the geometry; a member that carries
// another along its length is split there but keeps its full length for buckling. Loads are never made up.
import {steelJoints,isPlumb,isLevel,JOINT_TOLERANCE_MM} from '../../core/engineering/steel-joints.js';
import {isSteelRoute,isTrayRoute,recordOf} from '../../core/engineering/steel-member-edit.js';
import {STEEL_MEMBER,steelFrame} from '../../core/engineering/steel-member.js';
import {steelName} from '../../core/engineering/steel-frame-edit.js';
import {STEEL_CATALOGUE_VERSION,STEEL_SOURCES} from '../../data/catalogue/steel-source-pin.js';
export const ANALYSIS_BASES=Object.freeze([['BS5950_BS8110_LEGACY','BS 5950 / BS 8110 (SteelSections default)'],['EUROCODE_EN1993_EN1992','EN 1993 / EN 1992']]);
export const ANALYSIS_GRADES=Object.freeze(['S275','S355']);
export const ANALYSIS_BASE_FIXITY=Object.freeze({FIXED:[true,true,true,true,true,true],PINNED:[true,true,true,false,true,false]}); // pinned still holds twist about the column
const FAR_MM=500000,dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2],cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const turned=v=>[v.x,v.z,-v.y||0],metres=v=>Math.round(v*1000)/1e6||0; // whole micrometres
const some=(rows,of=x=>x)=>rows.slice(0,5).map(of).join(', ')+(rows.length>5?' and '+(rows.length-5)+' more':''),count=(n,one,many=one+'s')=>n+' '+(n===1?one:many);
/** The one grade the checks can use: the lowest in the frame, or null when a grade is not one of theirs. */
export function analysisGrade(routes){
 const found=new Set(routes.filter(isSteelRoute).map(r=>/^S\s?(\d{3})(?!\d)/i.exec(recordOf(r).grade||'')?.[1]).map(n=>n?'S'+n:null));
 return found.has(null)||!found.size||[...found].some(g=>!ANALYSIS_GRADES.includes(g))?null:{grade:[...found].sort()[0],mixed:found.size>1};
}
/** Rotation about the member for the solver, whose zero has the section depth upright (or along X for a vertical member). */
function rotationFor(start,end,route,record){
 const frame=steelFrame(route.a,route.b,record.rollDeg??0),d=end.map((v,i)=>v-start[i]),n=Math.hypot(...d),x=d.map(v=>v/n),flat=Math.hypot(x[0],x[2]),z=flat<=1e-12?[0,0,1]:[-x[2]/flat,0,x[0]/flat],y=cross(z,x);
 let depth=turned(frame.up);
 // Angles are listed about their principal axes: the strong axis bisects the legs, half a right angle from them.
 if(record.section.shape==='ANGLE'){const right=turned(frame.right);depth=depth.map((v,i)=>(v-right[i])*Math.SQRT1_2);}
 return Math.round(Math.atan2(dot(depth,z),dot(depth,y))*180/Math.PI*1e6)/1e6||0;
}

/**
 * @param options {routeIds, bases:'FIXED'|'PINNED'|'NONE', codeBasis, grade}
 * @returns {{model:Object, summary:Object, notes:string[], warnings:string[]}}
 */
export function buildSteelAnalysisModel(source,{routeIds=null,bases,codeBasis=ANALYSIS_BASES[0][0],grade,projectName='Steel frame'}={}){
 if(!ANALYSIS_BASES.some(([id])=>id===codeBasis))throw Error('Choose the design basis');
 if(bases!=='NONE'&&!ANALYSIS_BASE_FIXITY[bases])throw Error('Choose how the column bases are held');
 const wanted=routeIds&&new Set(routeIds),steel=(source.routes||[]).filter(r=>r.segments?.some(s=>s.kind===STEEL_MEMBER)&&!isTrayRoute(r)&&(!wanted||wanted.has(r.id)));
 if(!steel.length)throw Error('There are no steel members to export');
 const split=steel.filter(r=>!isSteelRoute(r));if(split.length)throw Error('Steel split into several spans cannot be sent: '+some(split,steelName));
 const joints=steelJoints(steel),{members,point,mates,guests,hostsOf}=joints,records=members.map(m=>recordOf(m.route)),name=i=>steelName(members[i].route),warnings=[],notes=[];
 const bad=members.map((_,i)=>i).filter(i=>records[i].problems.length);if(bad.length)throw Error('Assign a catalogue section first: '+some(bad,name));
 const auto=analysisGrade(steel);grade??=auto?.grade;if(!ANALYSIS_GRADES.includes(grade))throw Error('Choose the steel grade for the checks: SteelSections checks one grade per model, S275 or S355');

 // One port per joint. Every end at a joint uses the coordinates of the first one, so the ends meet exactly.
 const portOf=new Map(),ports=[],far=[0,1].map(k=>{const v=members.flatMap(m=>[m.a,m.b]).map(p=>k?p.y:p.x),low=Math.min(...v),high=Math.max(...v);return Math.max(Math.abs(low),Math.abs(high))>FAR_MM?Math.floor(low/1000)*1000:0;});
 let shift=0;
 for(let e=0;e<members.length*2;e++){
  if(portOf.has(e))continue;const p=point(e),port={id:'J'+(ports.length+1),xyz:[metres(p.x-far[0]),metres(p.z),metres(-(p.y-far[1]))],ends:[]},queue=[e];ports.push(port);portOf.set(e,port);
  for(const q of queue){port.ends.push(q);const o=point(q);shift=Math.max(shift,Math.hypot(o.x-p.x,o.y-p.y,o.z-p.z));for(const m of mates(q))if(!portOf.has(m)){portOf.set(m,port);queue.push(m);}}
 }
 const marks=new Map();for(const r of records)if(r.mark)marks.set(r.mark,(marks.get(r.mark)||0)+1);
 const taken=new Set(),unique=base=>{let id=base;for(let n=2;taken.has(id);n++)id=base+'-'+n;taken.add(id);return id;},out=[],near=[],graph=new Map(ports.map(p=>[p.id,p.id])),find=id=>{while(graph.get(id)!==id)id=graph.get(id);return id;};
 const zero=[false,false,false,false,false,false];let pieces=0,carriers=0;const offLine=[],sloping=[],twins=new Map();
 members.forEach((m,i)=>{
  const r=records[i],a=portOf.get(2*i),b=portOf.get(2*i+1);
  if(a===b)throw Error(name(i)+' is too short to analyse: its two ends are one joint');
  const d=[m.b.x-m.a.x,m.b.y-m.a.y,m.b.z-m.a.z],n=Math.hypot(...d),stops=new Map();
  for(const g of guests(i)){const p=point(g),port=portOf.get(g);if(port!==a&&port!==b&&!stops.has(port))stops.set(port,((p.x-m.a.x)*d[0]+(p.y-m.a.y)*d[1]+(p.z-m.a.z)*d[2])/n);}
  const chain=[a,...[...stops].sort((p,q)=>p[1]-q[1]).map(([port])=>port),b],id=unique(r.mark&&marks.get(r.mark)===1?r.mark:r.mark?r.mark+'-'+String(m.route.id).replace(/^steel:/,'').slice(0,8):String(m.route.id).replace(/^steel:/,'')),role=isPlumb(m.a,m.b)?'column':isLevel(m.a,m.b)?'beam':'brace';
  if(role==='brace')sloping.push(i);if(r.insertionPoint!=='CENTROID'&&!(r.insertionPoint==='MIDDLE-CENTRE'&&!['CHANNEL','ANGLE'].includes(r.section.shape)))offLine.push(i);
  const twin=[a.id,b.id].sort().join();if(twins.has(twin))near.push([twins.get(twin),i]);else twins.set(twin,i);
  const cut=chain.length>2,length=metres(n);if(cut){pieces+=chain.length-1;carriers++;}
  for(let k=1;k<chain.length;k++){
   const p=chain[k-1],q=chain[k];graph.set(find(p.id),find(q.id));
   out.push({id:cut?unique(id+'_'+k):id,ni_port:p.id,nj_port:q.id,...Object.fromEntries(['x','y','z'].flatMap((axis,c)=>[[axis+'i_m',p.xyz[c]],[axis+'j_m',q.xyz[c]]])),section:r.section.sourceName??r.section.id,role,rotation_deg:rotationFor(p.xyz,q.xyz,m,r),rotated_90:false,physical_span_id:id,
    // A split is not a brace, so the checks keep the whole member length.
    Le_x_m:cut?length:null,Le_y_m:cut?length:null,L_ltb_m:cut?length:null,restraint_directions:{},releases_i:zero,releases_j:zero,is_cantilever:false,pinned:false,
    provenance:{source:'GLB-PCF 2.5 Editor',source_id:m.route.id,mark:r.mark??'',grade:r.grade??'',physical_span_m:length,...(cut?{restraint_basis:'split_at_joints_full_member_length_no_brace_credit'}:{})}});
  }
 });

 // A base is the lowest end of a column that stands on no other steel.
 const supports=[],standing=[],baseAt=new Set();
 members.forEach((m,i)=>{
  if(!isPlumb(m.a,m.b))return;const e=2*i+(m.a.z<=m.b.z?0:1),port=portOf.get(e);if(baseAt.has(port.id))return;
  const others=port.ends.filter(x=>x!==e);
  if(others.some(x=>{const o=members[x>>1];return isPlumb(o.a,o.b)&&Math.min(o.a.z,o.b.z)<point(e).z-JOINT_TOLERANCE_MM;}))return; // the column continues below
  if(port.ends.some(x=>hostsOf(x).length)||others.some(x=>isLevel(members[x>>1].a,members[x>>1].b))){standing.push(i);return;}
  baseAt.add(port.id);if(bases!=='NONE')supports.push({id:'SUP'+(supports.length+1),port_id:port.id,xyz_m:port.xyz,orientation:'floor_post',restraint_6dof:[...ANALYSIS_BASE_FIXITY[bases]]});
 });
 const frames=new Set(ports.map(p=>find(p.id))),held=new Set(supports.map(s=>find(s.port_id))),free=[...frames].filter(f=>!held.has(f)).length;
 const model={schema:'steel-sections/workbench-v2',project_id:projectName,units:'kN-m-deg',axes:{X:'transverse',Y:'vertical',Z:'longitudinal'},code_basis:codeBasis,grade,
  joint_ports:ports.map(p=>({id:p.id,xyz_m:p.xyz,connection_kind:'rigid'})),members:out,supports,interface_loads:[],revision:1,
  // The SteelSections page reads these lists without checking that they are there.
  array_defs:[],array_instances:[],foundations:[],sleepers:[],custom_sections:[],load_combinations:{},design_opts:{},
  metadata:{include_self_weight:true,description:'Steel frame from GLB-PCF 2.5 Editor. Geometry, sections and orientation only: add loads, check supports and joint releases before use.',source_catalogue:STEEL_CATALOGUE_VERSION,source_origin_mm:{x:far[0],y:far[1],z:0},source_axes:'X = X, Y = Z, Z = -Y',...bindings(out)}};

 notes.push('No loads are sent, only self weight. Add the loads in SteelSections.','Every joint is sent as rigid. Set pinned ends in SteelSections.','Members run from joint to joint; end cut-backs are not used.');
 if(carriers)notes.push(count(carriers,'member')+' split where other steel joins ('+pieces+' parts). The buckling lengths stay the whole member length.');
 if(sloping.length)notes.push(count(sloping.length,'sloping member')+' sent as '+(sloping.length===1?'a brace':'braces')+': '+some(sloping,name)+'. Change the role in SteelSections if '+(sloping.length===1?'it is a beam.':'they are beams.'));
 if(far[0]||far[1])notes.push('The origin is moved to X '+far[0]+', Y '+far[1]+' mm, because the site coordinates are too large for the solver.');
 if(auto?.mixed&&grade===auto.grade)warnings.push('The frame has more than one grade. All members are checked as '+grade+', the lowest.');
 else if(records.some(r=>!new RegExp('^S\\s?'+grade.slice(1)+'(?!\\d)','i').test(r.grade||'')))warnings.push('Some members have another grade in the model. All are checked as '+grade+'.');
 if(offLine.length)warnings.push(count(offLine.length,'member')+' '+(offLine.length===1?'is':'are')+' not drawn on the centre of area: '+some(offLine,name)+'. The offset, and the bending it causes, is left out.');
 if(bases==='NONE')warnings.push('No supports are sent. Add them in SteelSections before solving.');
 else if(free)warnings.push(count(free,'separate part')+' of the frame '+(free===1?'has':'have')+' no support. SteelSections will not solve until '+(free===1?'it has one.':'they have.'));
 if(standing.length)warnings.push(count(standing.length,'column')+' '+(standing.length===1?'stands':'stand')+' on other steel or on a beam joint and '+(standing.length===1?'gets':'get')+' no support: '+some(standing,name));
 if(near.length)warnings.push(count(near.length,'pair')+' of members between the same two joints, both sent: '+some(near,([p,q])=>name(p)+' and '+name(q)));
 const elastic=[...new Set(records.filter(r=>/elastic reference/i.test(r.section.sourceName||'')).map(r=>r.section.id))];if(elastic.length)warnings.push('SteelSections gives forces and deflection but no strength check for '+elastic.join(', ')+'.');
 return {model,summary:{members:members.length,elements:out.length,joints:ports.length,supports:supports.length,parts:frames.size,largestShiftMm:shift},notes,warnings};
}
/** SteelSections checks the digest of each supplement section it is given. */
function bindings(members){
 const names=[...new Set(members.map(m=>m.section).filter(n=>n.startsWith('SUP-')))].sort();if(!names.length)return {};
 return {published_section_bindings:Object.fromEntries(names.map(n=>[n,STEEL_SOURCES.find(s=>s.path.includes('_'+n.slice(4,7).toLowerCase()+'.'))?.sha256]))};
}
