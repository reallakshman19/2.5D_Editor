import test from 'node:test';
import assert from 'node:assert/strict';
import {executeMacro,executeMacroAsync} from '../macro/macro-engine.js';
import {createRouteEngine} from '../editor/route-engine.js';
import {liveWorker} from './engineering-live-worker-adapter.mjs';
import {createProject,parseProject,serializeProject} from '../core/engineering/project-format.js';
import {createMasterDbResolver} from '../data/masterdb-resolver.js';
import {contextCompatibility} from '../data/catalogue/discovery.js';
import {componentQuantities} from '../core/engineering/engineering-quantities.js';

const pt=x=>({x,y:0,z:3000});
const query={component:'VALVE',subtype:'BALL',size:'100',endType:'BW',rating:'150'};
const bw={...query,id:'bw150',facing:'NA',length:305};
const rf={...query,id:'rf150',endType:'FLANGED',facing:'RF',length:229};
const rows=[bw,{...bw,id:'bw300',rating:'300'},rf,{...rf,id:'rtj150',facing:'RTJ'}];
const resolver=(r=rows)=>createMasterDbResolver({getRows:()=>r,setLastResolution:()=>{}});
test('explicit BW and class 150 resolve source facing N/A without requesting a flange facing',()=>{
 for(const facing of [undefined,'','AUTO','N/A','NA'])assert.equal(resolver().resolveComponent({...query,facing}).resolved,bw);
 assert.equal(resolver().resolveComponent({...query,endType:'Butt Weld'}).resolved,bw);
 const none={...bw,facing:''};assert.equal(resolver([none]).resolveComponent(query).resolved,none);
});
test('do not infer class, switch to a flange, or accept contradictory facing on BW',()=>{
 assert.equal(resolver().resolveComponent({...query,rating:''}).ok,false);
 assert.equal(resolver([bw]).resolveComponent({...query,rating:''}).ok,false);
 assert.equal(resolver([rf]).resolveComponent(query).ok,false);
 assert.equal(resolver().resolveComponent({...query,recordId:rf.id}).ok,false);
 const malformed={...bw,id:'malformed',facing:'RF'};
 assert.equal(resolver([malformed]).resolveComponent({...query,facing:'RF',recordId:malformed.id}).ok,false);
 assert.equal(resolver().resolveComponent({...query,subtype:'GATE',size:'200'}).ok,false);
});
test('flanged RF/RTJ remains explicit and same-record matching still holds',()=>{
 assert.equal(resolver().resolveComponent({...query,endType:'FLANGED'}).ok,false);
 assert.equal(resolver().resolveComponent({...query,endType:'FLANGED',facing:'RF'}).resolved,rf);
 assert.equal(resolver().resolveComponent({...query,endType:'FLANGED',facing:'RTJ'}).resolved.facing,'RTJ');
 assert.equal(resolver().resolveComponent({...query,endType:'FLANGED',facing:'NA'}).ok,false);
});
test('catalogue compatibility treats legacy AUTO on a BW row as not applicable; explicit RF still conflicts',()=>{
 assert.deepEqual(contextCompatibility(bw,{'END-TYPE':'BW',FACING:'AUTO'}).conflicts,[]);
 assert.deepEqual(contextCompatibility(bw,{'END-TYPE':'BW',FACING:'RF'}).conflicts,['Facing']);
 assert.deepEqual(contextCompatibility(rf,{'END-TYPE':'FLANGED',FACING:'RTJ'}).conflicts,['Facing']);
});
function testModel(opts={}){
 const e=createRouteEngine(opts),rid=e.createPolyline([pt(0),pt(3600)],{size:'200',odMm:219.1,wallThicknessMm:8.18}),s=e.getActiveRoute().segments[0].id;
 return {e,base:`PIPE_ATTACHMENT VALVE ID=V-801 ROUTE=${rid} SEGMENT=${s} STATION=1800 LENGTH=300 SUBTYPE=GATE`,ctx:{getRouteEngine:()=>e}};
}
test('prepared macro holds original 8-in gate span and writes physical end type to the report attributes',async()=>{
 const {e,base,ctx}=testModel({liveAuthority:{workerFactory:liveWorker}});
 try{
 const initial=e.getState().model;
 await executeMacroAsync(base+' END_TYPE=BW',ctx);
 const active=e.getActiveRoute(),a=active.engineering[0],c=e.getDerivedComponents().find(c=>c.id==='V-801');
 assert.equal(a.payload.endType,'BW');assert.equal(a.payload.facing,'NA');
 assert.deepEqual([a.ports.runIn,a.ports.runOut].map(id=>active.nodes.find(n=>n.id===id).x),[1650,1950]);
 assert.equal(c.attributes.ENDTYPE,'BW');assert.equal(componentQuantities(c).dryMassKg,null);
 assert.equal(a.payload.rating,undefined);assert.equal(a.payload.catalogueRecordId,undefined);
 const fitted=e.getState().model;
 const reopened=parseProject(serializeProject(createProject(e.getState()))).project;
 assert.deepEqual(reopened.model,JSON.parse(JSON.stringify(fitted)));
 assert.equal(await e.undoAsync(),true);assert.deepEqual(e.getState().model,initial);
 assert.equal(await e.redoAsync(),true);assert.deepEqual(e.getState().model,fitted);
 }finally{e.dispose();}
});
test('legacy untyped macro stays untyped; explicit BW alias and flanged RF retain separate meanings',()=>{
 for(const [options,end,facing] of [['',undefined,'AUTO'],[' ENDTYPE=BUTTWELD FACING=N/A','BW','NA'],[' END_TYPE=FLANGED FACING=RF','FLANGED','RF']]){
  const {e,base,ctx}=testModel();try{executeMacro(base+options,ctx);const a=e.getActiveRoute().engineering[0].payload;assert.equal(a.endType,end);assert.equal(a.facing,facing);}finally{e.dispose();}
 }
});
test('contradictory BW facing and end aliases fail atomically before model changes',()=>{
 for(const [options,err] of [[' END_TYPE=BW FACING=RF',/no flange facing/],[' END_TYPE=BW ENDTYPE=FLANGED',/consistent valve END_TYPE/]]){
  const {e,base,ctx}=testModel();try{const original=e.getState().model;assert.throws(()=>executeMacro(base+options,ctx),err);assert.deepEqual(e.getState().model,original);}finally{e.dispose();}
 }
});
