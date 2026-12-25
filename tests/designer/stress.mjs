// Stress test: one unit with the pipes lying on the rack, through the engine and without a screen.
//   node tests/designer/stress.mjs [--mixed 200] [--seed 7] [--out reports/designer]
// After every change: the agree-check shows only what the change is expected to leave, and one undo gives the state before.
import {mkdirSync,writeFileSync} from 'node:fs';
import {isDeepStrictEqual} from 'node:util';
import path from 'node:path';
import {newEngine,buildRack,routeOf} from './models.mjs';
import {buildUnit,countUnit,UNIT,lineTag} from './unit.mjs';
import {loadCatalogue} from './catalogue.mjs';
import {TODAY} from './today.mjs';
import {planPartChange} from '../../core/engineering/part-change-plan.js';
import {partsAgree} from '../../core/engineering/parts-agree.js';
import {createCommand,CommandTypes as T} from '../../editor/command-types.js';
const arg=(name,fallback)=>{const i=process.argv.indexOf(name);return i<0?fallback:process.argv[i+1];};
/** Same numbers on every run. */
export function seeded(seed){let a=seed>>>0;return ()=>{a=a+0x6D2B79F5>>>0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return ((t^t>>>14)>>>0)/4294967296;};}

export async function stress({mixed=200,seed=7,log=()=>{}}={}){
 const {resolver}=await loadCatalogue(),e=newEngine(),model=()=>e.getState().model,rows=[],failures=[],now=()=>performance.now(),steel=()=>model().routes.filter(r=>r.id.startsWith('steel:'));
 const check=(what,ok,detail='')=>{if(!ok)failures.push(what+(detail?': '+detail:''));return ok;};
 const agree=(what,allowed=['SUPPORT'])=>{const left=partsAgree(model()).filter(f=>!allowed.includes(f.kind));check(what,!left.length,left.length+' findings, first: '+left[0]?.text);};
 async function step(what,limit,run,{allowed,undo=true}={}){
  const before=model(),t=now();let error=null;try{await run();}catch(x){error=x.message;}const seconds=(now()-t)/1000,after=model();
  check(what,!error,error||'');check(what+' changes the model',after!==before,(e.getState().diagnostics.networkWarnings||[]).slice(0,2).join('; '));agree(what,allowed);
  let undoSeconds=null;if(undo&&after!==before){const u=now();await e.undoAsync();undoSeconds=(now()-u)/1000;check(what+': undo gives the state before',isDeepStrictEqual(model(),before));await e.redoAsync();check(what+': redo gives the change',isDeepStrictEqual(model(),after));}
  rows.push({what,seconds,undoSeconds,limit});log(what.padEnd(62)+seconds.toFixed(2)+' s'+(limit?'  limit '+limit:'')+(undoSeconds===null?'':'  undo '+undoSeconds.toFixed(2)));
 }
 const change=async request=>{const p=await planPartChange(model(),request,resolver);if(p.blocked)throw Error(p.rows.filter(r=>r.status==='STOP'||r.status==='ASK'&&!r.answer).map(r=>r.what+' '+r.change).slice(0,3).join('; ')||'nothing to change');await e.executeNetwork(p.command);return p;};
 const edit=p=>e.executeAsync(createCommand(T.EDIT_STEEL_MEMBERS,p,{source:'stress'})),pipe=(id,i=1)=>({routeId:id,id:routeOf(e,id).segments[Math.min(i,routeOf(e,id).segments.length-1)].id}),line=lineTag,size=id=>String(routeOf(e,id).spec.size),lines=()=>[...Array(UNIT.lines)].map((_,i)=>line(i));
 let t=now();await buildUnit(e);await buildRack(e);rows.push({what:'Build the unit',seconds:(now()-t)/1000});
 const made=countUnit(model());for(const k of Object.keys(made))check('Contents: '+k,made[k]===UNIT[k],made[k]+' instead of '+UNIT[k]);check('Contents: steel',steel().length===1509,String(steel().length));agree('As built',[]);
 const start=model();t=now();partsAgree(start);rows.push({what:'Agree-check of everything',seconds:(now()-t)/1000,limit:1});
 // Piping
 t=now();await planPartChange(start,{parts:[pipe(line(4))],scope:'LINE',to:{size:'250'}},resolver);rows.push({what:'Before/after list for one line',seconds:(now()-t)/1000,limit:1});
 await step('10 headers one size up, with their branches',2,()=>change({parts:lines().filter(id=>['150','200'].includes(size(id))).slice(0,10).map(id=>pipe(id)),scope:'LINE',to:{size:'250'}}));
 await step('20 lines CS150 to CS300',2,()=>change({parts:lines().filter(id=>routeOf(e,id).specTemplateId==='CS150').map(id=>pipe(id)),scope:'LINE',to:{specId:'CS300'}}));
 await step('All gate valves to ball valves',2,()=>change({parts:lines().flatMap(id=>routeOf(e,id).engineering.filter(x=>x.type==='VALVE').map(x=>({routeId:id,id:x.id}))),to:{subtype:'BALL'}}));
 // Steel
 const beams=steel().filter(r=>r.id.startsWith('steel:B')).map(r=>r.id),columns=steel().filter(r=>r.id.startsWith('steel:C')).map(r=>r.id);
 await step('903 beams to another section',3,()=>edit({operation:'assign',routeIds:beams,values:{section:'UB 305x165x40'}}));
 await step('606 columns UC 203 to UC 254, 1,806 beam ends cut again',3,()=>edit({operation:'assign',routeIds:columns,values:{section:'UC 254x254x73'}}));
 await step('A level up 300',2,()=>edit({operation:'move',routeIds:steel().filter(r=>r.nodes.every(n=>n.z===7500)).map(r=>r.id),delta:{x:0,y:0,z:300}}));
 await step('A middle bay 6000 to 7200, 50 frames move',3,()=>edit({operation:'move',routeIds:steel().filter(r=>r.nodes.every(n=>n.x>=51*6000)).map(r=>r.id),delta:{x:1200,y:0,z:0}}));
 const ten=steel().filter(r=>r.nodes.every(n=>n.x<=9*6000)).map(r=>r.id);
 await step('Copy ten frames',3,()=>edit({operation:'copy',routeIds:ten,delta:{x:0,y:20000,z:0},count:1,copyId:'ten'}));
 await step('Delete the ten copies',3,()=>edit({operation:'delete',routeIds:steel().filter(r=>r.nodes.every(n=>n.y>=20000)).map(r=>r.id)}));
 // Both: mixed changes from a fixed seed
 const random=seeded(seed),pick=list=>list[Math.floor(random()*list.length)],counts={},states=[model()],sections=['UB 254x146x31','UB 305x165x40','UB 356x171x45'],sizes=['50','80','100','150','200','250','300'];let done=0,refused=0;t=now();
 for(let i=0;i<mixed;i++){
  const id=pick(lines()),kind=pick(['size','size','rating','schedule','type','section','column','level']),before=model();
  try{
   if(kind==='size')await change({parts:[pipe(id)],scope:pick(['LINE','TO_REDUCER','PARTS']),to:{size:pick(sizes)}});
   else if(kind==='rating')await change({parts:[pipe(id)],scope:'LINE',to:{rating:pick(['150','300'])}});
   else if(kind==='schedule')await change({parts:[pipe(id)],scope:'LINE',to:{schedule:pick(['40','80'])}});
   else if(kind==='type'){const v=routeOf(e,id).engineering.filter(x=>x.type==='VALVE');await change({parts:[{routeId:id,id:pick(v).id}],to:{subtype:pick(['GATE','BALL','GLOBE','SWING_CHECK'])}});}
   else if(kind==='section'){const some=beams.filter(()=>random()<.02);await edit({operation:'assign',routeIds:some.length?some:[beams[0]],values:{section:pick(sections)}});}
   else if(kind==='column')await edit({operation:'assign',routeIds:columns.filter((_,k)=>k%40===i%40),values:{section:pick(['UC 203x203x46','UC 254x254x73'])}});
   else await edit({operation:'move',routeIds:steel().filter(r=>r.nodes.every(n=>n.z>10000)).map(r=>r.id),delta:{x:0,y:0,z:pick([-150,150])}});
   if(model()!==before){done++;counts[kind]=(counts[kind]||0)+1;states.push(model());}
  }catch(x){refused++;if(!check('Mixed change '+i+' ('+kind+') leaves the model alone when it refuses',model()===before))break;if(!/nothing to change|DN|records|not in the catalogue|needs|leave|straight|size|locked/i.test(x.message))failures.push('Mixed change '+i+' ('+kind+'): '+x.message);}
  if(i%20===19)agree('After '+(i+1)+' mixed changes');
 }
 rows.push({what:mixed+' mixed changes ('+done+' done, '+refused+' not possible)',seconds:(now()-t)/1000});log(rows.at(-1).what+' '+JSON.stringify(counts));
 agree('After the mixed changes');const end=model();t=now();let steps=0;while(steps<done){await e.undoAsync();steps++;const want=states.at(-1-steps);if(!check('Undo '+steps+' gives the earlier state',isDeepStrictEqual(model(),want)))break;}
 for(let i=0;i<steps;i++)await e.redoAsync();check('Redo all gives exactly the end',isDeepStrictEqual(model(),end));rows.push({what:'Undo and redo '+steps+' steps',seconds:(now()-t)/1000});
 for(const r of rows)if(r.limit&&r.seconds>r.limit)failures.push(r.what+' took '+r.seconds.toFixed(2)+' s, limit '+r.limit+' s');
 return {rows,failures,counts};
}
if(process.argv[1]?.endsWith('stress.mjs')){
 const out=path.resolve(arg('--out','reports/designer')),r=await stress({mixed:Number(arg('--mixed',200)),seed:Number(arg('--seed',7)),log:x=>console.log(x)});
 mkdirSync(out,{recursive:true});writeFileSync(path.join(out,'stress.json'),JSON.stringify({...r,today:TODAY.speed},null,1));
 console.log(r.failures.length?'\n'+r.failures.length+' problems:\n  '+r.failures.slice(0,20).join('\n  '):'\nNo problems.');process.exitCode=r.failures.length?1:0;
}
