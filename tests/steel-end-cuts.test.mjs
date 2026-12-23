import test from 'node:test';
import assert from 'node:assert/strict';
import {createSteelMemberRoute,readSteelMember,steelBody} from '../core/engineering/steel-member.js';
import {planSteelEdit} from '../core/engineering/steel-frame-edit.js';
import {createRouteEngine} from '../editor/route-engine.js';
import {createCommand,CommandTypes} from '../editor/command-types.js';
import {createProject,serializeProject,parseProject} from '../core/engineering/project-format.js';
import {steelSolid} from '../geometry/steel-member-mesh.js';
import {routeModelToComponents} from '../editor/route-engine-utils.js';
const UC='UC 203x203x46',UB='UB 254x146x31',m=(id,section,a,b,o={})=>createSteelMemberRoute({id,section,start:{x:a[0],y:a[1],z:a[2]},end:{x:b[0],y:b[1],z:b[2]},grade:'S355',mark:id,...o});
const engine=routes=>{const e=createRouteEngine({});e.execute(createCommand(CommandTypes.EDIT_STEEL_MEMBERS,{operation:'add',add:routes}));return e;};
const edit=(e,payload)=>e.execute(createCommand(CommandTypes.EDIT_STEEL_MEMBERS,payload)),fit=(e,routeIds,more)=>edit(e,{operation:'fit',routeIds,...more});
const cuts=(e,id)=>{const r=readSteelMember({...e.getState().model.routes.find(r=>r.id===id).spec.custom});return [r.cutStartMm,r.cutEndMm];};
const warnings=e=>e.getState().diagnostics.networkWarnings.join('; ');
// UC 203x203x46: D 203.2, B 203.6, t 7.2, T 11. Its depth runs north-south, so a beam along X meets the web and one along Y a flange.
const column=(o={})=>m('C',UC,[0,0,0],[0,0,4500],o);

test('a beam stops at the column web or at its flange face',()=>{
 const e=engine([column(),m('X',UB,[0,0,3000],[5000,0,3000]),m('Y',UB,[0,5000,3000],[0,0,3000])]);fit(e,['X','Y']);
 assert.deepEqual(cuts(e,'X'),[3.6,0]);assert.deepEqual(cuts(e,'Y'),[0,101.6]);
 e.undo();assert.deepEqual([cuts(e,'X'),cuts(e,'Y')],[[0,0],[0,0]]);
});
test('a turned column gives its other face, and the clearance is added',()=>{
 const e=engine([column({rollDeg:90}),m('X',UB,[0,0,3000],[5000,0,3000])]);fit(e,['X'],{clearanceMm:10});assert.deepEqual(cuts(e,'X'),[111.6,0]);
 fit(e,['X'],{clearanceMm:0});assert.deepEqual(cuts(e,'X'),[101.6,0]);assert.throws(()=>fit(e,['X'],{clearanceMm:-1}),/clearance of 0 mm or more/);
});
test('a corner column runs through; a brace is cut to the column and the beam',()=>{
 const e=engine([column(),m('T',UB,[0,0,4500],[0,4000,4500]),m('BR','EA 80x80x10',[0,4000,0],[0,0,4500])]);fit(e,['C','T','BR']);
 assert.deepEqual(cuts(e,'C'),[0,0]);assert.deepEqual(cuts(e,'T'),[101.6,0]);
 // Column face alone: (101.6 + part of the angle) over the sine of the slope; the beam underside can only make it longer.
 assert.ok(cuts(e,'BR')[1]>101.6/(4000/Math.hypot(4000,4500)));assert.equal(cuts(e,'BR')[0],0);
});
test('ends with nothing to meet keep their own cut-back; same-kind corners are left and named',()=>{
 const e=engine([m('A',UB,[0,0,0],[4000,0,0]),m('B',UB,[4000,0,0],[4000,3000,0]),m('S',UB,[2000,0,0],[2000,3000,0])]);edit(e,{operation:'assign',routeIds:['S'],values:{cutEndMm:25}});fit(e,['A','B','S']);
 assert.deepEqual(cuts(e,'S'),[73.05,25]);assert.deepEqual([cuts(e,'A'),cuts(e,'B')],[[0,0],[0,0]]);assert.match(warnings(e),/enter these cut-backs by hand: A, B/);
});
test('remove clears them, and a second run changes nothing',()=>{
 const e=engine([column(),m('X',UB,[0,0,3000],[5000,0,3000])]);fit(e,['X']);assert.throws(()=>fit(e,['X']),/already fit/);
 fit(e,['X'],{cuts:'NONE'});assert.deepEqual(cuts(e,'X'),[0,0]);assert.ok(!('STEEL-CUT-START-MM' in e.getState().model.routes.find(r=>r.id==='X').spec.custom));
 assert.throws(()=>fit(e,['X'],{cuts:'NONE'}),/no cut-backs/);
});
test('an unknown section and a cut that leaves no steel are refused without a change',()=>{
 const odd=column();odd.spec={...odd.spec,custom:{...odd.spec.custom,'STEEL-SECTION':'HEB 200'}};
 assert.throws(()=>planSteelEdit({routes:[odd,m('X',UB,[0,0,3000],[5000,0,3000])]},{operation:'fit',routeIds:['X']}),/without a catalogue section: C/);
 const e=engine([column(),m('D',UC,[0,200,0],[0,200,4500]),m('Y',UB,[0,0,3000],[0,200,3000])]);assert.throws(()=>fit(e,['Y']),/Y/);assert.deepEqual(cuts(e,'Y'),[0,0]);
 assert.throws(()=>edit(e,{operation:'assign',routeIds:['Y'],values:{cutStartMm:-5}}));
 const l=engine([m('L',UB,[0,0,0],[1000,0,0])]);edit(l,{operation:'assign',routeIds:['L'],values:{cutStartMm:300,cutEndMm:300}});assert.throws(()=>edit(l,{operation:'length',routeIds:['L'],lengthMm:600,fixedEnd:'start'}));
});
test('the solid stops at the cut-backs, the joints stay, and a saved project keeps both',()=>{
 const e=engine([column(),m('Y',UB,[0,0,3000],[0,5000,3000])]);fit(e,['Y']);const model=parseProject(serializeProject(createProject({model:e.getState().model}))).project.model,c=routeModelToComponents(model.routes,[]).find(c=>c.attributes['STEEL-MARK']==='Y');
 assert.equal(c.geometry.ep1.y,0);const r=readSteelMember(c.attributes);assert.equal(r.cutStartMm,101.6);assert.equal(steelBody(c.geometry.ep1,c.geometry.ep2,r).lengthMm,4898.4);
 const {geometry}=steelSolid(c);geometry.computeBoundingBox();const {min,max}=geometry.boundingBox;assert.ok(Math.abs((max.z-min.z)*1000-4898.4)<.01);
});
