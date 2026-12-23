import test from 'node:test';
import assert from 'node:assert/strict';
import {createSteelMemberRoute,steelFrame} from '../core/engineering/steel-member.js';
import {engineeringModifyIntent} from '../js/ui/shared-palette-intents.js';
import {steelJoints,steelScopes,steelPointFeatures} from '../core/engineering/steel-joints.js';
import {planSteelEdit} from '../core/engineering/steel-frame-edit.js';
import {createRouteEngine} from '../editor/route-engine.js';
import {createCommand,CommandTypes} from '../editor/command-types.js';
import {routeModelToComponents} from '../editor/route-engine-utils.js';
import {createProject,serializeProject,parseProject} from '../core/engineering/project-format.js';
const P=(x,y,z)=>({x,y,z}),D=P,m=(id,section,a,b,o={})=>createSteelMemberRoute({id,section,start:P(...a),end:P(...b),grade:'S355',mark:id,...o});
const UC='UC 203x203x46',UB='UB 254x146x31';
// One bay, 6 m (X) by 4 m (Y), 4.5 m high. M1 and M2 frame into the columns at mid-height; S1 sits on beams T1 and T2.
const frame=()=>[
 m('C1',UC,[0,0,0],[0,0,4500]),m('C2',UC,[0,4000,0],[0,4000,4500]),m('C3',UC,[6000,0,0],[6000,0,4500]),m('C4',UC,[6000,4000,0],[6000,4000,4500]),
 m('T1',UB,[0,0,4500],[0,4000,4500]),m('T2',UB,[6000,0,4500],[6000,4000,4500]),m('L1',UB,[0,0,4500],[6000,0,4500]),m('L2',UB,[0,4000,4500],[6000,4000,4500]),
 m('S1',UB,[0,2000,4500],[6000,2000,4500]),m('M1',UB,[0,0,2500],[6000,0,2500]),m('M2',UB,[6000,0,2500],[6000,4000,2500])];
const engine=(routes=frame())=>{const e=createRouteEngine({});e.execute(createCommand(CommandTypes.EDIT_STEEL_MEMBERS,{operation:'add',add:routes}));return e;};
const edit=(e,payload)=>e.execute(createCommand(CommandTypes.EDIT_STEEL_MEMBERS,payload));
const all=e=>Object.fromEntries(e.getState().model.routes.map(r=>[r.id,r.nodes.map(n=>[n.x,n.y,n.z].map(v=>Math.round(v*1e6)/1e6))]));
const changes=(e,run)=>{const a=all(e);run();const b=all(e);return Object.fromEntries(Object.keys({...a,...b}).filter(k=>JSON.stringify(a[k])!==JSON.stringify(b[k])).map(k=>[k,b[k]]));};
const warnings=e=>e.getState().diagnostics.networkWarnings.join('; ');
const types=e=>[...new Set(routeModelToComponents(e.getState().model.routes,[]).map(c=>c.type))];

