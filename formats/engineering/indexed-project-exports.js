import {inventoryOccurrenceRows} from '../../core/engineering/inventory-occurrences.js';
import {streamRouteComponents} from '../../core/engineering/inventory-projection.js';
import {projectEquipmentJoints} from '../../core/engineering/equipment-joint-projection.js';
import {inventoryCsvLines,OCCURRENCE_COLUMNS} from './export-mto-csv.js';
import {IndexedPackageWriter,readIndexedPage} from './indexed-project-package.js';

const encoder=new TextEncoder();
const abortIf=signal=>{if(signal?.aborted)throw new DOMException('Export canceled','AbortError');};

export async function writeIndexedSnapshot(view,sink,{signal,onProgress=()=>{}}={}){
 const writer=new IndexedPackageWriter(sink,signal),archive=new Map(),pages=view.pageKeys();
 let done=0;
 for(const key of pages){
  const part=await view.part(key);await readIndexedPage(part,signal,{decode:false});await writer.add(key,part);
  onProgress({kind:'pages',done:++done,total:pages.size});
 }
 async function archivePage(ref){
  if(ref===null)return null;
  const signature=JSON.stringify(ref);
  if(!archive.has(signature)){
   const key='a'+archive.size,part=await view.partFor(ref);
   await readIndexedPage(part,signal,{decode:false});await writer.add(key,part);archive.set(signature,key);
  }
  return archive.get(signature);
 }
 async function history(rows){
  const output=[];
  for(const row of rows){
   const pages=[];
   for(const {key,before,after} of row.pages)pages.push({key,before:await archivePage(before),after:await archivePage(after)});
   output.push({label:row.label,pages,routes:row.routes,...(row.layout?{layout:row.layout}:{})});
  }
  return output;
 }
 const routes=[...view.routes.keys()].map(id=>view.routeLayout(id));
 return writer.finish({name:view.state.name,revision:view.state.revision,routes,projectFields:view.manifest.projectFields,
  modelFields:[...view.modelFields.values()],history:{undo:await history(view.state.undo),redo:await history(view.state.redo)}});
}

const whitespace=n=>n===32||n===9||n===10||n===13;
const text=(sink,value)=>sink.write(encoder.encode(value));

async function writeRowsBlock(view,block,sink,signal){
 let first=true,pending=null,end=0;
 for(const key of block.pages){
  let bytes=await readIndexedPage(await view.part(key),signal);
  if(first){if(bytes[0]!==91)throw Error('Indexed record list has no opening bracket');bytes=bytes.subarray(1);first=false;}
  let last=bytes.length;while(last&&whitespace(bytes[last-1]))last--;
  if(!last)continue;
  if(pending)await sink.write(pending);pending=bytes;end=last;
 }
 if(!pending||pending[end-1]!==93)throw Error('Indexed record list has no closing bracket');
 await sink.write(pending.subarray(0,end-1));
}

async function writeValue(view,field,sink,signal){
 if(field.kind==='value'){
  for(const key of field.blocks[0].pages)await sink.write(await readIndexedPage(await view.part(key),signal));
 }else{
  await text(sink,'[');
  for(const [i,block] of field.blocks.entries()){
   if(i)await text(sink,',');await writeRowsBlock(view,block,sink,signal);
  }
  await text(sink,']');
 }
}

// Reconstruct the resident interchange model without creating a resident
// object. History has a different authority and is carried by indexed saves.
export async function writeIndexedModelJson(view,sink,{signal,onProgress=()=>{}}={}){
 const root=view.manifest.projectFields.filter(f=>f.key!=='history');
 await text(sink,'{');
 for(const f of root){await text(sink,JSON.stringify(f.key)+':');await writeValue(view,f,sink,signal);await text(sink,',');}
 await text(sink,'"model":{');
 for(const f of view.modelFields.values()){await text(sink,JSON.stringify(f.key)+':');await writeValue(view,f,sink,signal);await text(sink,',');}
 await text(sink,'"routes":[');
 let done=0;
 for(const r of view.routes.values()){
  if(done)await text(sink,',');
  // The header can span text slices. Remove just its closing brace before
  // appending the route's record tables.
  let pending=null,end=0;
  for(const key of r.header.blocks[0].pages){
   const bytes=await readIndexedPage(await view.part(key),signal);
   let last=bytes.length;while(last&&whitespace(bytes[last-1]))last--;
   if(!last)continue;if(pending)await sink.write(pending);pending=bytes;end=last;
  }
  if(!pending||pending[end-1]!==125)throw Error('Indexed route has no closing header brace');
  await sink.write(pending.subarray(0,end-1));
  for(const f of r.fields){await text(sink,','+JSON.stringify(f.key)+':');await writeValue(view,f,sink,signal);}
  await text(sink,'}');onProgress({kind:'routes',done:++done,total:view.routes.size});
 }
 await text(sink,']}}');return {routes:done,history:'Indexed undo history is carried by Save indexed project'};
}

async function inlineOccurrence(view,index,part,held,signal){
 const family=index.locations.get(part.id)?.family;
 if(!family)return {record:part,peak:held};
 const budget=view.budget(),related=[];
 budget.reserve(held);
 for(const block of index.equipment.get(family)||[]){
  for(const row of await view.block(block,budget,signal))if(index.locations.get(row.id)?.family===family)related.push(row);
 }
 const record=projectEquipmentJoints(related).find(c=>c.id===part.id)||part;
 return {record,peak:budget.peak};
}

export async function writeIndexedOccurrenceCsv(view,index,sink,{signal,onProgress=()=>{}}={}){
 let pending=[],chars=0,count=0,done=0,peak=0;
 async function flush(){
  if(!pending.length)return;
  await text(sink,pending.join(''));pending=[];chars=0;
 }
 async function append(rows,includeHeader){
  for(const line of inventoryCsvLines(rows,OCCURRENCE_COLUMNS,{includeHeader})){
   abortIf(signal);pending.push(line);chars+=line.length;if(chars>=32*1024)await flush();count++;
  }
 }
 await append([],true);
 for(const {id} of view.routes.values()){
  const budget=view.budget(),route=await view.route(id,budget,signal);
  await append(inventoryOccurrenceRows(streamRouteComponents(route),'route:'+id,route),false);
  peak=Math.max(peak,budget.peak);onProgress({kind:'routes',done:++done,total:view.routes.size});
 }
 for await(const {rows,peak:rowPeak} of view.rows('components',signal)){
  for(const part of rows){
   const {record,peak:combined}=await inlineOccurrence(view,index,part,rowPeak,signal);
   await append(inventoryOccurrenceRows([record],'inline'),false);peak=Math.max(peak,combined);
  }
 }
 await flush();return {routes:done,occurrences:count-1,peak};
}
