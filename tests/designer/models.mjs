// Models for the designer jobs, drawn with the commands that the screen uses. Sizes are from the sketches in the
// hand-check sheets; the expected lengths and masses are worked out apart from the app in expected.mjs.
import {createRouteEngine} from '../../editor/route-engine.js';
import {createCommand,CommandTypes} from '../../editor/command-types.js';
import {catalogueCornerQuery,catalogueBendFromResolution} from '../../hud/catalogue-corner.js';
import {createSteelMemberRoute} from '../../core/engineering/steel-member.js';
import {loadCatalogue} from './catalogue.mjs';
const T=CommandTypes,run=(e,type,payload)=>e.executePrepared([createCommand(type,payload,{source:'designer-model'})]);
export const newEngine=()=>createRouteEngine();
export const routeOf=(e,id)=>e.getRoutes().find(r=>r.id===id);
const at=(x,y,z)=>({x,y,z}),dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
export {at,dist};

/** Draws a line point by point with a catalogue elbow at every corner, as the pipe tool does. */
export async function drawLine(engine,{id,points,spec,elbow='LR'}){
 const {resolver}=await loadCatalogue();
 await run(engine,T.ROUTE_START,{...points[0],routeId:id,spec});
 for(const to of points.slice(1)){
  const route=routeOf(engine,id),anchor=route.nodes.at(-1),query=route.segments.length?catalogueCornerQuery(route,anchor,to,{cornerMode:'catalogue',elbowSubtype:elbow,elbowEndType:'BW'}):null;
  const bend=query?catalogueBendFromResolution(query,resolver.resolveComponent(query,{publish:false})):null;
  if(bend?.sourceWarning)throw Error(bend.sourceWarning);
  await run(engine,T.ROUTE_SEGMENT_ADD,{routeId:id,to,mergeCollinear:true,...(bend?{bend}:{})});
 }
 return routeOf(engine,id);
}
const onSpan=(p,a,b)=>{const L=dist(a,b),s=((p.x-a.x)*(b.x-a.x)+(p.y-a.y)*(b.y-a.y)+(p.z-a.z)*(b.z-a.z))/L,off=dist(p,{x:a.x+(b.x-a.x)*s/L,y:a.y+(b.y-a.y)*s/L,z:a.z+(b.z-a.z)*s/L});return off<.01&&s>-.01&&s<L+.01?s:null;};
/** The pipe that carries a point, and how far along it the point is. */
export function pipeAt(engine,id,point){
 const r=routeOf(engine,id),n=new Map(r.nodes.map(n=>[n.id,n]));
 for(const s of r.segments){const station=onSpan(point,n.get(s.from),n.get(s.to));if(station!==null)return {segmentId:s.id,stationMm:station};}
 throw Error('No pipe of '+id+' at '+JSON.stringify(point));
}
/** A flanged valve with weld-neck flanges and spiral gaskets, its centre at the point. */
export async function addValveSet(engine,{line,point,tag,subtype='GATE',size='150',rating='150',facing='RF',gasketMm=3.3}){
 const {row}=await loadCatalogue();
 await run(engine,T.INSERT_PIPE_ATTACHMENT,{id:tag,component:'VALVE',routeId:line,...pipeAt(engine,line,point),assembly:{kind:'FLANGED_VALVE',valve:row('VALVE',{subtype,size,rating,facing,endType:'FLANGED'}),flange:row('FLANGE',{subtype:'WN',size,rating,facing}),gasket:row('GASKET',{subtype:'SPIRAL_WOUND',size,rating,facing}),installedGasketMm:gasketMm}});
}
export async function addTee(engine,{line,point,id,size='150',branchSize='100',schedule='40',direction}){
 const {row}=await loadCatalogue(),r=row('FITTING',{component:'TEE',size,branchSize,schedule}),pipe=s=>row('PIPE',{size:s,schedule});
 // A butt-weld tee has the ends of the pipe with the same schedule.
 await run(engine,T.INSERT_PIPE_ATTACHMENT,{id,component:'TEE',routeId:line,...pipeAt(engine,line,point),subtype:r.subtype,size,branchSize,schedule,endType:'BW',length:r.length,branchLength:r.branchCenterToEnd,branchCenterToEnd:r.branchCenterToEnd,odMm:pipe(size).odMm,wallThicknessMm:pipe(size).wallThicknessMm,branchOdMm:pipe(branchSize).odMm,branchWallThicknessMm:pipe(branchSize).wallThicknessMm,branchDirection:direction});
 return routeOf(engine,line).engineering.find(e=>e.id===id);
}
export async function addSupport(engine,{line,point,id,type='REST'}){await run(engine,T.INSERT_PIPE_ATTACHMENT,{id,component:'SUPPORT',routeId:line,...pipeAt(engine,line,point),supportType:type,subtype:'SHOE',name:id});}
export const joinLines=(engine,a,b)=>engine.executeNetwork({type:'link',a,b});

