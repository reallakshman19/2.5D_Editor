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

// Assemble one native document from independently compressed JSON fragments.
// Route tables have record boundaries. An oversized opaque value can still be
// saved and exported as text slices without ever decoding it in the reader.
export async function writeIndexedProject(project,sink,{signal,onProgress=()=>{}}={}){
 const portable=portableProject(project),writer=new IndexedPackageWriter(sink,signal),routes=[];
 let nextPage=0;
 async function block(text,count){
  const pages=[];
  // Slice code points before UTF-8 encoding. Gzip chunks can end anywhere in
  // the bytes because a block's fragments are joined before JSON decoding.
  for(let start=0;start<text.length;){
   let end=Math.min(text.length,start+Math.floor(INDEXED_PAGE_BYTES/3));
   const last=text.charCodeAt(end-1);if(end<text.length&&last>=0xd800&&last<=0xdbff)end--;
   const key='p'+nextPage++;await writer.add(key,await encodeIndexedPage(encoder.encode(text.slice(start,end)),signal));
   pages.push(key);start=end;
  }
  return {pages,count};
 }
 async function field(key,value){
  if(!Array.isArray(value))return {key,kind:'value',blocks:[await block(JSON.stringify(value),1)]};
  const blocks=[];let records=[],size=2;
  async function flush(){if(records.length){blocks.push(await block('['+records.join(',')+']',records.length));records=[];size=2;}}
  for(let i=0;i<value.length;i++){
   const text=JSON.stringify(value[i])??'null',length=encoder.encode(text).length;
   if(size+length+1>INDEXED_PAGE_BYTES/2)await flush();
   records.push(text);size+=length+1;
  }
  await flush();return {key,kind:'rows',blocks};
 }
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

export function validateIndexedLayout(manifest){
 const used=new Set();
 function entry(f){
  if(!id(f?.key)||!Array.isArray(f.blocks)||!['rows','value'].includes(f.kind)||f.kind==='value'&&f.blocks.length!==1)throw Error('Invalid indexed record layout');
  for(const block of f.blocks){
   if(!Array.isArray(block.pages)||!block.pages.length||!positiveCount(block.count)||f.kind==='value'&&block.count!==1)throw Error('Invalid indexed record block');
   for(const page of block.pages){
    if(typeof page!=='string'||!pageKey.test(page)||!Object.hasOwn(manifest.pages,page)||used.has(page))throw Error('Missing or repeated indexed record page');
    used.add(page);
   }
  }
 }
 function entries(rows,check){
  if(!Array.isArray(rows))throw Error('Missing indexed field directory');
  const keys=new Set();
  for(const f of rows){entry(f);if(keys.has(f.key)||!check(f))throw Error('Conflicting indexed field: '+f.key);keys.add(f.key);}
  return keys;
 }
 if(typeof manifest.name!=='string'||!nonnegative(manifest.revision)||!Array.isArray(manifest.routes))throw Error('Invalid indexed project metadata');
 const projectKeys=entries(manifest.projectFields,f=>f.key!=='model');
 if(!projectKeys.has('format')||!projectKeys.has('version'))throw Error('Missing native project format records');
 entries(manifest.modelFields,f=>f.key!=='routes'&&(!expectedCollections.has(f.key)||f.kind==='rows'));
 const routes=new Map();
 for(const r of manifest.routes){
  if(!validateSummary(r)||routes.has(r.id)||r.header?.kind!=='value'||r.header.key!=='header')throw Error('Invalid or duplicate indexed route');
  entry(r.header);
  const keys=entries(r.fields,f=>routeTables.includes(f.key)&&f.kind==='rows');
  if(!keys.has('nodes')||!keys.has('segments'))throw Error('Indexed route is missing physical records');
  for(const [key,count] of [['nodes',r.nodes],['segments',r.spans]]){
   const actual=r.fields.find(f=>f.key===key).blocks.reduce((n,b)=>n+b.count,0);
   if(actual!==count)throw Error('Indexed route count disagrees with its record table');
  }
  routes.set(r.id,r);
 }
 const history=manifest.history;
 if(!history||!Array.isArray(history.undo)||!Array.isArray(history.redo)||history.undo.length+history.redo.length>40)throw Error('Invalid indexed project history');
 const archives=new Set();
 for(const step of [...history.undo,...history.redo]){
  if(typeof step?.label!=='string'||!Array.isArray(step.pages)||!step.pages.length||!Array.isArray(step.routes))throw Error('Invalid indexed history entry');
  const changes=new Set(),summaries=new Set();
  for(const row of step.pages){
   if(!used.has(row?.key)||changes.has(row.key)||![row.before,row.after].every(p=>/^a[0-9]+$/.test(p)&&Object.hasOwn(manifest.pages,p))){
    throw Error('Indexed history refers to a missing page');
   }
   changes.add(row.key);archives.add(row.before);archives.add(row.after);
  }
  for(const r of step.routes){
   if(!validateSummary(r?.before)||!validateSummary(r.after)||r.before.id!==r.after.id||!routes.has(r.before.id)||summaries.has(r.before.id)||
    r.before.nodes!==r.after.nodes||r.before.spans!==r.after.spans||r.before.pipes!==r.after.pipes)throw Error('Invalid indexed history route summary');
   summaries.add(r.before.id);
  }
 }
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
