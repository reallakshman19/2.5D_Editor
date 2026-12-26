import {createProject,validateProject} from '../../core/engineering/project-format.js';
import {productionTeePlacement,prepareProductionTee} from '../../core/engineering/production-tee.js';
import {screenPlacementPipeEnvelopes} from '../../core/engineering/placement-pipe-clearance.js';
import {resolveTeeRunPick,teePickOptions} from '../../core/engineering/tee-run-pick.js';
import {readIndexedEditScope} from './indexed-project-view.js';
import {stageIndexedTopology} from './indexed-project-topology.js';

const pipe=s=>!s.kind||s.kind==='PIPE';
const sameDistance=1e-6;
const closest=(a,b,x,y,mode)=>{
 if(mode==='CORNER'){
  const start=Math.hypot(x-a.x,y-a.y),end=Math.hypot(x-b.x,y-b.y);
  return {distance:Math.min(start,end),station:start<=end?0:Math.hypot(b.x-a.x,b.y-a.y,b.z-a.z)};
 }
 const dx=b.x-a.x,dy=b.y-a.y,den=dx*dx+dy*dy;
 const t=den?Math.max(0,Math.min(1,((x-a.x)*dx+(y-a.y)*dy)/den)):0;
 return {distance:Math.hypot(x-a.x-dx*t,y-a.y-dy*t),station:t*Math.hypot(dx,dy,b.z-a.z)};
};

export async function pickIndexedTeeRuns(view,{point,tolerance,routeId,segmentId,mode},signal){
 const exact=typeof routeId==='string'&&typeof segmentId==='string';
 if(!exact&&(!Number.isFinite(point?.x)||!Number.isFinite(point?.y)||!Number.isFinite(tolerance)||tolerance<=0)){
  throw Error('Pick a pipe in the indexed plan');
 }
 const limit=20,items=[],failures=new Set();
 let peak=0,nearest=Infinity,overflow=false;
 for(const id of exact?[routeId]:view.routes.keys()){
  const bounds=view.summary(id).bounds;
  if(!exact&&(!bounds||point.x<bounds[0]-tolerance||point.x>bounds[3]+tolerance||
   point.y<bounds[1]-tolerance||point.y>bounds[4]+tolerance))continue;
  const budget=view.budget(),route=await view.route(id,budget,signal);
  budget.reserve(route.nodes.length*64+route.segments.length*48);
  const nodes=new Map(route.nodes.map(n=>[n.id,n])),model={routes:[route]};
  for(const s of route.segments){
   if(!pipe(s)||exact&&s.id!==segmentId)continue;
   const a=nodes.get(s.from),b=nodes.get(s.to);
   if(!a||!b)continue;
   const hit=exact?{distance:0,station:Math.hypot(b.x-a.x,b.y-a.y,b.z-a.z)/2}:closest(a,b,point.x,point.y,mode);
   if(!exact&&(hit.distance>tolerance||hit.distance>nearest+sameDistance))continue;
   try{
    const item=resolveTeeRunPick(model,{...hit,routeId:id,segmentId:s.id});
    if(hit.distance<nearest-sameDistance){nearest=hit.distance;items.length=0;overflow=false;}
    const options=teePickOptions(item,mode,{exact});
    if(items.length+options.length>limit)overflow=true;
    else items.push(...options);
   }catch(error){failures.add(error.message);}
  }
  peak=Math.max(peak,budget.peak);
 }
 if(overflow)return {items:[],message:'Too many co-located spans. Enter the intended span ID.',peak};
 return {items,message:[...failures].join('. ')||'No eligible pipe span at this point.',peak};
}

async function screenIndexedTee(view,model,placement,held,signal){
 const scope=new Map(model.routes.map(route=>[route.id,route]));
 const totals={method:'Straight pipe capsule screen',compared:0,unknownPipeEnvelopes:0,
  unassessedFittings:view.field('components')?.blocks.reduce((sum,b)=>sum+b.count,0)??0};
 let peak=held;
 for(const id of view.routes.keys()){
  signal?.throwIfAborted();
  const budget=view.budget();budget.reserve(held);
  const route=scope.get(id)??await view.route(id,budget,signal);
  budget.reserve(route.nodes.length*96+route.segments.length*256);
  const check=screenPlacementPipeEnvelopes({routes:[route]},placement.pieces,placement.ignore);
  totals.compared+=check.compared;totals.unknownPipeEnvelopes+=check.unknownPipeEnvelopes;
  totals.unassessedFittings+=check.unassessedFittings;
  peak=Math.max(peak,budget.peak);
 }
 return {clearance:totals,peak};
}

export async function prepareIndexedTee(view,index,input,signal){
 const refs=input?.host?[input.host]:input?.corner;
 if(!Array.isArray(refs)||refs.length!==(input.host?1:3)||Boolean(input.host)===Boolean(input.corner)||
    refs.some(ref=>typeof ref?.routeId!=='string'||!ref.routeId||typeof ref.segmentId!=='string'||!ref.segmentId)){
  throw Error('Select the intended run owner and pipe span before previewing the tee');
 }
 const command={...input,id:'tee-'+crypto.randomUUID()};
 if(view.routes.has(command.id+'/branch'))throw Error('Tee branch identity already exists');
 const ids=new Set(refs.map(ref=>ref.routeId)),budget=view.budget();
 const {model}=await readIndexedEditScope(view,index,ids,budget,signal);
 validateProject(createProject({model}));
 const placement=productionTeePlacement(model,command);
 const screened=await screenIndexedTee(view,model,placement,budget.peak,signal);
 budget.reserve(Math.ceil(budget.peak/2));
 const prepared=prepareProductionTee({command,originals:model.routes,teeGeometry:{...placement.geometry,clearance:screened.clearance},
  projectDefaults:model.projectDefaults,connections:model.connections});
 validateProject(createProject({model:{...model,routes:prepared.routes,connections:[...model.connections,...prepared.branch.links]}}));
 const staged=await stageIndexedTopology(view,model.routes,prepared.routes,prepared.branch.links,budget,signal);
 return {...staged,scope:prepared.routes.map(route=>route.id),routes:[],peak:Math.max(budget.peak,screened.peak),
  warnings:prepared.warnings,change:prepared.branch,label:'Tee and branch'};
}
