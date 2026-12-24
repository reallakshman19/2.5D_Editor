// Workspaces are settings over one model: the project carries the name, and nothing else changes.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {WORKSPACES,activeSettings,belongsElsewhere,hidingRules,useWorkspace,workspaceEntry,workspaceName} from '../core/workspaces/index.js';
import {createProject,parseProject,assembleProject} from '../core/engineering/project-format.js';
import {EngineeringProjectClient} from '../runtime/engineering/project-client.js';
import {memberEnds} from '../js/edit/profile-tool.js';

const settings=Object.fromEntries(await Promise.all(WORKSPACES.map(async w=>[w.id,await w.load()]))),html=readFileSync(new URL('../index.html',import.meta.url),'utf8'),rail=readFileSync(new URL('../js/ui/tool-rail.js',import.meta.url),'utf8');
const tools=(s,mode)=>s.tools[mode].items.flatMap(i=>typeof i==='string'?i:[...i.items,...(i.more?.[1]||[])]).filter(i=>i!=='-');
const state={model:{routes:[],components:[],guides:[]},selection:{ids:[]}};

test('every workspace names itself and uses only tools that exist, once per rail',()=>{
 for(const w of WORKSPACES){
  const s=settings[w.id];assert.equal(s.id,w.id);assert.ok(w.label&&w.about);
  for(const mode of ['draw','model']){const list=tools(s,mode);assert.equal(new Set(list).size,list.length,w.id+' '+mode);for(const t of list)assert.match(rail,new RegExp(`[{,\\s]'?${t}'?:\\[`),t);}
  for(const id of Object.keys(s.names))assert.ok(html.includes(`id="${id}"`)||/lafea|steel|inventory|diagnostics/.test(id),id);
 }
});
test('General 3D has no pipe tools, pipe files or pipe conversion',()=>{
 const g=settings['general-3d'],all=[...tools(g,'draw'),...tools(g,'model')];
 for(const t of ['line','polyline'])assert.ok(!tools(g,'model').includes(t));
 for(const t of ['valve','flange','tee','support','equipment','auto-bend','auto-tee'])assert.ok(!all.includes(t),t);
 assert.deepEqual(g.toModel,['wall','slab','extrude','opening','steel']);const kept=g.only['#hifi-menu-export'].join();for(const x of ['pcf','uxml','lafea'])assert.ok(!kept.includes(x));
 assert.match(hidingRules(g),/#hifi-menu-export>:is\(\.hifi-btn,hr\):not\(#hifi-btn-export-glb,/);assert.equal(hidingRules(settings.plant),'');
});
test('a tool of the other workspace is named instead of started',async()=>{
 useWorkspace('plant');assert.equal(belongsElsewhere('valve','model'),null);
 await useWorkspace('general-3d');assert.equal(useWorkspace('general-3d').id,'general-3d');assert.equal(activeSettings().id,'general-3d');
 assert.equal(belongsElsewhere('valve','model').label,'Plant');assert.equal(belongsElsewhere('line','model').label,'Plant');assert.equal(belongsElsewhere('line','draw'),null);assert.equal(belongsElsewhere('dist','model'),null);useWorkspace('plant');
});
test('a Plant project is written as before; another workspace is kept beside the model',()=>{
 assert.ok(!('workspace' in createProject(state)));assert.equal(createProject(state,'A','general-3d').workspace,'general-3d');
 const {project}=parseProject(JSON.stringify(createProject(state,'A','general-3d')));assert.equal(project.workspace,'general-3d');
 assert.equal(assembleProject({name:'A',modelMeta:{},order:{routes:[],components:[],guides:[]},selection:{},workspace:'general-3d'},[]).project.workspace,'general-3d');
 assert.equal(workspaceName('plant'),null);for(const bad of [undefined,7,'','No Spaces','x'.repeat(60),'<b>'])assert.equal(workspaceName(bad),null);
 assert.equal(workspaceEntry('ship-hull').id,'plant');assert.equal(workspaceName('ship-hull'),'ship-hull');
});
test('the recovery copy follows the workspace even when the model does not change',async()=>{
 const messages=[],worker={postMessage:m=>messages.push(m),terminate(){}},c=new EngineeringProjectClient({workerFactory:()=>worker,timeoutMs:1000}),s={...state,model:{...state.model,guides:[{id:'g',type:'LINE',points:[{x:0,y:0,z:0},{x:1,y:0,z:0}]}]}};
 try{
  c.sync(s);assert.equal(messages.length,1);assert.equal(messages[0].workspace,null);worker.onmessage({data:{id:messages[0].id,result:{revision:1}}});await new Promise(r=>setTimeout(r,0));
  c.sync(s);assert.equal(messages.length,1);c.workspace='general-3d';c.sync(s);assert.equal(messages.length,2);assert.equal(messages[1].workspace,'general-3d');assert.deepEqual(messages[1].changes,[]);
 }finally{c.dispose();}
});
test('a member goes between two points, or up from one',()=>{
 const a={x:1,y:2,z:3},b={x:9,y:2,z:3};assert.equal(memberEnds('SPAN',[a],0),null);assert.deepEqual(memberEnds('SPAN',[a,b],0),[a,b]);
 assert.deepEqual(memberEnds('UPRIGHT',[a],2500),[a,{x:1,y:2,z:2503}]);assert.throws(()=>memberEnds('UPRIGHT',[a],0),/height/);
});
test('GLB and DXF with an editable project bring the workspace back',async()=>{
 const {embedEngineeringProject,readEngineeringProject}=await import('../formats/gltf/engineering-glb-project.js'),{embedEngineeringDxfProject,readEngineeringDxfProject}=await import('../formats/dxf/engineering-project-record.js');
 const raw=new TextEncoder().encode(JSON.stringify({asset:{version:'2.0'}}).padEnd(28)),bytes=new Uint8Array(20+raw.length),v=new DataView(bytes.buffer);v.setUint32(0,0x46546c67,true);v.setUint32(4,2,true);v.setUint32(8,bytes.length,true);v.setUint32(12,raw.length,true);v.setUint32(16,0x4e4f534a,true);bytes.set(raw,20);
 const dxf='0\nSECTION\n2\nENTITIES\n0\nENDSEC\n0\nEOF\n';
 for(const workspace of [undefined,'general-3d']){
  assert.equal(readEngineeringProject(embedEngineeringProject(bytes.buffer,{...state,workspace})).project.workspace,workspace);
  assert.equal(readEngineeringDxfProject(embedEngineeringDxfProject(dxf,{...state,workspace})).project.workspace,workspace);
 }
});
