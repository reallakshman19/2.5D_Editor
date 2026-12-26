import {IndexedProjectSession} from './indexed-project-session.js';
import {IndexedProjectRecovery} from './indexed-project-recovery.js';
import {writeIndexedProject} from '../../formats/engineering/indexed-project-layout.js';
import {writeIndexedSnapshot,writeIndexedModelJson,writeIndexedOccurrenceCsv} from '../../formats/engineering/indexed-project-exports.js';
import {stageIndexedOutput} from './indexed-output-stage.js';
import {projectFileStem} from '../../core/engineering/project-filenames.js';

let current=null,tail=Promise.resolve(),recovery=null;
const controllers=new Map();
const store=()=>recovery||(recovery=IndexedProjectRecovery.open().catch(e=>{recovery=null;throw e;}));
const present=(session,focus)=>({stats:session.stats(),overview:session.overview(),directory:session.list(),
 focus:session.view.routes.has(focus)?focus:null});

async function run(message,signal,onProgress){
 const {type,args}=message;
 if(signal.aborted)throw new DOMException('Indexed operation canceled','AbortError');
 if(type==='recoveries')return (await store()).list();
 if(type==='open'){
  current=await IndexedProjectSession.open(args.file,args.limit,await store().catch(()=>null));return present(current);
 }
 if(type==='recover'){
  current=await IndexedProjectSession.resume(args.id,args.limit,await store(),{fork:args.fork,signal});return present(current);
 }
 if(type==='create'){
  const name=projectFileStem(args.project.name,'piping-project')+'.solidplan';
  const out=await stageIndexedOutput({name,type:'application/octet-stream',limit:args.limit,signal,verifyProject:true},
   sink=>writeIndexedProject(args.project,sink,{signal,onProgress}));
  current=await IndexedProjectSession.open(out.file,args.limit,await store().catch(()=>null),{sourceSaved:false});return present(current);
 }
 if(!current)throw Error('Open an indexed project first');
 if(type==='directory')return current.list(args);
 if(type==='detail')return current.detail(args.id,signal);
 if(type==='pickTee')return current.pickTee(args,signal);
 if(type==='budget'){current.setLimit(args.limit);return present(current,args.focus);}
 if(type==='preview')return current.preview(args,signal);
 if(type==='apply'){await current.apply(args.token);return present(current,args.focus);}
 if(type==='undo'||type==='redo'){await current.replay(type,signal);return present(current,args.focus);}
 if(type==='output'){
  const {view,state,limit}=current,kind=args.kind,stem=projectFileStem(state.name,'piping-project');
  const formats={project:[stem+'.solidplan','application/octet-stream'],model:[stem+'-model.solidplan','application/json'],mto:[stem+'-occurrences.csv','text/csv']};
  if(!Object.hasOwn(formats,kind))throw Error('Unsupported indexed output');
  const [name,type]=formats[kind],options={signal,onProgress};
  const out=await stageIndexedOutput({name,type,limit,signal,handle:args.handle,verifyProject:kind==='project'},async sink=>{
   if(kind==='project')return writeIndexedSnapshot(view,sink,options);
   if(kind==='model')return writeIndexedModelJson(view,sink,options);
   return writeIndexedOccurrenceCsv(view,await current.index(signal),sink,options);
  });
  if(kind==='project'&&out.delivery==='file')await current.markSaved();
  current.peak=Math.max(current.peak,out.peak||0);
  return {...out,revision:state.revision,stats:current.stats()};
 }
 throw Error('Unknown indexed project operation');
}

self.onmessage=({data:message})=>{
 if(message.type==='cancel'){controllers.get(message.id)?.abort();return;}
 const control=new AbortController();controllers.set(message.id,control);
 async function work(){
  try{
   const onProgress=progress=>{
    if(progress.done===progress.total||progress.done%32===0)self.postMessage({id:message.id,progress});
   };
   const result=await run(message,control.signal,onProgress);self.postMessage({id:message.id,result});
  }catch(error){self.postMessage({id:message.id,error:error.message||String(error),name:error.name});}
  finally{controllers.delete(message.id);}
 }
 tail=tail.then(work,work);
};
