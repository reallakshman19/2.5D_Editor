import {PROJECT_FORMAT,PROJECT_VERSION,portableProject} from '../../core/engineering/project-format.js';
import {IndexedPackageWriter,INDEXED_PAGE_BYTES,encodeIndexedPage,indexedJsonBytes,parseIndexedJson,readIndexedPage} from './indexed-project-package.js';

const routeTables=['nodes','segments','engineering'];
const pageKey=/^p[0-9]+$/;
const id=value=>typeof value==='string'&&value.length>0&&value.length<=4096;
const nonnegative=n=>Number.isSafeInteger(n)&&n>=0;
const expectedCollections=new Set(['components','connections','guides','specifications','materials','objectFiles']);
const copyDefined=object=>Object.entries(object).filter(([,value])=>value!==undefined);
const encoder=new TextEncoder();

export function indexedRouteSummary(route){
 const bounds=[Infinity,Infinity,Infinity,-Infinity,-Infinity,-Infinity];
 for(const n of route.nodes){
  for(const [i,key] of ['x','y','z'].entries()){
   if(!Number.isFinite(n[key]))throw Error('Invalid route coordinate: '+route.id+' / '+n.id);
   bounds[i]=Math.min(bounds[i],n[key]);bounds[i+3]=Math.max(bounds[i+3],n[key]);
  }
 }
 return {id:route.id,line:String(route.spec?.pipeline||route.spec?.pipelineRef||route.id),bounds:route.nodes.length?bounds:null,
  nodes:route.nodes.length,spans:route.segments.length,pipes:route.segments.reduce((n,s)=>n+Number(!s.kind||s.kind==='PIPE'),0)};
}

// Use the same record boundaries for new files and copy-on-write fields.
export function makeIndexedFieldWriter(writePage){
 async function block(text,count){
  const pages=[];
  // Slice code points before UTF-8 encoding. Gzip chunks can end anywhere in
  // the bytes because a block's fragments are joined before JSON decoding.
  for(let start=0;start<text.length;){
   let end=Math.min(text.length,start+Math.floor(INDEXED_PAGE_BYTES/3));
   const last=text.charCodeAt(end-1);if(end<text.length&&last>=0xd800&&last<=0xdbff)end--;
   pages.push(await writePage(encoder.encode(text.slice(start,end))));start=end;
  }
  return {pages,count};
 }
 return async function field(key,value){
  if(!Array.isArray(value))return {key,kind:'value',blocks:[await block(JSON.stringify(value),1)]};
  const blocks=[];let records=[],size=2;
  async function flush(){if(records.length){blocks.push(await block('['+records.join(',')+']',records.length));records=[];size=2;}}
  for(let i=0;i<value.length;i++){
   const text=JSON.stringify(value[i])??'null',length=encoder.encode(text).length;
   if(size+length+1>INDEXED_PAGE_BYTES/2)await flush();
   records.push(text);size+=length+1;
  }
  await flush();return {key,kind:'rows',blocks};
 };
}

// Opaque values can be saved and exported in fragments without decoding them.
export async function writeIndexedProject(project,sink,{signal,onProgress=()=>{}}={}){
 const portable=portableProject(project),writer=new IndexedPackageWriter(sink,signal),routes=[];
 let nextPage=0;
 const field=makeIndexedFieldWriter(async raw=>{
  const key='p'+nextPage++;await writer.add(key,await encodeIndexedPage(raw,signal));return key;
 });
 const projectFields=[],modelFields=[];
 for(const [key,value] of copyDefined(portable))if(key!=='model')projectFields.push(await field(key,value));
 for(const [key,value] of copyDefined(portable.model))if(key!=='routes')modelFields.push(await field(key,value));
 for(const route of portable.model.routes||[]){
  const fields=[],head={...route};
  for(const key of routeTables)if(Object.hasOwn(route,key)){fields.push(await field(key,route[key]));delete head[key];}
  routes.push({...indexedRouteSummary(route),header:await field('header',head),fields});
  onProgress({kind:'routes',done:routes.length,total:portable.model.routes.length});
 }
 return writer.finish({name:portable.name||'Piping project',revision:0,projectFields,modelFields,routes,history:{undo:[],redo:[]}});
}

function validateSummary(r){
 return id(r?.id)&&typeof r.line==='string'&&[r.nodes,r.spans,r.pipes].every(nonnegative)&&r.pipes<=r.spans&&
  (r.nodes===0?r.bounds===null:Array.isArray(r.bounds)&&r.bounds.length===6&&r.bounds.every(Number.isFinite)&&r.bounds.slice(0,3).every((n,i)=>n<=r.bounds[i+3]));
}

