import {captureNetworkTransaction,prepareNetworkTransaction} from '../../core/engineering/network-transaction.js';
import {linePropertyFields} from '../../core/engineering/line-property-transaction.js';
import {createProject,validateProject} from '../../core/engineering/project-format.js';
import {registerDefaultRouteHandlers} from '../../editor/route-engine-handlers.js';
import {CommandTypes,createCommand} from '../../editor/command-types.js';
import {encodeIndexedPage,INDEXED_PAGE_BYTES,readIndexedPage} from '../../formats/engineering/indexed-project-package.js';
import {encodeIndexedField,indexedRouteSummary} from '../../formats/engineering/indexed-project-layout.js';
import {connectedIndexedRoutes,readIndexedEditScope} from './indexed-project-view.js';

const xyz=['x','y','z'];
const fields=new Map(linePropertyFields.map(([key,,type])=>[key,type]));
const json=value=>JSON.stringify(value);
const locked=row=>row?.fixed===true||row?.locked===true;
const shiftedKinds=new Set(['translate','node']);

function requestedCommand(intent){
 const {routeId,kind}=intent;
 if(typeof routeId!=='string'||!routeId)throw Error('Choose an indexed route');
 if(kind==='line'){
  const routeIds=Array.isArray(intent.routeIds)?[...new Set([routeId,...intent.routeIds])]:[routeId];
  if(routeIds.some(id=>typeof id!=='string'||!id))throw Error('Invalid indexed line scope');
  const values=(intent.values||[]).map(({key,value})=>{
   if(!fields.has(key)||value!==null&&(fields.get(key)==='number'?!Number.isFinite(value):typeof value!=='string')||
    typeof value==='string'&&value.length>512)throw Error('Invalid indexed line property: '+key);
   return {key,value};
  });
  if(!values.length)throw Error('Enter a line property change');
  return {type:'editLineProperties',routeId,routeIds,values};
 }
 if(!shiftedKinds.has(kind)||!xyz.every(axis=>Number.isFinite(intent.xyz?.[axis])))throw Error('Enter valid XYZ coordinates or offsets');
 const {x,y,z}=intent.xyz;
 if(kind==='translate')return {type:'translate',routeId,dx:x,dy:y,dz:z};
 if(typeof intent.nodeId!=='string'||!intent.nodeId)throw Error('Choose an authored route node');
 return {type:'nodeEdit',routeId,commands:[createCommand(CommandTypes.ROUTE_NODE_MOVE,{routeId,nodeId:intent.nodeId,absolute:{x,y,z}},{source:'indexed-project'})]};
}

async function stageBlock(view,block,before,after,changes,budget,signal){
 const previous=json(before),next=json(after);
 if(previous===next)return;
 const raw=encodeIndexedField(after);
 if(raw.length>block.pages.length*INDEXED_PAGE_BYTES)throw Error('The edit exceeds this indexed record slot. Use a smaller edit scope.');
 budget.reserve(raw.length*2);
 // Keep page identities and prefer the original byte boundaries so an edit
 // changes only pages containing the replaced values.
 let at=0;
 for(const [index,key] of block.pages.entries()){
  const prior=await view.part(key),left=block.pages.length-index-1;
  const minimum=Math.max(0,raw.length-at-left*INDEXED_PAGE_BYTES);
  const count=left===0?raw.length-at:Math.max(minimum,Math.min(prior.raw,raw.length-at));
  const bytes=count?raw.subarray(at,at+count):new Uint8Array([32]);at+=count;
  const old=await readIndexedPage(prior,signal);
  if(old.length===bytes.length&&old.every((n,i)=>n===bytes[i]))continue;
  const part=await encodeIndexedPage(bytes,signal);
  changes.push({key,before:view.reference(key),part});
 }
}

function routeHead(route,layout){
 const head={...route};for(const field of layout.fields)delete head[field.key];return head;
}

