import {fittingRefs} from '../../core/engineering/legacy-fitting-ports.js';
import {scopedComponentRouteIds} from '../../core/engineering/network-record-index.js';
import {applyIndexedEntries,indexedRouteSummary,indexLayoutPages,makeIndexedBudget,readIndexedBlock,readIndexedField,readIndexedRoute} from '../../formats/engineering/indexed-project-layout.js';

const arrayHasId=row=>typeof row?.id==='string'&&row.id.length>0;
const keysOf=link=>{
 if(![link?.a,link?.b].every(ref=>typeof ref?.routeId==='string'&&typeof ref?.nodeId==='string'))throw Error('Malformed indexed network connection');
 return [link.a.routeId,link.b.routeId];
};

export class IndexedProjectView{
 constructor(base,state,recovery,limit,routes){
  this.base=base;this.state=state;this.recovery=recovery;this.limit=limit;
  this.routes=applyIndexedEntries(routes,state.layout?.routes);
  this.modelFields=applyIndexedEntries(base.manifest.modelFields.map(f=>[f.key,f]),state.layout?.fields);
  this.manifest=base.manifest;this.summaries=new Map((state.summaries||[]).map(r=>[r.id,r]));
 }
 get directoryBytes(){return this.base.directoryBytes;}
 reference(key){return this.state.overrides[key]??key;}
 partFor(ref){return typeof ref==='string'?this.base.part(ref):this.recovery.page(ref);}
 part(key){return this.partFor(this.reference(key));}
 budget(){return makeIndexedBudget(this.limit);}
 field(name){return this.modelFields.get(name);}
 routeLayout(id){return {...this.routes.get(id),...this.summary(id)};}
 pageKeys(){return indexLayoutPages(this.manifest.projectFields,[...this.modelFields.values()],this.routes);}
 summary(id){
  const entry=this.summaries.get(id)||this.routes.get(id);
  if(!entry)throw Error('Indexed route does not exist: '+id);
  const {line,bounds,nodes,spans,pipes}=entry;return {id,line,bounds,nodes,spans,pipes};
 }
 async route(id,budget,signal){
  const layout=this.routes.get(id);if(!layout)throw Error('Connected route is missing: '+id);
  const route=await readIndexedRoute(this,layout,budget,signal),summary=this.summary(id),actual=indexedRouteSummary(route);
  if(JSON.stringify(actual)!==JSON.stringify(summary))throw Error('Indexed route bounds or name disagree with its authored records');
  return route;
 }
 async block(block,budget,signal){
  const rows=await readIndexedBlock(this,block,budget,signal);
  if(!Array.isArray(rows)||rows.length!==block.count)throw Error('Indexed record block count mismatch');return rows;
 }
 async *rows(name,signal){
  for(const block of this.field(name)?.blocks||[]){
   const budget=this.budget(),rows=await this.block(block,budget,signal);
   yield {block,rows,peak:budget.peak};
  }
 }
}

// Read the relatively small relational tables once per topology. The index is
// built from verified authoritative records so a directory hint cannot hide a
// connected page or a fixed component from an edit.
export async function indexProjectRelations(source,signal){
 const components=new Map(),connections=new Map(),neighbors=new Map(),locations=new Map(),equipment=new Map();
 let bytes=0,peak=0;
 function register(table,ids,block){
  for(const id of new Set(ids)){
   if(!table.has(id))table.set(id,new Set());table.get(id).add(block);
  }
 }
 function join(ids){
  const [first,...rest]=new Set(ids);
  for(const second of rest){
   if(!neighbors.has(first))neighbors.set(first,new Set());neighbors.get(first).add(second);
   if(!neighbors.has(second))neighbors.set(second,new Set());neighbors.get(second).add(first);
  }
 }
 function account(id,keys){
  bytes+=192+2*id.length+keys.reduce((n,k)=>n+2*k.length+96,0);
  if(bytes>32*1024*1024)throw Error('Indexed relationship metadata exceeds the supported directory size');
 }
 const seen=new Set();
 for await(const batch of source.rows('connections',signal)){
  peak=Math.max(peak,batch.peak);
  for(const link of batch.rows){
   if(!arrayHasId(link)||seen.has(link.id))throw Error('Invalid or duplicate indexed connection ID');
   seen.add(link.id);const ids=keysOf(link);account(link.id,ids);register(connections,ids,batch.block);join(ids);
  }
 }
 for await(const batch of source.rows('components',signal)){
  peak=Math.max(peak,batch.peak);
  for(const part of batch.rows){
   if(!arrayHasId(part)||locations.has(part.id))throw Error('Invalid or duplicate indexed component ID');
   const ids=scopedComponentRouteIds(part),parent=part.metadata?.shellJoint?.shellId||part.metadata?.vesselMount?.vesselId;
   const family=parent||(part.type==='EQUIPMENT-SHELL'?part.id:null);
   account(part.id,[...ids,...(family?[family]:[])]);register(components,ids,batch.block);join(fittingRefs(part).map(ref=>ref.routeId));
   if(family)register(equipment,[family],batch.block);
   locations.set(part.id,{block:batch.block,family});
  }
 }
 return {components,connections,neighbors,locations,equipment,bytes,peak};
}

export function connectedIndexedRoutes(index,roots){
 const seen=new Set(roots),queue=[...seen];
 for(const id of queue)for(const next of index.neighbors.get(id)||[])if(!seen.has(next)){seen.add(next);queue.push(next);}
 return seen;
}

async function scopeRows(source,index,ids,relevant,budget,signal){
 const blocks=new Set(),rows=[],storage=new Map();
 for(const id of ids)for(const block of index.get(id)||[])blocks.add(block);
 for(const block of blocks){
  const batch=await source.block(block,budget,signal);
  const accepted=batch.filter(row=>relevant(row).some(id=>ids.has(id)));
  rows.push(...accepted);if(accepted.length)storage.set(block,batch);
 }
 return {rows,storage};
}

export async function readIndexedEditScope(source,index,ids,budget,signal){
 const routes=[];
 for(const key of ids)routes.push(await source.route(key,budget,signal));
 const components=await scopeRows(source,index.components,ids,scopedComponentRouteIds,budget,signal);
 const connections=await scopeRows(source,index.connections,ids,keysOf,budget,signal);
 const model={routes,components:components.rows,connections:connections.rows,guides:[]};
 for(const name of ['specifications','materials','propertySchema','projectDefaults']){
  const field=source.field(name);if(field)model[name]=await readIndexedField(source,field,budget,signal);
 }
 return {model,componentBlocks:components.storage};
}