function entry(f,add){
  if(!id(f?.key)||!Array.isArray(f.blocks)||!['rows','value'].includes(f.kind)||f.kind==='value'&&f.blocks.length!==1)throw Error('Invalid indexed record layout');
  for(const block of f.blocks){
   if(!Array.isArray(block.pages)||!block.pages.length||!positiveCount(block.count)||f.kind==='value'&&block.count!==1)throw Error('Invalid indexed record block');
   for(const page of block.pages){
    if(typeof page!=='string'||!pageKey.test(page))throw Error('Invalid indexed record page key');
    add(page);
   }
  }
}
function entries(rows,check,add){
  if(!Array.isArray(rows))throw Error('Missing indexed field directory');
  const keys=new Set();
  for(const f of rows){entry(f,add);if(keys.has(f.key)||!check(f))throw Error('Conflicting indexed field: '+f.key);keys.add(f.key);}
  return keys;
}
const modelField=f=>f.key!=='routes'&&(!expectedCollections.has(f.key)||f.kind==='rows');
function routeEntry(r,add){
  if(!validateSummary(r)||r.header?.kind!=='value'||r.header.key!=='header')throw Error('Invalid indexed route');
  entry(r.header,add);
  const keys=entries(r.fields,f=>routeTables.includes(f.key)&&f.kind==='rows',add);
  if(!keys.has('nodes')||!keys.has('segments'))throw Error('Indexed route is missing physical records');
  for(const [key,count] of [['nodes',r.nodes],['segments',r.spans]]){
   const actual=r.fields.find(f=>f.key===key).blocks.reduce((n,b)=>n+b.count,0);
   if(actual!==count)throw Error('Indexed route count disagrees with its record table');
  }
}

// Deltas carry nullable entries so undo can restore a route or table absent
// from the saved revision. Apply them to directories, never to record arrays.
export function applyIndexedEntries(base,delta){
 const entries=new Map(base);
 for(const [key,value] of delta||[]){if(value===null)entries.delete(key);else entries.set(key,value);}
 return entries;
}

export function indexLayoutPages(projectFields,modelFields,routes){
 const pages=new Set(),add=key=>{
  if(pages.has(key))throw Error('Repeated indexed record page');
  pages.add(key);
 };
 const keys=entries(projectFields,f=>f.key!=='model',add);
 if(!keys.has('format')||!keys.has('version'))throw Error('Missing native project format records');
 entries(modelFields,modelField,add);
 for(const route of routes.values())routeEntry(route,add);
 return pages;
}

function validateHistoryChain(stack,side,routes,modelFields,used,manifest,archives){
 const original=side==='before'?'after':'before';
 const active=new Set(used),routeMap=new Map(routes),fieldMap=new Map(modelFields);
 const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
 const bad=()=>{throw Error('Invalid indexed history layout');};
 for(let i=stack.length-1;i>=0;i--){
  const step=stack[i];
  if(typeof step?.label!=='string'||!Array.isArray(step.pages)||!step.pages.length||!Array.isArray(step.routes))bad();
  const added=new Set(),removed=new Set(),touched=new Set();
  function stage(entries,map,identity,validate){
   if(!Array.isArray(entries))bad();
   const changed=new Set();
   for(const pair of entries){
    const a=pair?.[original],b=pair?.[side],key=a?.[identity]??b?.[identity];
    if(!id(key)||changed.has(key)||!equal(map.get(key)??null,a)||b!==null&&b?.[identity]!==key)bad();
    changed.add(key);
    if(a)validate(a,page=>removed.add(page));
    if(b)validate(b,page=>{if(added.has(page))bad();added.add(page);});
    if(b===null)map.delete(key);else map.set(key,b);
   }
   return changed;
  }
  const layoutRoutes=step.layout?stage(step.layout.routes,routeMap,'id',routeEntry):new Set();
  if(step.layout)stage(step.layout.fields,fieldMap,'key',(f,add)=>{if(!modelField(f))bad();entry(f,add);});
  for(const key of removed)active.delete(key);
  for(const key of added){if(active.has(key))bad();active.add(key);}

  for(const row of step.pages){
   const key=row?.key;
   const existed=removed.has(key)||active.has(key)&&!added.has(key);
   if(typeof key!=='string'||!pageKey.test(key)||touched.has(key)||!existed&&!active.has(key)||
      (row[original]!==null)!==existed||(row[side]!==null)!==active.has(key))bad();
   touched.add(key);
   for(const ref of [row.before,row.after])if(ref!==null){
    if(typeof ref!=='string'||!/^a[0-9]+$/.test(ref)||!Object.hasOwn(manifest.pages,ref))bad();
    archives.add(ref);
   }
  }
  for(const key of removed)if(!active.has(key)&&!touched.has(key))bad();
  for(const key of added)if(!removed.has(key)&&!touched.has(key))bad();
  const summaries=new Set();
  for(const pair of step.routes){
   const a=pair?.[original],b=pair?.[side],r=routeMap.get(a?.id);
   if(!r||!validateSummary(a)||!validateSummary(b)||a.id!==b.id||summaries.has(a.id)||layoutRoutes.has(a.id)||
    !['nodes','spans','pipes'].every(key=>a[key]===b[key]&&a[key]===r[key])||
    a.line!==r.line||!equal(a.bounds,r.bounds))bad();
   summaries.add(a.id);routeMap.set(a.id,{...r,...b});
  }
 }
}

