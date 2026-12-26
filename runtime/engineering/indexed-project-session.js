import {makeIndexedBudget,validateIndexedLayout,verifyIndexedNativeHeader} from '../../formats/engineering/indexed-project-layout.js';
import {openIndexedPackage,readIndexedPage} from '../../formats/engineering/indexed-project-package.js';
import {IndexedProjectView,indexProjectRelations} from './indexed-project-view.js';
import {prepareIndexedEdit} from './indexed-project-edit.js';
import {prepareIndexedTee,pickIndexedTeeRuns} from './indexed-project-tee.js';
import {INDEXED_HISTORY_LIMIT} from './indexed-project-recovery.js';

const fixedRef=(project,revision,key)=>[project,revision,key];

export class IndexedProjectSession{
 static async open(file,limit,recovery,{sourceSaved=true}={}){
  const base=await openIndexedPackage(file),routes=validateIndexedLayout(base.manifest);
  await verifyIndexedNativeHeader(base);makeIndexedBudget(limit);
  let state,writable=false,storageError=null;
  if(recovery){
   try{state=await recovery.create(file,base.manifest,{sourceSaved});file=await recovery.source(state.sourceId);writable=true;}
   catch(error){storageError=error.message;}
  }
  if(!writable)state={id:null,name:base.manifest.name,revision:base.manifest.revision,savedRevision:sourceSaved?base.manifest.revision:null,overrides:{},summaries:[],undo:[],redo:[]};
  // Once recovery owns a file snapshot, the document does not depend on the
  // original disk entry surviving replacement or removal.
  const source=writable?await openIndexedPackage(file):base;
  return new IndexedProjectSession(source,state,recovery,limit,routes,{writable,storageError});
 }

 static async resume(id,limit,recovery,{fork=false,signal}={}){
  const state=await recovery.describe(id),file=await recovery.source(state.sourceId),base=await openIndexedPackage(file);
  const routes=validateIndexedLayout(base.manifest);
  await verifyIndexedNativeHeader(base);makeIndexedBudget(limit);
  const session=new IndexedProjectSession(base,state,recovery,limit,routes,{writable:true});
  const pages=session.view.pageKeys();
  for(const key of Object.keys(state.overrides))if(!pages.has(key))throw Error('Recovery refers to an unknown authored page');
  for(const key of pages)if(Object.hasOwn(state.overrides,key)||!Object.hasOwn(base.manifest.pages,key)){
   await readIndexedPage(await session.view.part(key),signal);
  }
  if(fork)session.setState(await recovery.fork(state));
  return session;
 }

 constructor(base,state,recovery,limit,routes,{writable,storageError}){
  this.base=base;this.state=state;this.recovery=recovery;this.limit=limit;this.routes=routes;this.writable=writable;
  this.storageError=storageError;this.pending=null;this.relations=null;this.peak=0;
  this.decodedBytes=Object.entries(base.manifest.pages).filter(([key])=>key[0]==='p').reduce((n,[,page])=>n+page.raw,0);
  this.setState(state);
 }
 setState(state){
  this.state=state;this.view=new IndexedProjectView(this.base,state,this.recovery,this.limit,this.routes);
  this.pipeCount=[...this.view.routes.values()].reduce((sum,route)=>sum+route.pipes,0);
 }
 setLimit(limit){makeIndexedBudget(limit);this.limit=limit;this.peak=0;this.pending=null;this.setState(this.state);return this.stats();}
 stats(){
  const {name,revision,savedRevision,undo,redo,id}=this.state;
  return {id,name,revision,savedRevision,recoverableRevision:this.writable?revision:null,canEdit:this.writable,storageError:this.storageError,
   canUndo:undo.length>0,canRedo:redo.length>0,limit:this.limit,peak:this.peak,
   pipes:this.pipeCount,routes:this.view.routes.size,
   decodedBytes:this.decodedBytes,sourceBytes:this.base.fileBytes,directoryBytes:this.base.directoryBytes,relationBytes:this.relations?.bytes||0};
 }

 async index(signal){
  if(!this.relations){this.relations=await indexProjectRelations(this.view,signal);this.peak=Math.max(this.peak,this.relations.peak);}
  return this.relations;
 }

 list({query='',offset=0,limit=60}={}){
  if(typeof query!=='string'||!Number.isSafeInteger(offset)||offset<0||!Number.isSafeInteger(limit)||limit<1||limit>100)throw Error('Invalid indexed directory query');
  const needle=query.trim().toLowerCase();let matched=0;const rows=[];
  for(const id of this.view.routes.keys()){
   const summary=this.view.summary(id);
   if(needle&&!id.toLowerCase().includes(needle)&&!summary.line.toLowerCase().includes(needle))continue;
   if(matched>=offset&&rows.length<limit)rows.push(summary);
   matched++;
  }
  return {rows,matched,stats:this.stats()};
 }

