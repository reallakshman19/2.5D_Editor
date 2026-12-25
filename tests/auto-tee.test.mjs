// Auto tee finds the place where a branch meets a run, and the one tee of the catalogue that fits it.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createRouteEngine} from '../editor/route-engine.js';
import {createDesignerCatalogueResolver} from '../data/catalogue/library.js';
import {createMasterDbStore} from '../data/masterdb-store.js';
// These two belong to the page. Without one a small stand-in is enough.
globalThis.window??={addEventListener(){}};globalThis.document??={readyState:'loading',addEventListener(){}};
const {autoTeeRouteOp}=await import('../js/tabs/viewer-route-ops.js');

const P=(x,y,z=0)=>({x,y,z}),S8={size:'NPS8',schedule:'40',odMm:219.1,wallThicknessMm:8.18},S4={size:'NPS4',schedule:'40',odMm:114.3,wallThicknessMm:6.02};
// Rows as the fitting catalogue has them: metric sizes, centre to end of run and branch, outside diameter of the run only.
const row=(nps,size,branchNps,branchSize,run,branch,odMm,own={})=>({id:['FITTING',nps,branchNps,own.endType||'BW',own.schedule||'40'].join('|'),component:'TEE',subtype:size===branchSize?'EQUAL':'REDUCING',nominalNps:nps,branchNps,size,branchSize,schedule:'40',endType:'BW',runCenterToEnd:run,branchCenterToEnd:branch,odMm,source:'test',dataStatus:'READY',...own});
const rows=[row('8','200','8','200',178,178,219),row('8','200','4','100',178,156,219),row('4','100','4','100',105,105,114),row('8','200','8','200',178,178,219,{schedule:'80'}),row('1','25','1','25',22.5,null,34.3,{schedule:'3000',endType:'SOCKET_WELD'}),row('10','250','10','250',null,null,273,{length:432})];
const catalogue=(loadFamily,found)=>createDesignerCatalogueResolver(createMasterDbStore(),{loadFamily,rows:()=>found,hasConflict:()=>false}),there=catalogue(async()=>rows,rows),away=catalogue(async()=>{throw Error('offline');},null);
const H=[P(0,0),P(5000,0)],B=[P(2500,0),P(2500,2000)],round=p=>p&&[p.x,p.y,p.z].map(v=>Math.round(v*10)/10+0);
/** Draws the runs, presses Auto tee with a pipe selected or nothing, and tells what came of it. */
async function press(runs,{select=null,defaults,masterDbResolver=there,engine=createRouteEngine({}),sync=false}={}){
 for(const [routeId,points,spec=S8] of runs)engine.execute({type:'ROUTE_POLYLINE_CREATE',payload:{routeId,points,spec}});if(defaults)await engine.executeNetwork({type:'setProjectDefaults',values:defaults});
 const said=[],chosen=[],pipes=()=>engine.getDerivedComponents().filter(c=>c.type==='PIPE'),selectedComponent=select?pipes().filter(c=>c.attributes.ROUTE_ID===select[0])[select[1]||0]:null,before=engine.getState().model;
 const made=await autoTeeRouteOp({routeEngine:sync?{...engine,executeAsync:null}:engine,selectedComponent,masterDbResolver,refreshScene(){},selectComponent:c=>chosen.push(c.id),emit(){},setViewerStatus:(text,tone)=>said.push(tone+': '+text)},{});
 if(made)assert.deepEqual(chosen,[made.id]);else assert.equal(engine.getState().model,before,'nothing has changed');
 return {engine,made,said:said.join(),pipes:pipes().map(c=>[...round(c.geometry.ep1),...round(c.geometry.ep2)].join())};
}
const placed='ok: Placed an equal tee (BW) for NPS 8 (DN 200), schedule 40',none=why=>'active: No tee yet: '+why;