test('raising one beam lengthens its columns and holds their bases',()=>{
 const e=engine(),c=changes(e,()=>edit(e,{operation:'move',routeIds:['T2'],delta:D(0,0,500)}));
 assert.deepEqual(c,{C3:[[6000,0,0],[6000,0,5000]],C4:[[6000,4000,0],[6000,4000,5000]],T2:[[6000,0,5000],[6000,4000,5000]],L1:[[0,0,4500],[6000,0,5000]],L2:[[0,4000,4500],[6000,4000,5000]],S1:[[0,2000,4500],[6000,2000,5000]]});
 assert.match(warnings(e),/3 level members now slope: L1, L2, S1/);assert.deepEqual(types(e),['STEEL-MEMBER']); // no elbow
});
test('raising the whole level leaves every beam level and the mid-height beams alone',()=>{
 const e=engine(),s=steelScopes(steelJoints(e.getState().model.routes),'T2');assert.deepEqual(s.LEVEL,['T1','T2','L1','L2','S1']);assert.equal(s.FRAME.length,11);
 const c=changes(e,()=>edit(e,{operation:'move',routeIds:s.LEVEL,delta:D(0,0,500)}));
 assert.deepEqual(Object.keys(c),['C1','C2','C3','C4','T1','T2','L1','L2','S1']);assert.equal(warnings(e),'');
 for(const id of ['C1','C2','C3','C4']){assert.equal(c[id][0][2],0);assert.equal(c[id][1][2],5000);}for(const id of s.LEVEL)assert.ok(c[id].every(p=>p[2]===5000));
});
test('moving a frame line sideways widens the bay and keeps the columns plumb',()=>{
 const e=engine(),before=JSON.stringify(e.getState().model),c=changes(e,()=>edit(e,{operation:'move',routeIds:['T2'],delta:D(1000,0,0)}));
 assert.deepEqual(c,{C3:[[7000,0,0],[7000,0,4500]],C4:[[7000,4000,0],[7000,4000,4500]],T2:[[7000,0,4500],[7000,4000,4500]],L1:[[0,0,4500],[7000,0,4500]],L2:[[0,4000,4500],[7000,4000,4500]],S1:[[0,2000,4500],[7000,2000,4500]],M1:[[0,0,2500],[7000,0,2500]],M2:[[7000,0,2500],[7000,4000,2500]]});
 assert.equal(warnings(e),'');e.undo();assert.equal(JSON.stringify(e.getState().model),before);
 const after=changes(e,()=>e.redo());assert.deepEqual(after,c);
});
test('with bases held the columns lean, keep facing the same way, and the edit says so',()=>{
 const e=engine(),before=JSON.stringify(e.getState().model),c=changes(e,()=>edit(e,{operation:'move',routeIds:['T2'],delta:D(900,0,0),columns:'LEAN'}));
 assert.deepEqual(c.C3,[[6000,0,0],[6900,0,4500]]);assert.match(warnings(e),/2 plumb columns now lean: C3, C4/);
 assert.deepEqual(c.M2.map(p=>p[0]),[6500,6500]); // carried at 2500 of 4500
 const r=e.getState().model.routes.find(r=>r.id==='C3'),f=steelFrame(r.nodes[0],r.nodes[1],r.spec.custom['STEEL-ROLL-DEG']);assert.ok(f.up.y>.999,'section still faces north');
 e.undo();assert.equal(JSON.stringify(e.getState().model),before);
});
test('a beam end slides on a mid-column joint; the column stays whole and straight',()=>{
 const e=engine(),c=changes(e,()=>edit(e,{operation:'stretch',routeIds:['M1'],end:'start',delta:D(0,0,300)}));
 assert.deepEqual(c,{M1:[[0,0,2800],[6000,0,2500]]});assert.equal(warnings(e),'');
 const off=changes(e,()=>edit(e,{operation:'stretch',routeIds:['M1'],end:'start',delta:D(-200,0,0)}));assert.deepEqual(Object.keys(off),['M1']);assert.match(warnings(e),/1 joint no longer meets: C1–M1/);assert.deepEqual(types(e),['STEEL-MEMBER']);
});
test('typed length keeps the chosen end',()=>{
 let e=engine();const cols=steelScopes(steelJoints(e.getState().model.routes),'C1').LEVEL;assert.deepEqual(cols,['C1','C2','C3','C4']);
 let c=changes(e,()=>edit(e,{operation:'length',routeIds:cols,lengthMm:5200,fixedEnd:'start'}));
 for(const id of cols)assert.deepEqual([c[id][0][2],c[id][1][2]],[0,5200]);assert.ok(['T1','T2','L1','L2','S1'].every(id=>c[id].every(p=>p[2]===5200)));assert.equal(c.M1,undefined);assert.equal(warnings(e),'');
 e=engine();c=changes(e,()=>edit(e,{operation:'length',routeIds:['L1'],lengthMm:7500,fixedEnd:'start'}));assert.deepEqual(c.L1,[[0,0,4500],[7500,0,4500]]);assert.deepEqual(c.C3,[[7500,0,0],[7500,0,4500]]);assert.deepEqual(c.C4,undefined);
 assert.throws(()=>edit(e,{operation:'length',routeIds:['L1'],lengthMm:7500,fixedEnd:'start'}),/already has this length/);assert.throws(()=>edit(e,{operation:'length',routeIds:['L1'],lengthMm:0,fixedEnd:'start'}),/at least 1 mm/);
});
test('leaving joined members moves only the selection and names the open joints',()=>{
 const e=engine(),c=changes(e,()=>edit(e,{operation:'move',routeIds:['T2'],delta:D(0,0,500),joined:'STAY'}));assert.deepEqual(Object.keys(c),['T2']);assert.match(warnings(e),/5 joints no longer meet: /);
});
test('members stacked on a column move with it; far ends stay',()=>{
 const e=engine([m('C1',UC,[0,0,0],[0,0,3000]),m('C2',UC,[0,0,3000],[0,0,6000]),m('B1',UB,[0,0,6000],[5000,0,6000]),m('BR','EA 100x100x10',[0,0,3000],[5000,0,0])]);
 const c=changes(e,()=>edit(e,{operation:'move',routeIds:['C2'],delta:D(0,400,0)}));
 assert.deepEqual(c,{C1:[[0,400,0],[0,400,3000]],C2:[[0,400,3000],[0,400,6000]],B1:[[0,400,6000],[5000,0,6000]],BR:[[0,400,3000],[5000,0,0]]});
});
test('rotating a frame turns every section with it and four turns bring it back',()=>{
 const e=engine([m('C1','PFC 230x90x32',[0,0,0],[0,0,3000]),m('B1','PFC 230x90x32',[0,0,3000],[4000,0,3000],{rollDeg:15}),m('BR','EA 100x100x10',[0,0,0],[4000,0,3000])]),start=JSON.parse(JSON.stringify(e.getState().model.routes)),turn=angle=>edit(e,{operation:'rotate',routeIds:['C1','B1','BR'],pivot:P(0,0,0),axis:'Z',angle}),get=id=>e.getState().model.routes.find(r=>r.id===id),look=r=>steelFrame(r.nodes[0],r.nodes[1],r.spec.custom['STEEL-ROLL-DEG']);
 turn(90);
 for(const r of start){const was=look(r),now=look(get(r.id));for(const k of ['axis','up','right']){assert.ok(Math.abs(now[k].x+was[k].y)<1e-6&&Math.abs(now[k].y-was[k].x)<1e-6&&Math.abs(now[k].z-was[k].z)<1e-6,r.id+' '+k);}}
 for(let i=0;i<3;i++)turn(90);
 for(const r of start){const g=get(r.id);r.nodes.forEach((n,i)=>{for(const k of 'xyz')assert.ok(Math.abs(n[k]-g.nodes[i][k])<1e-6);});assert.ok(Math.abs(Math.sin((g.spec.custom['STEEL-ROLL-DEG']-r.spec.custom['STEEL-ROLL-DEG'])*Math.PI/360))<1e-6);}
});
test('copies get new identities and marks and leave out members that are already there',()=>{
 const rows=frame();rows[2].nativeSource={documentId:'d',cadEntityId:'c'};const e=engine(rows),bay=['C1','C2','C3','C4','T1','T2','L1','L2','S1'],before=JSON.stringify(e.getState().model);
 const plan=planSteelEdit(e.getState().model,{operation:'copy',routeIds:bay,delta:D(6000,0,0),count:2,copyId:'k'});assert.equal(plan.routes.length,12);assert.match(plan.notes.join('; '),/12 members copied; 6 copies left out/);
 edit(e,{operation:'copy',routeIds:bay,delta:D(6000,0,0),count:2,copyId:'k'});const routes=e.getState().model.routes;assert.equal(routes.length,23);assert.equal(new Set(routes.map(r=>r.id)).size,23);assert.equal(new Set(routes.map(r=>r.spec.custom['STEEL-MARK'])).size,23);
 assert.ok(routes.slice(11).every(r=>!r.nativeSource));assert.deepEqual(routes.slice(11).filter(r=>r.spec.custom['STEEL-SECTION']===UC).map(r=>r.spec.custom['STEEL-MARK']),['C5','C6','C7','C8']);
 assert.equal(steelScopes(steelJoints(routes),'C1').FRAME.length,23);e.undo();assert.equal(JSON.stringify(e.getState().model),before);
 assert.throws(()=>edit(e,{operation:'copy',routeIds:['C1'],delta:D(6000,0,0),copyId:'k'}),/already there/);
});
test('delete removes only the selection and says what is left free',()=>{
 const e=engine(),before=JSON.stringify(e.getState().model),c=changes(e,()=>edit(e,{operation:'delete',routeIds:['C3','T2']}));assert.deepEqual(Object.keys(c).sort(),['C3','T2']);
 assert.match(warnings(e),/2 members left with a free end: L1, S1/);e.undo();assert.equal(JSON.stringify(e.getState().model),before);
});
test('impossible edits change nothing',()=>{
 const locked=frame();locked[3].nodes[1].fixed=true;const e=engine(locked),before=JSON.stringify(e.getState().model);
 for(const [p,message] of [[{operation:'move',routeIds:['T2'],delta:D(0,0,500)},/C4 is locked/],[{operation:'move',routeIds:['T1'],delta:D(0,0,-4500)},/shorter than 1 mm/],[{operation:'move',routeIds:['T1'],delta:D(0,0,0)},/not zero/],[{operation:'move',routeIds:['T1'],delta:D(NaN,0,0)},/not zero/],[{operation:'move',routeIds:['nope'],delta:D(1,0,0)},/no longer exists/],[{operation:'move',routeIds:[],delta:D(1,0,0)},/No steel members/],[{operation:'bend',routeIds:['T1']},/Unknown steel operation/]]){assert.throws(()=>edit(e,p),message);assert.equal(JSON.stringify(e.getState().model),before);}
});
test('worker path, preview plan and save/open agree with the direct edit',async()=>{
 const p={operation:'move',routeIds:['T2'],delta:D(1000,0,250)},a=engine(),b=engine(),plan=planSteelEdit(a.getState().model,p);edit(a,p);const result=await b.executeAsync(createCommand(CommandTypes.EDIT_STEEL_MEMBERS,p));assert.ok(result);
 assert.deepEqual(b.getState().model.routes,a.getState().model.routes);for(const r of plan.routes)assert.deepEqual(a.getState().model.routes.find(x=>x.id===r.id),r);assert.deepEqual(b.getState().diagnostics.networkWarnings,plan.warnings);
 const saved=parseProject(serializeProject(createProject(a.getState(),'x'))).project.model;assert.deepEqual(saved.routes,JSON.parse(JSON.stringify(a.getState().model.routes)));
});
test('a pipe in the same model never moves with steel',()=>{
 const e=engine(),before=()=>JSON.stringify(e.getState().model.routes.find(r=>r.id==='P'));e.execute(createCommand(CommandTypes.ROUTE_START,{routeId:'P',x:6000,y:0,z:4500}));e.execute(createCommand(CommandTypes.ROUTE_SEGMENT_ADD,{routeId:'P',dx:0,dy:0,dz:900}));const was=before();edit(e,{operation:'move',routeIds:['T2'],delta:D(0,0,500)});assert.equal(before(),was);
});
test('the shared tools open the steel actions; pipe-only tools stay closed',()=>{
 const model=engine().getState().model,c=routeModelToComponents(model.routes,[]).find(c=>c.attributes['STEEL-MARK']==='T2'),op=t=>engineeringModifyIntent(t,model,c).operation;
 assert.deepEqual(['MOVE','STRETCH','ROTATE','COPY','DELETE'].map(op),['move','endpoint','rotate','copy','delete']);for(const t of ['BREAK','TRIM','JOIN'])assert.equal(engineeringModifyIntent(t,model,c).kind,'unsupported-source');
 const points=steelPointFeatures(model.routes).filter(f=>f.ownerId===c.id);assert.deepEqual(points.map(f=>[f.role,f.point.y]),[['EP1',0],['EP2',4000],['MIDPOINT',2000]]);
});