 overview(max=2500){
  if(!Number.isSafeInteger(max)||max<1||max>2500)throw Error('Invalid indexed overview limit');
  const bounds=[Infinity,Infinity,Infinity,-Infinity,-Infinity,-Infinity],rows=[];
  const stride=Math.max(1,Math.ceil(this.view.routes.size/max));let seen=0;
  for(const id of this.view.routes.keys()){
   const r=this.view.summary(id);if(!r.bounds)continue;
   for(let i=0;i<3;i++){bounds[i]=Math.min(bounds[i],r.bounds[i]);bounds[i+3]=Math.max(bounds[i+3],r.bounds[i+3]);}
   if(seen++%stride===0)rows.push(r);
  }
  return {rows,bounds:seen?bounds:null,seen};
 }

 async detail(id,signal){
  const budget=this.view.budget(),route=await this.view.route(id,budget,signal);
  budget.reserve(route.nodes.length*64+Math.min(route.segments.length,2000)*120+Math.min(route.nodes.length,120)*144);
  const byNode=new Map(route.nodes.map(n=>[n.id,n]));
  const nodes=route.nodes.slice(0,120).map(({id,x,y,z})=>({id,x,y,z}));
  const segments=route.segments.slice(0,2000).flatMap(s=>{
   const a=byNode.get(s.from),b=byNode.get(s.to);return a&&b?[[a.x,a.y,b.x,b.y]]:[];
  });
  this.peak=Math.max(this.peak,budget.peak);
  return {route:this.view.summary(id),nodes,segments,spec:route.spec||{},stats:this.stats()};
 }

 requireWrite(){if(!this.writable)throw Error('Indexed edits require durable browser recovery. Save a copy or reopen with local storage enabled.');}

 async pickTee(intent,signal){
  const result=await pickIndexedTeeRuns(this.view,intent,signal);
  this.peak=Math.max(this.peak,result.peak);
  return result;
 }

 async preview(intent,signal){
  this.requireWrite();this.pending=null;
  const index=await this.index(signal);
  const plan=intent.kind==='tee'?await prepareIndexedTee(this.view,index,intent.command,signal):await prepareIndexedEdit(this.view,index,intent,signal);
  const token=crypto.randomUUID();this.pending={...plan,token,revision:this.state.revision};this.peak=Math.max(this.peak,plan.peak);
  return {token,revision:this.state.revision,scope:plan.scope,routes:plan.routes,label:plan.label,pages:plan.changes.length,
   warnings:plan.warnings,change:plan.change,stats:this.stats()};
 }

 async apply(token){
  this.requireWrite();const plan=this.pending;this.pending=null;
  if(!plan||plan.token!==token||plan.revision!==this.state.revision)throw Error('Refresh the indexed edit preview before applying');
  const current=this.state,revision=current.revision+1;
  const parts=plan.changes.filter(row=>row.part);
  const pages=plan.changes.map(({key,before,part})=>({key,before,after:part?fixedRef(current.id,revision,key):null}));
  const step={pages,routes:plan.routes,label:plan.label,...(plan.layout?{layout:plan.layout}:{})};
  const next=this.advance(step,'after',{undo:[...current.undo,step].slice(-INDEXED_HISTORY_LIMIT),redo:[]});
  this.setState(await this.recovery.commit(current,next,parts));
  if(step.layout)this.relations=null;
  return this.stats();
 }

 advance(step,side,history){
  const {state}=this,overrides={...state.overrides},summaries=new Map(state.summaries.map(r=>[r.id,r]));
  for(const row of step.pages){
   if(row[side]===null||row[side]===row.key)delete overrides[row.key];else overrides[row.key]=row[side];
  }
  for(const pair of step.routes)summaries.set(pair[side].id,pair[side]);
  let layout=state.layout;
  if(step.layout){
   const routes=new Map(layout?.routes),fields=new Map(layout?.fields);
   const retain=(map,key,value,base)=>{
    if(JSON.stringify(value)===JSON.stringify(base??null))map.delete(key);else map.set(key,value);
   };
   for(const pair of step.layout.routes){
    const id=(pair.before??pair.after).id;
    retain(routes,id,pair[side],this.routes.get(id));summaries.delete(id);
   }
   for(const pair of step.layout.fields){
    const key=(pair.before??pair.after).key;
    retain(fields,key,pair[side],this.base.manifest.modelFields.find(f=>f.key===key));
   }
   layout={routes:[...routes],fields:[...fields]};
  }
  return {...state,...history,layout,overrides,summaries:[...summaries.values()],revision:state.revision+1};
 }

 async replay(direction,signal){
  this.requireWrite();this.pending=null;
  const current=this.state,from=direction==='undo'?'undo':'redo',to=direction==='undo'?'redo':'undo',step=current[from].at(-1);
  if(!step)throw Error('There is no indexed change to '+from);
  const side=from==='undo'?'before':'after';
  for(const row of step.pages)if(row[side]!==null)await readIndexedPage(await this.view.partFor(row[side]),signal);
  const next=this.advance(step,side,{[from]:current[from].slice(0,-1),[to]:[...current[to],step]});
  this.setState(await this.recovery.commit(current,next,[]));
  if(step.layout)this.relations=null;
  return this.stats();
 }

 async markSaved(){
  if(this.writable)this.setState({...this.state,savedRevision:await this.recovery.markSaved(this.state)});
  else this.setState({...this.state,savedRevision:this.state.revision});
  return this.stats();
 }
}