test('it finds the place from the run, from the branch and without a selection, whether the run has a point there or not',async()=>{
 const run=[P(0,0),P(2500,0),P(5000,0)],after=['0,0,0,2322,0,0','2678,0,0,5000,0,0','2500,178,0,2500,2000,0'];
 for(const line of [H,run])for(const select of [null,['H'],['B']])for(const sync of [false,true]){
  const {made,said,pipes}=await press([['H',line],['B',B]],{select,sync});assert.equal(said,placed);assert.deepEqual(pipes,after);assert.equal(made.type,'TEE');
  const g=made.geometry;assert.deepEqual([g.ep1,g.ep2,g.cp,g.bp].map(round),[[2322,0,0],[2678,0,0],[2500,0,0],[2500,178,0]]);
 }
 // The branch may be drawn first, and towards the run. A riser on a run across the plan is the same.
 assert.deepEqual((await press([['B',[...B].reverse()],['H',H]],{select:['B']})).pipes,['2500,2000,0,2500,178,0','0,0,0,2322,0,0','2678,0,0,5000,0,0']);
 assert.deepEqual((await press([['H',[P(0,0),P(3000,4000)]],['B',[P(1500,2000),P(1500,2000,2500)]]])).made.geometry.bp,{x:1500,y:2000,z:178});
});
test('its size and end type come from the pipes, the piping class and the project',async()=>{
 for(const size of ['NPS8','NPS 8','8"','DN 200','200'])assert.equal((await press([['H',H,{...S8,size}],['B',B]])).said,placed,size);
 assert.equal((await press([['H',H,{...S8,size:'200'}],['B',B]])).said,placed,'one size written in two ways');
 const reducing=await press([['H',H],['B',B,S4]]);assert.equal(reducing.said,'ok: Placed a reducing tee (BW) for NPS 8 (DN 200) x NPS 4 (DN 100), schedule 40');assert.equal(reducing.pipes[2],'2500,156,0,2500,2000,0');
 // The catalogue has no diameter for the branch. An equal tee has that of its run, a reducing one that of the pipe at its end.
 const end=c=>[c.geometry.odMm,c.geometry.branchOdMm,c.geometry.branchWallThicknessMm,c.attributes['BRANCH-OD-SOURCE']];assert.deepEqual(end(reducing.made),[219,114.3,6.02,'BRANCH_PIPE']);assert.deepEqual(end((await press([['H',H],['B',B]])).made),[219,219,8.18,'RUN_OF_EQUAL_TEE']);
 for(const size of ['NPS4','100'])assert.deepEqual(end((await press([['H',H],['B',B,{size}]])).made),[219,114.3,undefined,'NPS_TABLE']);assert.deepEqual(end((await press([['H',H,{size:'NPS8',schedule:'40'}],['B',B,{size:'NPS8'}]])).made).slice(0,2),[219,219]);
 const small={size:'NPS1',schedule:'3000'},socket=await press([['H',H,small],['B',B,small]],{defaults:{teeEndType:'SOCKET_WELD'}});assert.equal(socket.said,'ok: Placed an equal tee (SOCKET_WELD) for NPS 1 (DN 25), schedule 3000');assert.deepEqual(socket.made.geometry.bp,{x:2500,y:22.5,z:0},'one length serves run and branch');
 const rules=[{component:'TEE',size:'NPS8',fields:{schedule:'80',subtype:'EQUAL'}}],ruled={...S8,schedule:undefined,catalogueRules:rules};assert.equal((await press([['H',H,ruled],['B',B]],{defaults:{teeEndType:'BW'}})).said,placed.replace('40','80'));
 // A class rule for the run size does not turn a reducing tee into an equal one.
 assert.match((await press([['H',H,ruled],['B',B,S4]])).said,/the catalogue has no single reducing tee \(BW\) for NPS 8 \(DN 200\) x NPS 4 \(DN 100\), schedule 80$/);
 assert.equal((await press([['H',H],['B',B]],{defaults:{teeEndType:'THREADED'}})).said,none('the catalogue has no single equal tee (THREADED) for NPS 8 (DN 200), schedule 40'));
});
test('where no tee fits the pipes stay whole, and the message says why',async()=>{
 const needs=what=>`it needs a ${what}, see Advanced engineering properties of a pipe in Smart 2D Model`,S10={size:'NPS10',schedule:'40'};
 for(const [why,runs,options] of [
  ['the branch meets the run at 60°, and a tee needs 90°',[['H',H],['B',[P(2500,0),P(3500,1732.0508)]]]],
  ['the run turns there, and a tee needs it to go straight on',[['H',[P(0,0),P(2500,0),P(2500,-2000)]],['B',B]]],
  ['more than three pipes meet there',[['H',H],['B',B],['C',[P(2500,0),P(2500,-2000)]]]],
  ['the branch is larger than the run',[['H',H,S4],['B',B]]],['the branch is larger than the run',[['H',H,{...S4,size:'100'}],['B',B]]],
  ['a pipe there is 150 mm long, and the tee takes 178 mm of it',[['H',H],['B',[P(2500,0),P(2500,150)]]]],
  ['a pipe there is 100 mm long, and the tee takes 178 mm of it',[['H',[P(0,0),P(2600,0)]],['B',B]]],
  [needs('schedule'),[['H',H,{size:'NPS8'}],['B',B]]],[needs('pipe size'),[['H',H,{schedule:'40'}],['B',B,{schedule:'40'}]]],
  ['the catalogue has no lengths for the equal tee (BW) for NPS 10 (DN 250), schedule 40',[['H',H,S10],['B',B,S10]]],
  ['the catalogue is not available (offline)',[['H',H],['B',B]],{masterDbResolver:away}],
 ])assert.equal((await press(runs,options)).said,none(why));
 const small={size:'NPS1',schedule:'3000'};assert.equal((await press([['H',H,small],['B',[P(2500,0),P(2500,20)],small]],{defaults:{teeEndType:'SOCKET_WELD'}})).said,none('a pipe there is 20 mm long, and the tee takes 22.5 mm of it'));
 // Nothing to join: a message, and no error. A tee somewhere else would be a surprise.
 assert.match((await press([['X',[P(0,9000),P(5000,9000)]],['H',H],['B',B]],{select:['X']})).said,/^idle: AUTO TEE: no branch without a tee meets this run\./);
 assert.equal((await press([['H',H]],{select:['H']})).said,'idle: AUTO TEE: no branch without a tee meets this run. A branch ends on a run that goes straight on.');
 for(const runs of [[],[['H',[P(0,0),P(2500,0)]],['B',B]]])assert.match((await press(runs)).said,/^idle: AUTO TEE: Open\/create a 2D drawing, or let the end of one pipe run lie on another run$/);
});
test('it takes the place at the selected pipe, the others follow one by one, and a place where none fits does not stop it',async()=>{
 const run=[P(0,0),P(2000,0),P(5000,0)],A=[P(1000,0),P(1000,2000)],C=[P(4000,0),P(4000,2000)],skew=[P(500,0),P(900,400)],at=r=>r.made?.geometry.cp.x;
 assert.equal(at(await press([['H',run],['A',A],['C',C]],{select:['H',0]})),1000);assert.equal(at(await press([['H',run],['A',A],['C',C]],{select:['H',1]})),4000);assert.equal(at(await press([['H',run],['A',A],['C',C]],{select:['A']})),1000);
 const {engine,...first}=await press([['H',H],['S',skew],['A',A],['C',C]],{select:['H']});const found=[at(first)];for(let n=0;n<2;n++){const next=await press([],{engine});found.push(at(next));if(n)assert.equal(next.said,none('the branch meets the run at 45°, and a tee needs 90°'));}
 assert.deepEqual([...found].sort(),[1000,4000,undefined]);assert.equal(engine.getState().model.components.length,2);
 // One undo takes the tee back out, and it can be placed again.
 engine.undo();assert.equal(engine.getState().model.components.length,1);assert.ok((await press([],{engine})).made);
});
test('the engine keeps a tee of the catalogue at its length, whoever asks for it',async()=>{
 const engine=createRouteEngine({}),runs=[['H',[P(0,0),P(2500,0),P(2600,0)]],['B',B]];for(const [routeId,points] of runs)engine.execute({type:'ROUTE_POLYLINE_CREATE',payload:{routeId,points,spec:S8}});
 const before=engine.getState().model,nodeId=before.routes[0].nodes[1].id;engine.execute({type:'AUTO_TEE',payload:{routeId:'H',nodeId,resolved:rows[0]}});
 assert.deepEqual(engine.getState().diagnostics.networkWarnings,['a pipe there is 100 mm long, and the tee takes 178 mm of it']);assert.deepEqual(engine.getState().model.routes,before.routes);assert.equal((engine.getState().model.components||[]).length,0);
});
test('a big model does not make it slow',()=>{
 const engine=createRouteEngine({}),routes=[];for(let i=0;i<1000;i++){const y=i*3000,nodes=[P(0,y),P(2500,y),P(5000,y),P(5000,y+1000)].map((p,k)=>({id:'n'+k,...p}));routes.push({id:'R'+i,nodes,segments:[0,1,2].map(k=>({id:'s'+k,from:'n'+k,to:'n'+(k+1),kind:'PIPE'})),spec:S8});}
 return import('../editor/tee-joint.js').then(({findTeeJoint})=>{const t=performance.now();assert.equal(findTeeJoint(routes,{routeId:'R500',segmentId:'s1',anywhere:true}),null);assert.ok(performance.now()-t<2000,'took '+Math.round(performance.now()-t)+' ms');engine.dispose?.();});
});
