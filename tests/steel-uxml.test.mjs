import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createSteelMemberRoute} from '../core/engineering/steel-member.js';
import {isSteelRoute} from '../core/engineering/steel-member-edit.js';
import {EngineeringInventory} from '../core/engineering/inventory.js';
import {createProject,parseProject,serializeProject} from '../core/engineering/project-format.js';
import {createRouteEngine} from '../editor/route-engine.js';
import {serializeEngineeringUxml} from '../formats/engineering/export-uxml.js';
import {uxmlToCeg} from '../formats/uxml/ceg-uxml-bridge.js';
import {hydrateEditableUxml} from '../formats/uxml/editable-uxml-import.js';

const P=(x,y,z)=>({x,y,z}),UB='UB 254x146x31',UC='UC 203x203x46',PFC='PFC 230x90x32';
const m=(id,section,start,end,more={})=>createSteelMemberRoute({id,section,start,end,grade:'S355',mark:id,...more});
const frame=()=>[m('C1',UC,P(0,0,0),P(0,0,4500),{rollDeg:90}),m('C2',UC,P(6000,0,0),P(6000,0,4500)),m('B1',UB,P(0,0,4500),P(6000,0,4500),{insertionPoint:'TOP-CENTRE'}),
 m('S1',PFC,P(6000,0,2500),P(0,0,2500),{grade:'S275',rollDeg:-12.5}),m('D1','CHS 114.3x5',P(0,0,0),P(6000,0,4500.25))];
const pipe={id:'R',spec:{size:'NPS 6',odMm:168.3,wallThicknessMm:7.11},nodes:[{id:'A',x:0,y:3000,z:0},{id:'B',x:2000,y:3000,z:0}],segments:[{id:'S',from:'A',to:'B',kind:'PIPE'}]};
const write=model=>serializeEngineeringUxml({model,policy:{}}).text;
const read=(text,options={})=>hydrateEditableUxml(uxmlToCeg(text,{name:'test',...options}),'test');
const engineOf=project=>{const e=createRouteEngine({});e.replaceProject(project);return e;};
// What a member is, whatever its internal route ID.
const facts=model=>model.routes.filter(isSteelRoute).map(r=>({ends:r.nodes.map(n=>[n.x,n.y,n.z]),grade:r.spec.material,pipeline:r.spec.pipeline,...r.spec.custom})).sort((a,b)=>a['STEEL-MARK'].localeCompare(b['STEEL-MARK'])||a.ends[0][0]-b.ends[0][0]);
const model=(routes=frame())=>({routes,components:[],guides:[],connections:[]});
const steel=model=>{const i=new EngineeringInventory();for(const r of model.routes)i.updateRoute(r);i.updateInline(model.components);const s=i.result().steel;return {rows:s.rows,totals:s.totals};};
const components=text=>Object.values(uxmlToCeg(text).ceg.components);