export function validateIndexedLayout(manifest){
 if(typeof manifest.name!=='string'||!nonnegative(manifest.revision)||!Array.isArray(manifest.routes))throw Error('Invalid indexed project metadata');
 const routes=new Map(manifest.routes.map(r=>[r?.id,r]));
 if(routes.size!==manifest.routes.length)throw Error('Duplicate indexed route');
 const used=indexLayoutPages(manifest.projectFields,manifest.modelFields,routes);
 for(const page of used)if(!Object.hasOwn(manifest.pages,page))throw Error('Missing indexed record page');
 const history=manifest.history;
 if(!history||!Array.isArray(history.undo)||!Array.isArray(history.redo)||history.undo.length+history.redo.length>40)throw Error('Invalid indexed project history');
 const archives=new Set();
 const fields=manifest.modelFields.map(f=>[f.key,f]);
 validateHistoryChain(history.undo,'before',routes,fields,used,manifest,archives);
 validateHistoryChain(history.redo,'after',routes,fields,used,manifest,archives);
 if(used.size+archives.size!==Object.keys(manifest.pages).length)throw Error('Indexed project has unreferenced page records');
 return routes;
}
const positiveCount=n=>nonnegative(n)&&n>0;

export function makeIndexedBudget(limit){
 if(!Number.isSafeInteger(limit)||limit<4*INDEXED_PAGE_BYTES||limit>512*1024*1024)throw Error('Working set must be between 0.5 and 512 MiB');
 let held=0,peak=0;
 return {limit,reserve(bytes){
  if(!Number.isFinite(bytes)||bytes<0||held+bytes>limit)throw Error('Operation exceeds the indexed working set. Narrow the scope or raise the budget.');
  held+=bytes;peak=Math.max(peak,held);
  let active=true;return ()=>{if(active){active=false;held-=bytes;}};
 },get peak(){return peak;}};
}

export async function readIndexedBlock(source,block,budget,signal){
 const parts=[],charges=[];let size=0,temp=null;
 try{
  // Account for every fragment before keeping its handle. Decoding a large
  // opaque record may be refused while the same fragments remain streamable.
  for(const key of block.pages){
   const part=await source.part(key);charges.push(budget.reserve(6*part.raw));parts.push(part);size+=part.raw;
  }
  temp=budget.reserve(size);
  const joined=new Uint8Array(size);let offset=0;
  for(const part of parts){const bytes=await readIndexedPage(part,signal);joined.set(bytes,offset);offset+=bytes.length;}
  return parseIndexedJson(joined);
 }catch(error){for(const release of charges)release();throw error;}
 finally{temp?.();}
}

export async function readIndexedField(source,field,budget,signal){
 if(!field)return undefined;
 if(field.kind==='value')return readIndexedBlock(source,field.blocks[0],budget,signal);
 const rows=[];
 for(const b of field.blocks){
  const batch=await readIndexedBlock(source,b,budget,signal);
  if(!Array.isArray(batch)||batch.length!==b.count)throw Error('Indexed record block count mismatch');
  for(const r of batch)rows.push(r);
 }
 return rows;
}

export async function readIndexedRoute(source,layout,budget,signal){
 const body=await readIndexedField(source,layout.header,budget,signal);
 if(!body||body.id!==layout.id||routeTables.some(key=>Object.hasOwn(body,key)))throw Error('Indexed route header identity mismatch');
 const fields=[];
 for(const field of layout.fields)fields.push([field.key,await readIndexedField(source,field,budget,signal)]);
 const route={...body,...Object.fromEntries(fields)},summary=indexedRouteSummary(route);
 if(summary.nodes!==layout.nodes||summary.spans!==layout.spans||summary.pipes!==layout.pipes)throw Error('Indexed route summary does not match its records');
 return route;
}

export async function verifyIndexedNativeHeader(source){
 const budget=makeIndexedBudget(1024*1024),fields=source.manifest.projectFields;
 const read=key=>readIndexedField(source,fields.find(f=>f.key===key),budget);
 if(await read('format')!==PROJECT_FORMAT||await read('version')!==PROJECT_VERSION)throw Error('Indexed project contains an unsupported native model version');
}

export function encodeIndexedField(value){return indexedJsonBytes(value);}