async function stageRoute(view,before,after,changes,budget,signal){
 const layout=view.routes.get(before.id);
 await stageBlock(view,layout.header.blocks[0],routeHead(before,layout),routeHead(after,layout),changes,budget,signal);
 for(const field of layout.fields){
  const old=before[field.key],next=after[field.key];
  if(old===next)continue;
  if(old.length!==next.length||old.some((row,i)=>row.id!==next[i]?.id))throw Error('This command changes the indexed record order or topology');
  let at=0;
  for(const block of field.blocks){
   const end=at+block.count;
   await stageBlock(view,block,old.slice(at,end),next.slice(at,end),changes,budget,signal);at=end;
  }
 }
}

function validateMovedRoutes(state,prepared){
 const originals=new Map(state.model.routes.map(r=>[r.id,r]));
 for(const route of prepared.routes){
  const before=originals.get(route.id);
  if(!before||before.nodes.length!==route.nodes.length)throw Error('The edit changes the indexed route topology');
  const nodes=new Map(route.nodes.map(n=>[n.id,n]));
  for(const old of before.nodes){
   const next=nodes.get(old.id);
   if(!next||xyz.some(k=>!Number.isFinite(next[k])))throw Error('The edit produces an invalid route node');
   if((locked(before)||locked(old))&&xyz.some(k=>old[k]!==next[k]))throw Error('The edit would move fixed route geometry: '+route.id+' / '+old.id);
  }
  for(const s of route.segments){
   const a=nodes.get(s.from),b=nodes.get(s.to);
   if(!a||!b||Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)<=1e-6)throw Error('The edit would collapse an indexed span: '+s.id);
  }
 }
 const components=new Map(state.model.components.map(c=>[c.id,c]));
 for(const next of prepared.components){
  const before=components.get(next.id);
  if(!before||locked(before)&&json(before.geometry)!==json(next.geometry))throw Error('The edit would move fixed equipment: '+next.id);
 }
}

export async function prepareIndexedEdit(view,index,intent,signal){
 registerDefaultRouteHandlers();
 const command=requestedCommand(intent),moves=shiftedKinds.has(intent.kind),ids=moves?connectedIndexedRoutes(index,[command.routeId]):new Set(command.routeIds);
 const budget=view.budget(),{model,componentBlocks}=await readIndexedEditScope(view,index,ids,budget,signal);
 // The shared preparer makes short-lived record copies. Set aside space for
 // those before invoking it. Its inputs include all explicitly connected routes.
 budget.reserve(Math.ceil(budget.peak/2));
 validateProject(createProject({model}));
 const state={model,selection:{ids:[],activeRouteId:command.routeId}},capture=captureNetworkTransaction(state,command);
 const prepared=prepareNetworkTransaction(capture);
 if(prepared.connections!==model.connections||prepared.removedRouteIds?.length||prepared.removedComponentIds?.length){
  throw Error('This command changes indexed connection or occurrence identities');
 }
 if(moves){
  if(prepared.warnings.length)throw Error(prepared.warnings.join(' · '));
  validateMovedRoutes(state,prepared);
 }
 const changes=[],routes=[],originals=new Map(model.routes.map(r=>[r.id,r]));
 for(const route of prepared.routes){
  const before=originals.get(route.id);if(!before)throw Error('Indexed route creation requires a different command');
  await stageRoute(view,before,route,changes,budget,signal);
  const summary=indexedRouteSummary(route),old=view.summary(route.id);
  if(json(old)!==json(summary))routes.push({before:old,after:summary});
 }
 const updates=new Map(prepared.components.map(c=>[c.id,c]));
 for(const [block,before] of componentBlocks){
  if(before.some(c=>updates.has(c.id)))await stageBlock(view,block,before,before.map(c=>updates.get(c.id)||c),changes,budget,signal);
 }
 if(!changes.length)throw Error('The selected indexed records already have these values');
 return {changes,routes,scope:[...ids],peak:budget.peak,warnings:prepared.warnings,
  label:intent.kind==='line'?'Edit line properties':intent.kind==='node'?'Move route node':'Translate connected routes'};
}
