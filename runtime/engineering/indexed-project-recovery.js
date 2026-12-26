import {openProjectDb} from './project-db.js';

export const INDEXED_HISTORY_LIMIT=40;
const PROJECTS='indexedProjects',SOURCES='indexedSources',PAGES='indexedPages';
const result=request=>new Promise((resolve,reject)=>{
 request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);
});

async function transaction(db,stores,mode,run){
 const tx=db.transaction(stores,mode);
 const complete=new Promise((resolve,reject)=>{
  tx.oncomplete=()=>resolve();tx.onabort=()=>reject(tx.error||Error('Indexed recovery transaction was interrupted'));
 });
 complete.catch(()=>{});
 try{const value=await run(tx);await complete;return value;}
 catch(error){try{tx.abort();}catch{/* The browser already settled the transaction. */}throw error;}
}

export class IndexedProjectRecovery{
 static async open(){return new IndexedProjectRecovery(await openProjectDb());}
 constructor(db){this.db=db;}
 close(){this.db.close();}

 async create(file,manifest,{sourceSaved=true}={}){
  const id=crypto.randomUUID(),updated=Date.now(),state={id,sourceId:id,name:manifest.name,revision:manifest.revision,
   savedRevision:sourceSaved?manifest.revision:null,updated,overrides:{},summaries:[],undo:manifest.history.undo,redo:manifest.history.redo};
  return transaction(this.db,[PROJECTS,SOURCES],'readwrite',async tx=>{
   await result(tx.objectStore(SOURCES).add({id,file}));
   await result(tx.objectStore(PROJECTS).add(state));return state;
  });
 }

 async describe(id){
  return transaction(this.db,[PROJECTS],'readonly',async tx=>{
   const state=await result(tx.objectStore(PROJECTS).get(id));
   if(!state)throw Error('Indexed recovery project is unavailable');return state;
  });
 }

 async source(id){
  return transaction(this.db,[SOURCES],'readonly',async tx=>{
   const entry=await result(tx.objectStore(SOURCES).get(id));
   if(!entry?.file)throw Error('The indexed recovery source was removed. Open a saved project copy.');
   return entry.file;
  });
 }

 async page(ref){
  return transaction(this.db,[PAGES],'readonly',async tx=>{
   const entry=await result(tx.objectStore(PAGES).get(ref));
   if(!entry?.part)throw Error('Indexed recovery page is missing: '+ref[2]);return entry.part;
  });
 }

 async list(){
  return transaction(this.db,[PROJECTS],'readonly',tx=>new Promise((resolve,reject)=>{
   const request=tx.objectStore(PROJECTS).openCursor(),rows=[];
   request.onerror=()=>reject(request.error);
   request.onsuccess=()=>{
    const cursor=request.result;
    if(!cursor){resolve(rows.sort((a,b)=>b.updated-a.updated));return;}
    const {id,name,revision,savedRevision,updated}=cursor.value;
    rows.push({id,name,revision,savedRevision,updated});cursor.continue();
   };
  }));
 }

 async fork(state){
  const copy={...state,id:crypto.randomUUID(),updated:Date.now(),forkedFrom:state.id};
  return transaction(this.db,[PROJECTS],'readwrite',async tx=>{
   await result(tx.objectStore(PROJECTS).add(copy));return copy;
  });
 }

 // Immutable page versions and their manifest pointer share one transaction.
 // The pointer never names a partially written operation. Old page versions
 // are held by undo receipts and by saved-revision readers in other tabs.
 async commit(previous,next,parts){
  return transaction(this.db,[PROJECTS,PAGES],'readwrite',async tx=>{
   const projects=tx.objectStore(PROJECTS),pages=tx.objectStore(PAGES),current=await result(projects.get(previous.id));
   if(current?.revision!==previous.revision)throw Error('Indexed project changed in another tab. Recover the latest revision or open a recovery copy.');
   if(next.id!==previous.id||next.revision!==previous.revision+1)throw Error('Invalid indexed recovery revision');
   for(const {key,part} of parts)await result(pages.add({projectId:next.id,revision:next.revision,key,part}));
   const committed={...next,savedRevision:current.savedRevision,updated:Date.now()};
   await result(projects.put(committed));return committed;
  });
 }

 async markSaved({id,revision}){
  return transaction(this.db,[PROJECTS],'readwrite',async tx=>{
   const projects=tx.objectStore(PROJECTS),current=await result(projects.get(id));
   if(!current||revision>current.revision)throw Error('Indexed save revision no longer exists');
   const savedRevision=Math.max(current.savedRevision??0,revision);
   await result(projects.put({...current,savedRevision}));return savedRevision;
  });
 }
}
