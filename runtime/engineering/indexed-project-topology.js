import {encodeIndexedPage} from '../../formats/engineering/indexed-project-package.js';
import {indexedRouteSummary,makeIndexedFieldWriter} from '../../formats/engineering/indexed-project-layout.js';

const json=value=>JSON.stringify(value);
const routeTables=['nodes','segments','engineering'];

// Each changed row block gets its own logical pages. Unchanged blocks keep
// their byte ranges, even when a split inserts records ahead of them.
export async function stageIndexedTopology(view,originals,routes,links,budget,signal){
 const changes=[],layout={routes:[],fields:[]},reserved=new Set(Object.keys(view.manifest.pages));
 for(const key of Object.keys(view.state.overrides))reserved.add(key);
 for(const step of [...view.state.undo,...view.state.redo])for(const row of step.pages)reserved.add(row.key);
 let cursor=reserved.size;
 const writeField=makeIndexedFieldWriter(async raw=>{
  while(reserved.has('p'+cursor))cursor++;
  const key='p'+cursor++,release=budget.reserve(raw.length*2);
  let part;
  try{part=await encodeIndexedPage(raw,signal);}finally{release();}
  budget.reserve(part.length);
  changes.push({key,before:null,part});return key;
 });
 function retire(field){
  for(const block of field?.blocks||[])for(const key of block.pages){
   changes.push({key,before:view.reference(key),part:null});
  }
 }
 async function rewriteRows(field,before,after){
  if(!field)return null;
  const positions=new Map(after.map((row,i)=>[row.id,i])),blocks=[];
  let oldAt=0,newAt=0;
  async function emit(end){
   if(end>newAt)blocks.push(...(await writeField(field.key,after.slice(newAt,end))).blocks);
  }
  for(const block of field.blocks){
   const start=positions.get(before[oldAt]?.id);
   const intact=start>=newAt&&before.slice(oldAt,oldAt+block.count)
    .every((row,i)=>json(row)===json(after[start+i]));
   if(intact){
    await emit(start);blocks.push(block);newAt=start+block.count;
   }else retire({blocks:[block]});
   oldAt+=block.count;
  }
  await emit(after.length);
  return {...field,blocks};
 }
 const byId=new Map(originals.map(route=>[route.id,route]));
 for(const route of routes){
  const before=byId.get(route.id),old=before?view.routeLayout(route.id):null,head={...route},oldHead={...before};
  const fields=[];
  for(const key of routeTables){
   if(Object.hasOwn(route,key)){
    const next=await rewriteRows(old?.fields.find(f=>f.key===key),before?.[key]||[],route[key]);
    fields.push(next??await writeField(key,route[key]));
   }
   delete head[key];delete oldHead[key];
  }
  const keepHead=old&&json(head)===json(oldHead);
  const header=keepHead?old.header:await writeField('header',head);
  if(!keepHead)retire(old?.header);
  layout.routes.push({before:old,after:{...indexedRouteSummary(route),header,fields}});
 }
 if(links.length){
  const before=view.field('connections')??null,append=await writeField('connections',links);
  layout.fields.push({before,after:{...append,blocks:[...(before?.blocks??[]),...append.blocks]}});
 }
 return {layout,changes};
}