// ---- Sketch of L-101 ----
export const L101={
 corners:[at(0,0,1000),at(0,0,2500),at(6000,0,2500),at(6000,3250,2500),at(6000,3250,4500),at(18000,3250,4500),at(19000,4250,4500),at(23000,4250,4500)],
 hv07:at(3000,0,2500),hv08:at(7000,3250,4500),branch:at(12000,3250,4500),
 shoes:[at(1000,0,2500),at(6000,1500,2500),at(9000,3250,4500),at(15000,3250,4500),at(21000,4250,4500)],
 branchLine:[at(12000,3250,7000),at(12000,6250,7000)],
};
/** J1: the bare line. TP-1 is the end of an existing pipe, which stays as it is. */
export async function sketchL101(engine,{size='150',schedule='40',rating='150'}={}){
 const spec=p=>({size,schedule,rating,pipelineRef:p});
 await run(engine,T.ROUTE_POLYLINE_CREATE,{routeId:'TP-1',points:[at(0,0,0),L101.corners[0]],spec:spec('L-100')});
 await drawLine(engine,{id:'L-101',points:L101.corners,spec:spec('L-101')});
 await joinLines(engine,{routeId:'TP-1',nodeId:routeOf(engine,'TP-1').nodes.at(-1).id},{routeId:'L-101',nodeId:routeOf(engine,'L-101').nodes[0].id});
}
/** J2: two flanged gate valves, a DN 100 branch and five shoes. */
export async function finishL101(engine){
 await addValveSet(engine,{line:'L-101',point:L101.hv07,tag:'HV-07'});
 await addValveSet(engine,{line:'L-101',point:L101.hv08,tag:'HV-08'});
 const tee=await addTee(engine,{line:'L-101',point:L101.branch,id:'TEE-1',direction:'Z+'}),port=routeOf(engine,'L-101').nodes.find(n=>n.id===tee.ports.branch);
 await drawLine(engine,{id:'L-118',points:[at(port.x,port.y,port.z),...L101.branchLine],spec:{size:'100',schedule:'40',rating:'150',pipelineRef:'L-118'}});
 await joinLines(engine,{routeId:'L-101',nodeId:port.id},{routeId:'L-118',nodeId:routeOf(engine,'L-118').nodes[0].id});
 for(const [i,point] of L101.shoes.entries())await addSupport(engine,{line:'L-101',point,id:'S-'+(i+1)});
}

// ---- Sketch of the frame ----
export const FRAME={across:[0,6000,12000,18000,24000],along:[0,8000],levels:[4500,8000],column:'UC 203x203x46',beam:'UB 254x146x31',secondary:'UB 203x133x25',brace:'EA 90x90x8'};
const steel=(id,section,start,end,mark)=>createSteelMemberRoute({id,section,start,end,grade:'S355',mark});
/** J8: 10 columns, 26 main beams, 16 secondary beams and 16 braces, with all ends cut back. */
export async function sketchFrame(engine,{across=FRAME.across,along=FRAME.along,levels=FRAME.levels,column=FRAME.column,beam=FRAME.beam,secondary=FRAME.secondary,brace=FRAME.brace}={}){
 const add=[],number={C:0,B:0,S:0,X:0},put=(kind,section,a,b)=>{const mark=kind+(++number[kind]);add.push(steel('steel:'+mark,section,a,b,mark));},top=levels.at(-1);
 for(const x of across)for(const y of along)put('C',column,at(x,y,0),at(x,y,top));
 for(const z of levels){
  for(const x of across)put('B',beam,at(x,along[0],z),at(x,along[1],z));
  for(const y of along)for(let i=1;i<across.length;i++)put('B',beam,at(across[i-1],y,z),at(across[i],y,z));
  for(let i=1;i<across.length;i++)for(const part of [1/3,2/3]){const y=along[0]+(along[1]-along[0])*part;put('S',secondary,at(across[i-1],y,z),at(across[i],y,z));}
 }
 for(const y of along)for(const i of [1,across.length-1])for(const [low,high] of [[0,levels[0]],[levels[0],levels[1]]]){
  put('X',brace,at(across[i-1],y,low),at(across[i],y,high));put('X',brace,at(across[i-1],y,high),at(across[i],y,low));}
 await engine.executeAsync(createCommand(T.EDIT_STEEL_MEMBERS,{operation:'add',add},{source:'designer-model'}));
 await engine.executeAsync(createCommand(T.EDIT_STEEL_MEMBERS,{operation:'fit',routeIds:add.map(r=>r.id)},{source:'designer-model'}));
 return add.map(r=>r.id);
}
/** Stress model: a pipe rack of 101 frames with 3 levels, 606 columns and 903 beams, all ends cut back. */
export async function buildRack(engine,{frames=101,bay=6000,width=8000,levels=[4500,7500,10500],column='UC 203x203x46',beam='UB 254x146x31'}={}){
 const add=[];let c=0,b=0;
 for(let i=0;i<frames;i++)for(const y of [0,width]){let low=0;for(const z of levels){add.push(steel('steel:C'+(++c),column,at(i*bay,y,low),at(i*bay,y,z),'C'+c));low=z;}}
 for(const z of levels){for(let i=0;i<frames;i++)add.push(steel('steel:B'+(++b),beam,at(i*bay,0,z),at(i*bay,width,z),'B'+b));for(let i=1;i<frames;i++)for(const y of [0,width])add.push(steel('steel:B'+(++b),beam,at((i-1)*bay,y,z),at(i*bay,y,z),'B'+b));}
 await engine.executeAsync(createCommand(T.EDIT_STEEL_MEMBERS,{operation:'add',add},{source:'designer-model'}));
 await engine.executeAsync(createCommand(T.EDIT_STEEL_MEMBERS,{operation:'fit',routeIds:add.filter(r=>r.id.startsWith('steel:B')).map(r=>r.id)},{source:'designer-model'}));
 return add.map(r=>r.id);
}
