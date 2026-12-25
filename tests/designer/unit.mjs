// Stress models: one pipe unit lying on the pipe rack. Everything is made with the commands that the screen uses.
//   Piping: 60 lines DN 25 to 300 in 3 classes, 1,200 pipes, an elbow at every corner, 120 flanged valve sets,
//           90 branches, 40 reducers, 300 supports, 6 sloping lines.
//   Steel:  buildRack in models.mjs, 606 columns and 903 beams.
import {createCommand,CommandTypes as T} from '../../editor/command-types.js';
import {routeOf,at,drawLine,addValveSet,addTee,addSupport,joinLines,pipeAt} from './models.mjs';
import {loadCatalogue} from './catalogue.mjs';
import {createRecordFinder} from '../../core/engineering/part-change-records.js';
import {catalogueOccurrencePayload} from '../../core/engineering/catalogue-authoring.js';
export const UNIT={lines:60,pipes:1200,elbows:626+180-6,sets:120,branches:90,reducers:40,supports:300,sloping:6};
export const CLASSES={
 CS150:{rating:'150',schedule:'40'},
 CS300:{rating:'300',schedule:'80'},
 SS150:{rating:'150',schedule:'10S'},
};
export const SIZES=['25','40','50','80','100','150','200','250','300'];
const SMALLER={25:'20',40:'25',50:'25',80:'50',100:'80',150:'100',200:'150',250:'200',300:'250'};
const LEVELS=[4500,7500,10500],TOP=251.4/2,OD={25:33.4,40:48.3,50:60.3,80:88.9,100:114.3,150:168.3,200:219.1,250:273,300:323.8};
/** Rules for every size: what the class sheet writes. */
export const classValues=({rating,schedule})=>({rating,schedule,catalogueRules:[...SIZES,'20'].flatMap(size=>[
 {component:'PIPE',size,fields:{schedule}},{component:'ELBOW',size,fields:{schedule,subtype:'LR'}},{component:'TEE',size,fields:{schedule}},{component:'REDUCER',size,fields:{schedule,smallSchedule:schedule}},
 {component:'VALVE',size,fields:{rating,facing:'RF',endType:'FLANGED'}},{component:'FLANGE',size,fields:{rating,facing:'RF',subtype:'WN'}},{component:'GASKET',size,fields:{rating,facing:'RF',subtype:'SPIRAL_WOUND'}}])});
export const lineTag=i=>'L-'+(1001+i);
/** Corner points of line i: on the rack along X, with two loops upwards, a riser at both ends and an offset at some. */
function linePoints(i){
 const level=LEVELS[i%3],row=Math.floor(i/3),size=SIZES[(row*2+i)%9],y=600+row*360,z=level+TOP+OD[size]/2,sloping=i>=54,x0=1500,x1=598500;
 if(sloping)return {size,sloping,z,y,points:[at(x0,y,z),at(x1,y,z-3000)]};
 const up=1000+60*row,points=[at(x0,y,z-1400),at(x0,y,z)];
 for(const x of [150000,390000])points.push(at(x,y,z),at(x,y,z+up),at(x+6000,y,z+up),at(x+6000,y,z));
 points.push(at(x1,y,z),at(x1,y,z+1500));
 // Offsets at the start: one more corner on every line, two more on 26 of them.
 points.unshift(at(x0-1200,y,z-1400));if(i<26)points.unshift(at(x0-1200,y,z-2800));
 return {size,sloping,z,y,points};
}
const onLine=(p,x)=>p.sloping?p.points[0].z-(x-p.points[0].x)*3000/(p.points[1].x-p.points[0].x):p.z;
export async function buildUnit(engine,{lines=60,classes=true,progress=()=>{}}={}){
 const {resolver}=await loadCatalogue(),find=createRecordFinder(resolver),names=Object.keys(CLASSES);await find.prepare(['REDUCER']);
 if(classes)for(const name of names)await engine.executeNetwork({type:'saveSpecification',specId:name,values:classValues(CLASSES[name])});
 for(let i=0;i<lines;i++){
  const p=linePoints(i),name=names[(i>>1)%3],{rating,schedule}=CLASSES[name],id=lineTag(i),spec={size:p.size,schedule,rating,pipelineRef:id},spot=x=>at(x,p.y,onLine(p,x));
  await drawLine(engine,{id,points:p.points,spec});
  for(const [k,x] of [36000,300000].entries())await addValveSet(engine,{line:id,point:spot(x),tag:'HV-'+(1001+2*i+k),size:p.size,rating});
  for(const [k,x] of (i<30?[90000,450000]:[90000]).entries()){
   const branch=SMALLER[p.size],tee=await addTee(engine,{line:id,point:spot(x),id:'T-'+(1001+2*i+k),size:p.size,branchSize:branch,schedule,direction:'Z+'}),port=routeOf(engine,id).nodes.find(n=>n.id===tee.ports.branch),bid=id+'-B'+(k+1),rise=700+20*(i%10);
   await drawLine(engine,{id:bid,points:[at(port.x,port.y,port.z),at(port.x,port.y,port.z+rise),at(port.x+2400,port.y,port.z+rise),at(port.x+2400,port.y,port.z+2*rise)],spec:{size:branch,schedule,rating,pipelineRef:bid}});
   await joinLines(engine,{routeId:id,nodeId:port.id},{routeId:bid,nodeId:routeOf(engine,bid).nodes[0].id});
  }
  for(const [k,x] of [12000,60000,120000,240000,360000].entries())await addSupport(engine,{line:id,point:spot(x),id:'PS-'+(1001+5*i+k)});
  if(i<UNIT.reducers){
   const r=find.mate(find.find('REDUCER',{size:p.size,branchSize:SMALLER[p.size],schedule,smallSchedule:schedule,subtype:'CONCENTRIC'}).row),end=p.points.at(-1),place=pipeAt(engine,id,at(end.x,end.y,end.z-500));
   await engine.executePrepared([createCommand(T.INSERT_PIPE_ATTACHMENT,{...catalogueOccurrencePayload(r),id:'R-'+(1001+i),routeId:id,...place,component:'REDUCER'},{source:'designer-model'})]);
  }
  if(classes)await engine.executeNetwork({type:'assignSpecification',routeId:id,specId:name,retain:true});
  if(i%10===9)progress(i+1);
 }
}
export function countUnit(model){
 const pipes=model.routes.filter(r=>!r.id.startsWith('steel:')),count=t=>pipes.reduce((n,r)=>n+(r.engineering||[]).filter(e=>e.type===t).length,0);
 return {lines:pipes.filter(r=>!/-B\d$/.test(r.id)).length,pipes:pipes.reduce((n,r)=>n+r.segments.length,0),elbows:count('ELBOW'),sets:count('VALVE'),branches:count('TEE'),reducers:count('REDUCER'),supports:count('SUPPORT')};
}