test('members, sections, roll, insertion point, grade, mark and ends survive UXML',()=>{
 const back=read(write(model()));
 assert.deepEqual(back.warnings,[]);assert.equal(back.project.model.components.length,0);assert.equal(back.project.model.connections.length,0);
 assert.deepEqual(facts(back.project.model),facts(model()));assert.deepEqual(steel(back.project.model),steel(model()));
});
test('steel is written without a bore, a size or a pipe length',()=>{
 for(const c of components(write(model()))){assert.equal(c.type,'STEEL-MEMBER');assert.ok(c.derived.bore==null&&c.derived.branchBore==null&&c.attributes.BORE===undefined&&c.attributes.SIZE===undefined);}
 assert.match(write(model()).replaceAll('&quot;','"'),/"pipeLength":0/);
});
test('imported steel can be edited; the next file has the edit and keeps the source identities',()=>{
 const first=write(model()),ids=components(first).map(c=>c.id).sort(),e=engineOf(read(first).project),routeOf=mark=>e.getState().model.routes.find(r=>r.spec.custom['STEEL-MARK']===mark).id;
 e.execute({type:'EDIT_STEEL_MEMBERS',payload:{operation:'move',routeIds:[routeOf('B1')],delta:P(0,0,500),joined:'FOLLOW',columns:'PLUMB'}});
 const live=e.getState().model;assert.deepEqual(facts(live).find(r=>r['STEEL-MARK']==='C2').ends,[[6000,0,0],[6000,0,5000]]);
 const second=write(live),again=read(second).project.model;assert.deepEqual(facts(again),facts(live));assert.deepEqual(components(second).map(c=>c.id).sort(),ids);
 e.execute({type:'EDIT_STEEL_MEMBERS',payload:{operation:'delete',routeIds:[routeOf('D1')]}});
 e.execute({type:'EDIT_STEEL_MEMBERS',payload:{operation:'assign',routeIds:[routeOf('B1')],values:{section:PFC,grade:'S460',rollDeg:180}}});
 e.execute({type:'EDIT_STEEL_MEMBERS',payload:{operation:'copy',routeIds:[routeOf('C1')],delta:P(0,4000,0),count:2,copyId:'k'}});
 const edited=e.getState().model,text=write(edited);assert.equal(facts(edited).length,6);assert.deepEqual(facts(read(text).project.model),facts(edited));
 assert.equal(new Set(components(text).map(c=>c.id)).size,6);
});
test('repeated round trips do not change or grow the file',()=>{
 // The first trips may add source records; after that the file must stay the same size.
 let project=read(write(model())).project;const sizes=[];
 for(let n=0;n<7;n++){sizes.push(write(project.model).length);project=read(write(project.model)).project;}
 assert.deepEqual(facts(project.model),facts(model()));assert.equal(new Set(sizes.slice(4)).size,1,sizes.join());
});
test('pipe in the same file is unchanged and never tied to steel',()=>{
 const only=read(write(model([pipe]))).project.model,both=read(write(model([pipe,...frame()]))).project.model;
 assert.deepEqual(both.routes.filter(r=>!isSteelRoute(r)),only.routes);assert.equal(both.routes.length,6);assert.equal(both.connections.length,0);
});
test('unknown section stays steel with a warning; its data is kept',()=>{
 const text=write(model()).replaceAll(PFC,'HEB 200'),back=read(text),s=facts(back.project.model).find(r=>r['STEEL-MARK']==='S1');
 assert.equal(s['STEEL-SECTION'],'HEB 200');assert.equal(back.warnings.length,1);assert.match(back.warnings[0],/HEB 200 is not in the catalogue/);
 assert.equal(steel(back.project.model).totals.massKnown,4);assert.match(write(back.project.model),/HEB 200/);
});
test('a member without two ends is kept as a loose item and reported',()=>{
 const raw=uxmlToCeg(write(model())),c=Object.values(raw.ceg.components)[0];c.anchorIds=c.anchorIds.slice(0,1);
 const back=hydrateEditableUxml(raw,'test');assert.equal(back.project.model.routes.length,4);assert.equal(back.project.model.components.length,1);assert.ok(back.warnings.some(w=>/Unresolved steel member ends/.test(w)));
});
test('an imported project saves and opens as a normal project',()=>{
 const e=engineOf(read(write(model())).project);
 const opened=parseProject(serializeProject(createProject(e.getState(),'x')));assert.deepEqual(facts(opened.project.model),facts(model()));
});
test('end cut-backs come back as numbers and still shorten the take-off',()=>{
 const e=engineOf({format:undefined,model:model()});e.execute({type:'EDIT_STEEL_MEMBERS',payload:{operation:'fit',routeIds:['S1','B1']}});
 const live=e.getState().model,back=read(write(live)).project.model,s1=facts(back).find(r=>r['STEEL-MARK']==='S1');
 assert.equal(typeof s1['STEEL-CUT-START-MM'],'number');assert.ok(s1['STEEL-CUT-START-MM']>0);assert.deepEqual(facts(back),facts(live));assert.deepEqual(steel(back),steel(live));
});
